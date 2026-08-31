export interface RAGContext {
  graphNodes: unknown[];
  documentChunks: Array<{ document_id: string; content: string }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  intentContext?: Record<string, any>;
}

export interface Citation {
  type: 'graph_node' | 'document' | 'commit' | 'work_item';
  id: string;
  label: string;
  url?: string;
  excerpt?: string;
}

export interface AIResponse {
  answer: string;
  citations: Citation[];
  confidence: number;
  low_confidence_message?: string | null;
  provider: string;
  model: string;
  graph_context_nodes: number;
  document_chunks_used: number;
}

export interface IAIProvider {
  name: string;
  model: string;
  generateResponse(prompt: string, context: RAGContext): Promise<AIResponse>;
  createEmbedding(text: string): Promise<number[]>;
}
