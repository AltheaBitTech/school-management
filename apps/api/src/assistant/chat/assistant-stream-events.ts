import { AssistantSourceRef } from '../knowledge/knowledge-retrieval.service';

export type AssistantStreamEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_status'; label: string }
  | { type: 'sources'; sources: AssistantSourceRef[] }
  | { type: 'done'; messageId: string; text: string; conversationTitle: string }
  | { type: 'error'; code: string; message: string };

/** Serializes one event in text/event-stream format. */
export function formatSseEvent(event: AssistantStreamEvent): string {
  const { type, ...payload } = event;
  return `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
}
