import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';
import { ASSISTANT_ERROR_CODES, EMBEDDING_DIMENSIONS } from '../constants/assistant.constants';
import { EmbeddingProvider } from './embedding-provider';

const BATCH_SIZE = 32;

interface OllamaEmbedResponse {
  embeddings?: number[][];
  error?: string;
}

/**
 * Local Ollama embeddings (`POST /api/embed`), for development only. The model must
 * output EMBEDDING_DIMENSIONS (1024) values to fit the vector(1024) column, e.g.
 * mxbai-embed-large.
 */
@Injectable()
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly configService: ConfigService) {}

  get modelId(): string {
    return `ollama:${this.getConfig().ollamaEmbeddingModel}`;
  }

  async embed(inputs: string[]): Promise<number[][]> {
    if (inputs.length === 0) {
      return [];
    }

    const config = this.getConfig();
    const vectors: number[][] = [];
    for (let offset = 0; offset < inputs.length; offset += BATCH_SIZE) {
      const batch = inputs.slice(offset, offset + BATCH_SIZE);
      vectors.push(...(await this.embedBatch(batch, config)));
    }
    return vectors;
  }

  private async embedBatch(batch: string[], config: AssistantConfig): Promise<number[][]> {
    let response: Response;
    try {
      response = await fetch(`${config.ollamaBaseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: config.ollamaEmbeddingModel, input: batch }),
      });
    } catch {
      throw unavailable(`Ollama is not reachable at ${config.ollamaBaseUrl} (is \`ollama serve\` running?)`);
    }

    const body = (await response.json().catch(() => ({}))) as OllamaEmbedResponse;
    if (!response.ok || !body.embeddings) {
      throw unavailable(`Ollama embeddings failed (${response.status}): ${body.error ?? 'unexpected response'}`);
    }
    if (body.embeddings.length !== batch.length) {
      throw unavailable('Ollama returned a different number of embeddings than inputs');
    }
    const wrongSize = body.embeddings.find((vector) => vector.length !== EMBEDDING_DIMENSIONS);
    if (wrongSize) {
      throw unavailable(
        `Ollama model "${config.ollamaEmbeddingModel}" returns ${wrongSize.length} dimensions; ` +
          `the assistant needs ${EMBEDDING_DIMENSIONS} (use mxbai-embed-large)`,
      );
    }
    return body.embeddings;
  }

  private getConfig(): AssistantConfig {
    const config = this.configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY);
    if (!config) {
      throw new Error('Assistant configuration is missing');
    }
    return config;
  }
}

function unavailable(message: string): ServiceUnavailableException {
  return new ServiceUnavailableException({ code: ASSISTANT_ERROR_CODES.UPSTREAM_ERROR, message });
}
