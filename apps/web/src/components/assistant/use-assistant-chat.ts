'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import {
  archiveAssistantConversation,
  createAssistantConversation,
  getAssistantMessages,
  listAssistantConversations,
  sendAssistantMessage,
  type AssistantConversation,
  type AssistantMessage,
  type AssistantSource,
} from '@/lib/assistant/assistant-client';

export interface StreamingReply {
  text: string;
  toolStatus: string | null;
  sources: AssistantSource[];
}

const FRIENDLY_ERRORS: Record<string, string> = {
  ASSISTANT_ROLE_CHANGED: 'You switched role. Start a new conversation to continue.',
  ASSISTANT_CONVERSATION_FULL: 'This conversation is full. Start a new conversation.',
  FEATURE_DISABLED: 'The assistant is not available right now.',
};

function toMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code && FRIENDLY_ERRORS[error.code]) return FRIENDLY_ERRORS[error.code];
    if (error.statusCode === 429) return 'You are sending messages too quickly. Wait a moment and try again.';
    if (error.statusCode < 500) return error.message;
  }
  return 'The assistant could not answer right now. Please try again.';
}

/**
 * State for the assistant drawer: conversations, the open conversation's messages, and
 * the reply being streamed. `resetKey` (the active role) clears everything when the user
 * switches role, so nothing seen under one role carries over.
 */
export function useAssistantChat(resetKey: string) {
  const [conversations, setConversations] = useState<AssistantConversation[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);
  const [active, setActive] = useState<Pick<AssistantConversation, 'id' | 'title' | 'isCurrentRole'> | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [streaming, setStreaming] = useState<StreamingReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    setConversations([]);
    setActive(null);
    setMessages([]);
    setStreaming(null);
    setError(null);
  }, [resetKey]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const loadConversations = useCallback(async () => {
    setIsLoadingConversations(true);
    try {
      const response = await listAssistantConversations();
      setConversations(response.data);
      setError(null);
    } catch (loadError) {
      setError(toMessage(loadError));
    } finally {
      setIsLoadingConversations(false);
    }
  }, []);

  const openConversation = useCallback(async (conversationId: string) => {
    setIsLoadingMessages(true);
    setError(null);
    try {
      const response = await getAssistantMessages(conversationId);
      setActive(response.conversation);
      setMessages(response.data);
    } catch (loadError) {
      setError(toMessage(loadError));
    } finally {
      setIsLoadingMessages(false);
    }
  }, []);

  const startNewConversation = useCallback(() => {
    abortRef.current?.abort();
    setActive(null);
    setMessages([]);
    setStreaming(null);
    setError(null);
  }, []);

  const archiveConversation = useCallback(
    async (conversationId: string) => {
      await archiveAssistantConversation(conversationId);
      setConversations((current) => current.filter((item) => item.id !== conversationId));
      if (active?.id === conversationId) startNewConversation();
    },
    [active?.id, startNewConversation],
  );

  /** Sends a message. Resolves false when it failed, so the caller can keep the draft. */
  const send = useCallback(
    async (text: string): Promise<boolean> => {
      const trimmed = text.trim();
      if (!trimmed || streaming) return false;
      setError(null);

      let conversation = active;
      try {
        if (!conversation) {
          const created = await createAssistantConversation();
          conversation = created;
          setActive(created);
          setConversations((current) => [created, ...current]);
        }
      } catch (createError) {
        setError(toMessage(createError));
        return false;
      }

      const optimistic: AssistantMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        text: trimmed,
        sources: [],
        createdAt: new Date().toISOString(),
      };
      setMessages((current) => [...current, optimistic]);
      setStreaming({ text: '', toolStatus: null, sources: [] });

      const controller = new AbortController();
      abortRef.current = controller;
      let finished = false;
      let latestSources: AssistantSource[] = [];
      let failed: string | null = null;
      const conversationId = conversation.id;

      try {
        await sendAssistantMessage(
          conversationId,
          trimmed,
          (event) => {
            switch (event.type) {
              case 'text_delta':
                setStreaming((current) => current && { ...current, text: current.text + event.text, toolStatus: null });
                break;
              case 'tool_status':
                setStreaming((current) => current && { ...current, toolStatus: event.label });
                break;
              case 'sources':
                latestSources = event.sources;
                setStreaming((current) => current && { ...current, sources: event.sources });
                break;
              case 'done':
                finished = true;
                setMessages((list) => [
                  ...list,
                  {
                    id: event.messageId,
                    role: 'assistant',
                    text: event.text,
                    sources: latestSources,
                    createdAt: new Date().toISOString(),
                  },
                ]);
                setStreaming(null);
                setActive((current) => current && { ...current, title: event.conversationTitle });
                setConversations((list) =>
                  list.map((item) => (item.id === conversationId ? { ...item, title: event.conversationTitle } : item)),
                );
                break;
              case 'error':
                failed = event.message;
                break;
            }
          },
          controller.signal,
        );
      } catch (streamError) {
        if (controller.signal.aborted) {
          failed = null;
        } else {
          failed = toMessage(streamError);
        }
      } finally {
        abortRef.current = null;
      }

      if (!finished) {
        // Nothing was saved on the server: drop the optimistic message so a retry is clean.
        setMessages((current) => current.filter((message) => message.id !== optimistic.id));
        setStreaming(null);
        if (failed) setError(failed);
        return false;
      }
      return true;
    },
    [active, streaming],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  return {
    conversations,
    isLoadingConversations,
    active,
    messages,
    isLoadingMessages,
    streaming,
    error,
    loadConversations,
    openConversation,
    startNewConversation,
    archiveConversation,
    send,
    stop,
    clearError: () => setError(null),
  };
}
