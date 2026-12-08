import { apiClient, apiStream } from '@/lib/api/client';
import type { PaginationMeta } from '@/lib/departments/departments-client';

export interface AssistantSource {
  type: 'notice' | 'document' | 'help';
  title: string;
  href: string | null;
}

export interface AssistantConversation {
  id: string;
  title: string;
  /** False when the conversation was started under another role; it is then read-only. */
  isCurrentRole: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  sources: AssistantSource[];
  createdAt: string;
}

export type AssistantStreamEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_status'; label: string }
  | { type: 'sources'; sources: AssistantSource[] }
  | { type: 'done'; messageId: string; text: string; conversationTitle: string }
  | { type: 'error'; code: string; message: string };

export type KnowledgeDocumentStatus = 'PENDING' | 'INDEXED' | 'FAILED';

export interface KnowledgeDocument {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  audienceRoleCodes: string[];
  status: KnowledgeDocumentStatus;
  lastError: string | null;
  indexedAt: string | null;
  createdAt: string;
}

export async function listAssistantConversations(page = 1, pageSize = 20) {
  return apiClient.get<{ data: AssistantConversation[]; meta: PaginationMeta }>(
    `/assistant/conversations?page=${page}&pageSize=${pageSize}`,
    { auth: true },
  );
}

export async function createAssistantConversation(): Promise<AssistantConversation> {
  const response = await apiClient.post<{ data: AssistantConversation }>('/assistant/conversations', {});
  return response.data;
}

export async function getAssistantMessages(conversationId: string) {
  return apiClient.get<{
    data: AssistantMessage[];
    conversation: Pick<AssistantConversation, 'id' | 'title' | 'isCurrentRole'>;
  }>(`/assistant/conversations/${conversationId}/messages`, { auth: true });
}

export async function archiveAssistantConversation(conversationId: string): Promise<void> {
  await apiClient.post<void>(`/assistant/conversations/${conversationId}/archive`, {});
}

const STREAM_EVENT_TYPES = new Set(['text_delta', 'tool_status', 'sources', 'done', 'error']);

/** Sends a message and reports each streamed event. Resolves when the stream ends. */
export async function sendAssistantMessage(
  conversationId: string,
  message: string,
  onEvent: (event: AssistantStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  await apiStream(
    `/assistant/conversations/${conversationId}/messages`,
    { message },
    ({ event, data }) => {
      if (STREAM_EVENT_TYPES.has(event) && data && typeof data === 'object') {
        onEvent({ type: event, ...(data as object) } as AssistantStreamEvent);
      }
    },
    { signal },
  );
}

export async function listKnowledgeDocuments(page = 1, pageSize = 25) {
  return apiClient.get<{ data: KnowledgeDocument[]; meta: PaginationMeta }>(
    `/assistant/knowledge-documents?page=${page}&pageSize=${pageSize}`,
    { auth: true },
  );
}

export async function createKnowledgeDocument(payload: {
  fileId: string;
  title: string;
  audienceRoleCodes: string[];
}): Promise<KnowledgeDocument> {
  const response = await apiClient.post<{ data: KnowledgeDocument }>('/assistant/knowledge-documents', payload);
  return response.data;
}

export async function reindexKnowledgeDocument(id: string): Promise<KnowledgeDocument> {
  const response = await apiClient.post<{ data: KnowledgeDocument }>(
    `/assistant/knowledge-documents/${id}/reindex`,
    {},
  );
  return response.data;
}

export async function archiveKnowledgeDocument(id: string): Promise<void> {
  await apiClient.post<void>(`/assistant/knowledge-documents/${id}/archive`, {});
}
