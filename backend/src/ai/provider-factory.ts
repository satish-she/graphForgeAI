import { config } from '../config';
import { OllamaProvider } from './providers/ollama';
import { AzureOpenAIProvider } from './providers/azure-openai';
import type { IAIProvider } from './types';

let _provider: IAIProvider | null = null;

export function getAIProvider(): IAIProvider {
  if (_provider) return _provider;
  switch (config.ai.provider) {
    case 'azure_openai': {
      const { endpoint, apiKey, deployment, embeddingDeployment } = config.ai.azureOpenai;
      if (endpoint && apiKey && deployment && embeddingDeployment) {
        _provider = new AzureOpenAIProvider({ endpoint, apiKey, deployment, embeddingDeployment });
      } else {
        console.warn('azure_openai selected but AZURE_OPENAI_ENDPOINT/API_KEY/DEPLOYMENT env vars are missing — falling back to ollama');
        _provider = new OllamaProvider(config.ai.ollama);
      }
      break;
    }
    case 'openai':
      // OpenAI direct — deferred to Phase 2; fall back to Ollama
      console.warn('openai provider is Phase 2 — falling back to ollama');
      _provider = new OllamaProvider(config.ai.ollama);
      break;
    case 'ollama':
    default:
      _provider = new OllamaProvider(config.ai.ollama);
  }
  return _provider;
}

export function resetAIProvider(): void {
  _provider = null;
}
