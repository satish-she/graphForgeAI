import axios from 'axios';
import { z } from 'zod';
import type { IAIProvider, RAGContext, AIResponse } from '../types';
import { buildSystemPrompt } from '../system-prompt';
import { dedupeImpactResults } from '../../lib/impact';
import {
  RESPONSE_TEMPERATURE,
  OLLAMA_MAX_TOKENS,
  CHAT_TIMEOUT_MS,
  EMBEDDING_TIMEOUT_MS,
  CONFIDENCE,
  LOW_CONFIDENCE_FALLBACK,
} from '../constants';

const responseSchema = z.object({
  answer: z.string(),
  citations: z.array(z.object({
    type: z.enum(['graph_node', 'document', 'commit', 'work_item']),
    id: z.string(),
    label: z.string(),
    url: z.string().optional(),
    excerpt: z.string().optional(),
  })),
  confidence: z.number().min(0).max(1),
  low_confidence_message: z.string().nullable().optional(),
});

type StructuredResult = Omit<AIResponse, 'provider' | 'model' | 'graph_context_nodes' | 'document_chunks_used'>;

export class OllamaProvider implements IAIProvider {
  readonly name = 'ollama';
  readonly model: string;
  private baseUrl: string;
  private embeddingModel: string;

  constructor(config: { baseUrl: string; model: string; embeddingModel: string }) {
    this.baseUrl = config.baseUrl;
    this.model = config.model;
    this.embeddingModel = config.embeddingModel;
  }

  async generateResponse(prompt: string, context: RAGContext): Promise<AIResponse> {
    const structuredAnswer = this.buildStructuredAnswer(prompt, context);

    try {
      const systemPrompt = buildSystemPrompt(context, structuredAnswer.answer);
      const response = await axios.post(
        `${this.baseUrl}/api/chat`,
        {
          model: this.model,
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: `Question: ${prompt}\n\nAnswer using ONLY the graph data in the system prompt. Reply ONLY as JSON:\n{ "answer": "<precise answer>", "citations": [], "confidence": 0.0-1.0, "low_confidence_message": null }\n\nDraft: ${structuredAnswer.answer}`,
            },
          ],
          stream: false,
          options: { temperature: RESPONSE_TEMPERATURE, num_predict: OLLAMA_MAX_TOKENS },
        },
        { timeout: CHAT_TIMEOUT_MS }
      );

