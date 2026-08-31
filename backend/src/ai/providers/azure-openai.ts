import axios from 'axios';
import { z } from 'zod';
import type { IAIProvider, RAGContext, AIResponse } from '../types';
import { buildSystemPrompt } from '../system-prompt';
import {
  AZURE_OPENAI_API_VERSION,
  RESPONSE_TEMPERATURE,
  AZURE_MAX_RESPONSE_TOKENS,
  CHAT_TIMEOUT_MS,
  EMBEDDING_TIMEOUT_MS,
  MAX_EMBEDDING_TEXT_CHARS,
  CONFIDENCE,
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

export class AzureOpenAIProvider implements IAIProvider {
  readonly name = 'azure_openai';
  readonly model: string;
  private endpoint: string;
  private apiKey: string;
  private embeddingDeployment: string;

  constructor(config: {
    endpoint: string;
    apiKey: string;
    deployment: string;
    embeddingDeployment: string;
  }) {
    this.endpoint = config.endpoint.replace(/\/$/, '');
    this.apiKey = config.apiKey;
    this.model = config.deployment;
    this.embeddingDeployment = config.embeddingDeployment;
  }

  async generateResponse(prompt: string, context: RAGContext): Promise<AIResponse> {
    const systemPrompt = buildSystemPrompt(context);
    const messages = [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Question: ${prompt}\n\nAnswer using ONLY the graph data in the system prompt. Reply ONLY as JSON:\n{ "answer": "<precise answer>", "citations": [], "confidence": 0.0-1.0, "low_confidence_message": null }`,
      },
    ];

    try {
      const url = `${this.endpoint}/openai/deployments/${this.model}/chat/completions?api-version=${AZURE_OPENAI_API_VERSION}`;
      const response = await axios.post(
        url,
        { messages, temperature: RESPONSE_TEMPERATURE, max_tokens: AZURE_MAX_RESPONSE_TOKENS },
        { headers: { 'api-key': this.apiKey, 'Content-Type': 'application/json' }, timeout: CHAT_TIMEOUT_MS },
      );

      const raw: string = response.data.choices?.[0]?.message?.content ?? '';
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = responseSchema.parse(JSON.parse(jsonMatch[0]));
        const normalizedCitations = parsed.citations.filter((citation) => citation.id && citation.label);
        const groundedConfidence = Math.max(parsed.confidence, parsed.citations.length > 0 ? 0.6 : CONFIDENCE.NO_DATA);
        const lowConfidenceMessage = groundedConfidence < 0.6 ? 'I do not have enough evidence to answer this confidently. Please ask about a specific service, or trigger a sync to refresh the graph.' : null;

        return {
          answer: parsed.answer,
          citations: normalizedCitations,
          confidence: groundedConfidence,
          low_confidence_message: lowConfidenceMessage,
          provider: this.name,
          model: this.model,
          graph_context_nodes: context.graphNodes.length,
          document_chunks_used: context.documentChunks.length,
        };
      }
      return this._fallbackResponse(raw, context);
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message ?? String(err?.message ?? err);
      return this._fallbackResponse(`Azure OpenAI error: ${msg}`, context);
    }
  }

  async createEmbedding(text: string): Promise<number[]> {
    const url = `${this.endpoint}/openai/deployments/${this.embeddingDeployment}/embeddings?api-version=${AZURE_OPENAI_API_VERSION}`;
    const response = await axios.post(
      url,
      { input: text.slice(0, MAX_EMBEDDING_TEXT_CHARS) },
      { headers: { 'api-key': this.apiKey, 'Content-Type': 'application/json' }, timeout: EMBEDDING_TIMEOUT_MS },
    );
    const embedding = response.data.data?.[0]?.embedding;
    return Array.isArray(embedding) ? embedding : [];
  }

  private _fallbackResponse(message: string, context: RAGContext): AIResponse {
    return {
      answer: message,
      citations: [],
      confidence: CONFIDENCE.LOW,
      low_confidence_message: 'I do not have enough evidence to answer this confidently. Please ask about a specific service, or trigger a sync to refresh the graph.',
      provider: this.name,
      model: this.model,
      graph_context_nodes: context.graphNodes.length,
      document_chunks_used: context.documentChunks.length,
    };
  }
}
