export type EmbeddingInputType = 'document' | 'query';

export interface EmbeddingProvider {
  /**
   * Identifies the vector space (provider + model). It is part of each source's content
   * hash, so switching models re-embeds everything instead of mixing incomparable vectors.
   */
  readonly modelId: string;
  /** Returns one vector per input, in input order. */
  embed(inputs: string[], inputType: EmbeddingInputType): Promise<number[][]>;
}

export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');
