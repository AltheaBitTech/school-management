export type EmbeddingInputType = 'document' | 'query';

export interface EmbeddingProvider {
  /** Returns one vector per input, in input order. */
  embed(inputs: string[], inputType: EmbeddingInputType): Promise<number[][]>;
}

export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');
