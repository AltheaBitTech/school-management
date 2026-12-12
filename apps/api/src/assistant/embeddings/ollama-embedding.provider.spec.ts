import 'reflect-metadata';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY } from '../../config/assistant.configuration';
import { EMBEDDING_DIMENSIONS } from '../constants/assistant.constants';
import { OllamaEmbeddingProvider } from './ollama-embedding.provider';

const configService = {
  get: (key: string) =>
    key === ASSISTANT_CONFIG_KEY
      ? { ollamaBaseUrl: 'http://ollama.test', ollamaEmbeddingModel: 'mxbai-embed-large' }
      : undefined,
} as unknown as ConfigService;

const vector = (size = EMBEDDING_DIMENSIONS) => Array.from({ length: size }, () => 0.1);

describe('OllamaEmbeddingProvider', () => {
  const fetchMock = jest.fn();
  const provider = new OllamaEmbeddingProvider(configService);

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('names its vector space after the model', () => {
    expect(provider.modelId).toBe('ollama:mxbai-embed-large');
  });

  it('embeds in batches of 32, in order', async () => {
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
      const { input } = JSON.parse(init.body) as { input: string[] };
      return new Response(JSON.stringify({ embeddings: input.map(() => vector()) }), { status: 200 });
    });

    const inputs = Array.from({ length: 40 }, (_, i) => `chunk ${i}`);
    const vectors = await provider.embed(inputs);

    expect(vectors).toHaveLength(40);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('http://ollama.test/api/embed');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).input).toHaveLength(8);
  });

  it('rejects a model with the wrong number of dimensions', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ embeddings: [vector(768)] }), { status: 200 }));

    await expect(provider.embed(['x'])).rejects.toThrow(ServiceUnavailableException);
    await expect(provider.embed(['x'])).rejects.toMatchObject({
      response: { message: expect.stringContaining('768 dimensions') },
    });
  });

  it('reports an unreachable server', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(provider.embed(['x'])).rejects.toMatchObject({
      response: { message: expect.stringContaining('not reachable') },
    });
  });
});
