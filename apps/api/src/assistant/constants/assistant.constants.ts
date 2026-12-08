export const ASSISTANT_ERROR_CODES = {
  CONVERSATION_NOT_FOUND: 'ASSISTANT_CONVERSATION_NOT_FOUND',
  CONVERSATION_FULL: 'ASSISTANT_CONVERSATION_FULL',
  ROLE_CHANGED: 'ASSISTANT_ROLE_CHANGED',
  NO_ACTIVE_ROLE: 'ASSISTANT_NO_ACTIVE_ROLE',
  RATE_LIMITED: 'ASSISTANT_RATE_LIMITED',
  UPSTREAM_ERROR: 'ASSISTANT_UPSTREAM_ERROR',
  NOT_CONFIGURED: 'ASSISTANT_NOT_CONFIGURED',
  KNOWLEDGE_DOCUMENT_NOT_FOUND: 'ASSISTANT_KNOWLEDGE_DOCUMENT_NOT_FOUND',
  KNOWLEDGE_FILE_NOT_FOUND: 'ASSISTANT_KNOWLEDGE_FILE_NOT_FOUND',
  KNOWLEDGE_FILE_TYPE_UNSUPPORTED: 'ASSISTANT_KNOWLEDGE_FILE_TYPE_UNSUPPORTED',
  KNOWLEDGE_INVALID_ROLE_CODES: 'ASSISTANT_KNOWLEDGE_INVALID_ROLE_CODES',
  KNOWLEDGE_NO_TEXT: 'ASSISTANT_KNOWLEDGE_NO_TEXT',
} as const;

export const ASSISTANT_PERMISSIONS = {
  USE: 'assistant.use',
  KNOWLEDGE_VIEW: 'assistant.knowledge.view',
  KNOWLEDGE_MANAGE: 'assistant.knowledge.manage',
} as const;

/** Dimensions of voyage-3.5 embeddings; must match vector(1024) in the migration. */
export const EMBEDDING_DIMENSIONS = 1024;

export const ASSISTANT_LIMITS = {
  /** Longest user message accepted, in characters. */
  maxUserMessageLength: 4000,
  /** User turns per conversation; history is never truncated, so a full chat must be restarted. */
  maxUserTurnsPerConversation: 40,
  maxOutputTokens: 16000,
  retrievalTopK: 8,
  /** Rows fetched from the vector index before the visibility re-check trims them. */
  retrievalCandidateMultiplier: 3,
  toolPageSize: 10,
  noticeBatchPerRun: 25,
  documentBatchPerRun: 5,
  conversationTitleLength: 80,
} as const;
