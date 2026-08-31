import type { RAGContext } from './types';
import { CONTEXT_NODE_DISPLAY_LIMIT, DOC_CONTEXT_DISPLAY_LIMIT } from './constants';

/**
 * Builds the system prompt sent to any LLM provider.
 * Extracted here to avoid duplicating the logic across OllamaProvider and AzureOpenAIProvider.
 */
export function buildSystemPrompt(context: RAGContext, draftAnswer?: string): string {
  const ic = context.intentContext as Record<string, any> | undefined;
  const intent = ic?.intent as Record<string, any> | undefined;
  const contextBlock = buildContextBlock(ic, intent, context);

  const docContext = context.documentChunks
    .slice(0, DOC_CONTEXT_DISPLAY_LIMIT)
    .map((c) => `  [doc] ${c.document_id}: ${c.content.slice(0, 300)}`)
    .join('\n');

  const draftSection = draftAnswer
    ? `\nDRAFT ANSWER (improve if possible, keep factual):\n${draftAnswer}`
    : '';

  return `You are GraphForge AI, an Engineering Intelligence Assistant.
Answer the user's question precisely using ONLY the graph data below. Do not invent data.
Reply ONLY with JSON: { "answer": "...", "citations": [], "confidence": 0.0-1.0, "low_confidence_message": null }

GRAPH DATA:
${contextBlock || 'none'}

DOCUMENT CONTEXT:
${docContext || 'none'}${draftSection}`;
}

function buildContextBlock(
  ic: Record<string, any> | undefined,
  intent: Record<string, any> | undefined,
  context: RAGContext,
): string {
  if (ic && intent?.type === 'impact' && (ic.impactRows as any[])?.length > 0) {
    return (
      `IMPACT ANALYSIS for ${intent.serviceName}:\n` +
      (ic.impactRows as any[])
        .map(
          (r: any) =>
            `  - ${r.serviceName} | depth: ${r.depth} | risk: ${r.riskLevel} | owners: ${(r.owners ?? []).join(', ')}`,
        )
        .join('\n')
    );
  }

  if (ic && intent?.type === 'ownership' && (ic.ownerRows as any[])?.length > 0) {
    const owners = ((ic.ownerRows as any[])[0]?.owners ?? []).filter((o: any) => o?.name);
    return (
      `OWNERSHIP for ${intent.serviceName}:\n` +
      (owners as any[])
        .map((o: any) => `  - ${o.name} confidence=${o.confidence} evidence=${(o.evidence ?? []).join(',')}`)
        .join('\n')
    );
  }

  if (ic && intent?.type === 'health' && (ic.healthRows as any[])?.length > 0) {
    const h = (ic.healthRows as any[])[0];
    return `HEALTH for ${intent.serviceName}: overall=${h.overall} ownership=${h.ownership} docs=${h.documentation} dep_risk=${h.dependency_risk} bus_factor=${h.bus_factor} test_coverage=${h.test_coverage}`;
  }

  if (ic && intent?.type === 'dependencies' && (ic.depRows as any[])?.length > 0) {
    const d = (ic.depRows as any[])[0];
    return (
      `DEPENDENCIES for ${intent.serviceName}:\n` +
      `Downstream: ${(d.downstream ?? []).map((x: any) => x.name).join(', ')}\n` +
      `Upstream: ${(d.upstream ?? []).map((x: any) => x.name).join(', ')}`
    );
  }

  return context.graphNodes
    .slice(0, CONTEXT_NODE_DISPLAY_LIMIT)
    .map((n: any) => {
      const s = n.s ?? n;
      return `  - ${s.name ?? '?'} (domain: ${s.domain ?? '?'}, health: ${s.health_score ?? '?'})`;
    })
    .join('\n');
}