      const raw = response.data.message?.content ?? '';
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = responseSchema.parse(JSON.parse(jsonMatch[0]));
        if (parsed.answer && parsed.answer.length > structuredAnswer.answer.length) {
          return {
            answer: parsed.answer,
            citations: structuredAnswer.citations,
            confidence: Math.max(parsed.confidence, structuredAnswer.confidence),
            provider: this.name,
            model: this.model,
            graph_context_nodes: context.graphNodes.length,
            document_chunks_used: context.documentChunks.length,
          };
        }
      }
    } catch {
      // Ollama unavailable — fall through to structured answer
    }

    return {
      ...structuredAnswer,
      provider: this.name,
      model: `${this.model} (graph-rag)`,
      graph_context_nodes: context.graphNodes.length,
      document_chunks_used: context.documentChunks.length,
    };
  }

  private buildStructuredAnswer(prompt: string, context: RAGContext): StructuredResult {
    const ic = context.intentContext as Record<string, any> | undefined;
    const intent = ic?.intent as Record<string, any> | undefined;

    if (!intent || (context.graphNodes.length === 0 && context.documentChunks.length === 0)) {
      return {
        answer: `I don't have enough information in the knowledge graph to answer that. Try asking about a specific service by name (e.g. "qcmanage", "modern-ui", "PrintMatchApi"). You can also trigger a full resync from the Admin page to index more data.`,
        citations: [],
        confidence: CONFIDENCE.NO_DATA,
        low_confidence_message: LOW_CONFIDENCE_FALLBACK,
      };
    }

    // ── IMPACT ANALYSIS ──────────────────────────────────────────────────────
    if (intent.type === 'impact') {
      return this.buildImpactAnswer(String(intent.serviceName), (ic?.impactRows as any[]) ?? [], context);
    }

    // ── OWNERSHIP ─────────────────────────────────────────────────────────────
    if (intent.type === 'ownership') {
      return this.buildOwnershipAnswer(String(intent.serviceName), (ic?.ownerRows as any[]) ?? [], context);
    }

    // ── HEALTH SCORE ─────────────────────────────────────────────────────────
    if (intent.type === 'health') {
      return this.buildHealthAnswer(String(intent.serviceName), (ic?.healthRows as any[]) ?? [], context);
    }

    // ── DEPENDENCY MAP ────────────────────────────────────────────────────────
    if (intent.type === 'dependencies') {
      return this.buildDependencyAnswer(String(intent.serviceName), (ic?.depRows as any[]) ?? [], context);
    }

    // ── GENERAL ───────────────────────────────────────────────────────────────
    return this.buildGeneralAnswer(context);
  }

  private buildImpactAnswer(serviceName: string, impactRows: any[], context: RAGContext): StructuredResult {
    const dedupedImpactRows = dedupeImpactResults(impactRows as any[]);
    const citations: AIResponse['citations'] = [{ type: 'graph_node', id: serviceName, label: serviceName }];

    if (dedupedImpactRows.length === 0) {
      return {
        answer: `No services currently depend on ${serviceName} in the knowledge graph. It appears to have no downstream dependents, meaning changes to it carry low blast radius risk. Verify by running a full resync if this seems unexpected.`,
        citations,
        confidence: CONFIDENCE.IMPACT_NO_DEPS,
        low_confidence_message: null,
      };
    }

    const highRisk = dedupedImpactRows.filter((r: any) => r.riskLevel === 'HIGH');
    const medRisk  = dedupedImpactRows.filter((r: any) => r.riskLevel === 'MEDIUM');
    const lowRisk  = dedupedImpactRows.filter((r: any) => r.riskLevel === 'LOW');

    const byHop: Record<number, string[]> = {};
    for (const r of dedupedImpactRows) {
      const hop = Number(r.depth ?? 1);
      if (!byHop[hop]) byHop[hop] = [];
      byHop[hop].push(String(r.serviceName ?? r.serviceId ?? '?'));
      citations.push({ type: 'graph_node', id: String(r.serviceId ?? r.serviceName ?? ''), label: String(r.serviceName ?? r.serviceId ?? '') });
    }

    const hopLines = Object.entries(byHop)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([hop, names]) => `  Hop ${hop}: ${names.join(', ')}`)
      .join('\n');

    const ownerSet = new Set<string>();
    for (const r of dedupedImpactRows) {
      for (const o of (r.owners ?? [])) { if (o) ownerSet.add(String(o)); }
    }

    const overallRisk = highRisk.length > 0 ? 'HIGH' : medRisk.length > 0 ? 'MEDIUM' : 'LOW';
    const conf = highRisk.length > 0 ? CONFIDENCE.IMPACT_HIGH_RISK : medRisk.length > 0 ? CONFIDENCE.IMPACT_MED_RISK : CONFIDENCE.IMPACT_LOW_RISK;

    const parts: string[] = [
      `If ${serviceName} changes or its API is modified, ${dedupedImpactRows.length} service(s) will be affected across ${Object.keys(byHop).length} hop(s). Overall blast-radius risk: ${overallRisk}.`,
      `\nAffected services by dependency depth:\n${hopLines}`,
    ];

    if (highRisk.length > 0) {
      parts.push(`\nHIGH risk (${highRisk.length}): ${highRisk.map((r: any) => r.serviceName ?? r.serviceId).join(', ')} — these have critical-tagged dependency edges.`);
    }
    if (medRisk.length > 0) {
      parts.push(`MEDIUM risk (${medRisk.length}): ${medRisk.map((r: any) => r.serviceName ?? r.serviceId).join(', ')} — direct dependents (1 hop).`);
    }
    if (lowRisk.length > 0) {
      parts.push(`LOW risk (${lowRisk.length}): ${lowRisk.map((r: any) => r.serviceName ?? r.serviceId).join(', ')} — transitive dependents.`);
    }
    if (ownerSet.size > 0) {
      parts.push(`\nTeams to notify: ${[...ownerSet].join(', ')}.`);
    }

    return { answer: parts.join('\n'), citations, confidence: conf };
  }

  private buildOwnershipAnswer(serviceName: string, ownerRows: any[], context: RAGContext): StructuredResult {
    const citations: AIResponse['citations'] = [{ type: 'graph_node', id: serviceName, label: serviceName }];
    const row = ownerRows[0] as any;

    if (!row || !row.owners || row.owners.length === 0 || row.owners.every((o: any) => !o?.name)) {
      return {
        answer: `No ownership data found for ${serviceName} in the knowledge graph. This service has no CODEOWNERS entry and no committer history mapped yet. Consider running the GitHub connector or adding a CODEOWNERS file.`,
        citations,
        confidence: CONFIDENCE.OWNERSHIP_MISSING,
      };
    }

    const owners = (row.owners as any[]).filter((o) => o?.name);
    const topOwner = owners.reduce((best: any, o: any) =>
      (o.confidence ?? 0) > (best?.confidence ?? 0) ? o : best, owners[0]);

    const ownerLines = owners.map((o: any) => {
      const conf = o.confidence != null ? ` (confidence: ${o.confidence}/100)` : '';
      const evidence = Array.isArray(o.evidence) && o.evidence.length > 0 ? ` [${o.evidence.join(', ')}]` : '';
      return `  - ${o.name}${conf}${evidence}`;
    }).join('\n');

    const confScore = topOwner?.confidence ?? 50;
    const confLabel = confScore >= 70 ? 'HIGH' : confScore >= 40 ? 'MEDIUM' : 'LOW';
    const normalized = Math.min(CONFIDENCE.MAX_OWNERSHIP, 0.5 + confScore / 200);

    return {
      answer: `${serviceName} is owned by:\n${ownerLines}\n\nPrimary owner: ${topOwner.name} — ownership confidence: ${confScore}/100 (${confLabel}).\nEvidence: ${Array.isArray(topOwner.evidence) ? topOwner.evidence.join(', ') : 'CODEOWNERS'}.`,
      citations,
      confidence: normalized,
      low_confidence_message: normalized < 0.6 ? 'Ownership evidence is weak or incomplete.' : null,
    };
  }

  private buildHealthAnswer(serviceName: string, healthRows: any[], context: RAGContext): StructuredResult {
    const citations: AIResponse['citations'] = [{ type: 'graph_node', id: serviceName, label: serviceName }];
    const row = healthRows[0] as any;

    if (!row || row.overall == null) {
      return {
        answer: `Health score data for ${serviceName} has not been computed yet. Trigger a resync or check if the service has been fully indexed.`,
        citations,
        confidence: CONFIDENCE.KEYWORD_MISS,
      };
    }

    const overall = Number(row.overall);
    const grade = overall >= 85 ? 'A' : overall >= 70 ? 'B' : overall >= 55 ? 'C' : overall >= 40 ? 'D' : 'F';

    const dimensions = [
      row.ownership     != null ? `  Ownership:        ${row.ownership}/100`     : null,
      row.documentation != null ? `  Documentation:    ${row.documentation}/100` : null,
      row.dependency_risk != null ? `  Dependency Risk:  ${row.dependency_risk}/100` : null,
      row.bus_factor    != null ? `  Bus Factor:       ${row.bus_factor}/100`    : null,
      row.test_coverage != null ? `  Test Coverage:    ${row.test_coverage}/100` : null,
    ].filter(Boolean).join('\n');

    return {
      answer: `${serviceName} Engineering Health Score: ${overall}/100 (Grade ${grade}).\n\n${dimensions || 'Dimension breakdown not available.'}`,
      citations,
      confidence: CONFIDENCE.HEALTH,
      low_confidence_message: null,
    };
  }

  private buildDependencyAnswer(serviceName: string, depRows: any[], context: RAGContext): StructuredResult {
    const citations: AIResponse['citations'] = [{ type: 'graph_node', id: serviceName, label: serviceName }];
    const row = depRows[0] as any;

    if (!row) {
      return {
        answer: `No dependency data found for ${serviceName}. The service may not have been fully indexed yet.`,
        citations,
        confidence: CONFIDENCE.KEYWORD_MISS,
      };
    }

    const downstream = (row.downstream as any[] ?? []).filter((d) => d?.name);
    const upstream   = (row.upstream   as any[] ?? []).filter((u) => u?.name);

    const parts: string[] = [`Dependency map for ${serviceName}:`];

    if (downstream.length > 0) {
      parts.push(`\nDependencies (services ${serviceName} calls):\n${downstream.map((d: any) => `  - ${d.name}${d.criticality ? ` [criticality: ${d.criticality}]` : ''}`).join('\n')}`);
      for (const d of downstream) citations.push({ type: 'graph_node', id: d.name, label: d.name });
    } else {
      parts.push(`\nNo outbound dependencies found.`);
    }

    if (upstream.length > 0) {
      parts.push(`\nDepended on by (services that call ${serviceName}):\n${upstream.map((u: any) => `  - ${u.name}`).join('\n')}`);
      for (const u of upstream) citations.push({ type: 'graph_node', id: u.name, label: u.name });
    } else {
      parts.push(`\nNo upstream callers found.`);
    }

    const hasData = downstream.length > 0 || upstream.length > 0;
    return { answer: parts.join('\n'), citations, confidence: hasData ? CONFIDENCE.DEPENDENCY_HIT : CONFIDENCE.DEPENDENCY_MISS, low_confidence_message: hasData ? null : 'Dependency evidence is missing or incomplete.' };
  }

  private buildGeneralAnswer(context: RAGContext): StructuredResult {
    const parts: string[] = [];
    const citations: AIResponse['citations'] = [];

    for (const node of context.graphNodes.slice(0, 5)) {
      const s: any = (node as any).s ?? node;
      const serviceName = String(s.name ?? 'Unknown');
      const domain = s.domain ? ` (domain: ${s.domain})` : '';
      const health = s.health_score != null ? ` Health: ${s.health_score}/100.` : '';
      const owners = ((node as any).owners ?? []).filter((o: any) => o?.name);
      const deps   = ((node as any).deps   ?? []).filter((d: any) => d?.name);

      parts.push(`${serviceName}${domain}:${health}${owners.length > 0 ? ` Owned by ${owners.map((o: any) => o.name).join(', ')}.` : ''}${deps.length > 0 ? ` Depends on: ${deps.map((d: any) => d.name).join(', ')}.` : ''}`);
      citations.push({ type: 'graph_node', id: String(s.id ?? serviceName), label: serviceName });
    }

    const fileNames = context.documentChunks
      .slice(0, 4)
      .map((c) => c.content.match(/File: (.+)/)?.[1])
      .filter(Boolean);
    if (fileNames.length > 0) {
      parts.push(`Related files: ${fileNames.join(', ')}.`);
    }

    if (parts.length === 0) {
      return {
        answer: `No matching services found in the knowledge graph. Try asking about a specific service by name, or trigger a resync from the Admin page.`,
        citations: [],
        confidence: CONFIDENCE.LOW,
        low_confidence_message: LOW_CONFIDENCE_FALLBACK,
      };
    }

    const conf = citations.length >= 3 ? CONFIDENCE.GENERAL_MULTI_NODE : citations.length >= 1 ? CONFIDENCE.GENERAL_ONE_NODE : CONFIDENCE.KEYWORD_MISS;
    return { answer: parts.join('\n'), citations, confidence: conf, low_confidence_message: conf < 0.6 ? 'I do not have enough evidence to answer this confidently.' : null };
  }

  async createEmbedding(text: string): Promise<number[]> {
    const response = await axios.post(
      `${this.baseUrl}/api/embeddings`,
      { model: this.embeddingModel, prompt: text },
      { timeout: EMBEDDING_TIMEOUT_MS }
    );
    const embedding = response.data.embedding;
    return Array.isArray(embedding) ? embedding : [];
  }
}
