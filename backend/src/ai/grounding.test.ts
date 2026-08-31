import { describe, it, expect } from 'vitest';
import { OllamaProvider } from './providers/ollama';

describe('AI grounding', () => {
  it('returns low-confidence fallback when there is no authorized evidence', async () => {
    const provider = new OllamaProvider({
      baseUrl: 'http://localhost:11434',
      model: 'llama3.2:3b',
      embeddingModel: 'nomic-embed-text',
    });

    const response = await provider.generateResponse('Who owns Payment Service?', {
      graphNodes: [],
      documentChunks: [],
      intentContext: {
        intent: { type: 'ownership', serviceName: 'Payment Service' },
      },
    });

    expect(response.confidence).toBeLessThan(0.5);
    expect(response.low_confidence_message).toContain('not enough evidence');
    expect(response.citations).toHaveLength(0);
  });
});
