import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';
import { ASSISTANT_ERROR_CODES, EMBEDDING_DIMENSIONS } from '../constants/assistant.constants';
import { EmbeddingInputType, EmbeddingProvider } from './embedding-provider';

const VOYAGE_EMBEDDINGS_URL = 'https://api.voyageai.com/v1/embeddings';
const BATCH_SIZE = 64;
const MAX_ATTEMPTS = 3;

interface VoyageEmbeddingResponse {
  data: Array<{ embedding: number[]; index: number }>;
}

/**
 * Voyage AI embeddings. Only the text passed in is sent; Voyage returns vectors and
 * nothing is stored on their side for us. Vectors live in our Postgres (pgvector).
 */
@Injectable()
export class VoyageEmbeddingProvider implements EmbeddingProvider {
  private readonly logger = new Logger(VoyageEmbeddingProvider.name);

  constructor(private readonly configService: ConfigService) {}

  get modelId(): string {
    return `voyage:${this.configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY)?.voyageModel ?? 'unknown'}`;
  }

  async embed(inputs: string[], inputType: EmbeddingInputType): Promise<number[][]> {
    if (inputs.length === 0) {
      return [];
    }

    const config = this.configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY);
    if (!config?.voyageApiKey) {
      throw new ServiceUnavailableException({
        code: ASSISTANT_ERROR_CODES.NOT_CONFIGURED,
        message: 'The assistant is not configured',
      });
    }

    const vectors: number[][] = [];
    for (let offset = 0; offset < inputs.length; offset += BATCH_SIZE) {
      const batch = inputs.slice(offset, offset + BATCH_SIZE);
      vectors.push(...(await this.embedBatch(batch, inputType, config.voyageApiKey, config.voyageModel)));
    }
    return vectors;
  }

  private async embedBatch(
    batch: string[],
    inputType: EmbeddingInputType,
    apiKey: string,
    model: string,
  ): Promise<number[][]> {
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(VOYAGE_EMBEDDINGS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          input: batch,
          model,
          input_type: inputType,
          output_dimension: EMBEDDING_DIMENSIONS,
        }),
      });

      if (response.ok) {
        const body = (await response.json()) as VoyageEmbeddingResponse;
        const ordered = [...body.data].sort((a, b) => a.index - b.index).map((item) => item.embedding);
        if (ordered.length !== batch.length || ordered.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
          throw new ServiceUnavailableException({
            code: ASSISTANT_ERROR_CODES.UPSTREAM_ERROR,
            message: 'The embedding service returned an unexpected response',
          });
        }
        return ordered;
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= MAX_ATTEMPTS) {
        this.logger.warn(`Voyage embeddings failed with HTTP ${response.status}`);
        throw new ServiceUnavailableException({
          code:
            response.status === 429
              ? ASSISTANT_ERROR_CODES.RATE_LIMITED
              : ASSISTANT_ERROR_CODES.UPSTREAM_ERROR,
          message: 'The embedding service is unavailable, please try again',
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** (attempt - 1)));
    }
  }
}
