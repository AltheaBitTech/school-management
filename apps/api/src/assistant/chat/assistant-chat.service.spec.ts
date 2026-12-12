import Anthropic from '@anthropic-ai/sdk';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AssistantMessageRole, InstitutionType } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.types';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';
import { ASSISTANT_ERROR_CODES } from '../constants/assistant.constants';
import { AnthropicLlmProvider } from '../llm/anthropic-llm.provider';
import { AssistantStreamEvent } from './assistant-stream-events';
import { AssistantChatService, toConversationTitle } from './assistant-chat.service';

const user: AuthenticatedUser = {
  userId: 'user-a',
  organizationId: 'org-a',
  sessionId: 's',
  activeRoleId: 'role-teacher',
  activeRoleCode: 'TEACHER',
  email: 't@example.test',
};

const config: AssistantConfig = {
  enabled: true,
  model: 'claude-opus-5-5',
  effort: 'medium',
  maxToolIterations: 2,
  voyageModel: 'voyage-3.5',
  llmProvider: 'anthropic',
  embeddingProvider: 'voyage',
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaChatModel: 'qwen3:8b',
  ollamaEmbeddingModel: 'mxbai-embed-large',
};

type FakeMessage = {
  content: Array<Record<string, unknown>>;
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
};

function message(content: FakeMessage['content'], stopReason: string): FakeMessage {
  return { content, stop_reason: stopReason, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2 } };
}

/** Mimics client.beta.messages.stream(): async-iterable events plus finalMessage(). */
function fakeStream(final: FakeMessage) {
  const events: unknown[] = [];
  for (const block of final.content) {
    events.push({ type: 'content_block_start', content_block: block });
    if (block.type === 'text') {
      events.push({ type: 'content_block_delta', delta: { type: 'text_delta', text: block.text } });
    }
  }
  return {
    async *[Symbol.asyncIterator]() {
      yield* events;
    },
    finalMessage: async () => final,
  };
}

function build(responses: FakeMessage[]) {
  // Captured request bodies, inspected loosely in assertions.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const streamCalls: Array<Record<string, any>> = [];
  const client = {
    beta: {
      messages: {
        stream: jest.fn((params: Record<string, unknown>) => {
          streamCalls.push(JSON.parse(JSON.stringify(params)));
          const next = responses.shift();
          if (!next) throw new Error('unexpected extra call');
          return fakeStream(next);
        }),
      },
    },
  };

  const tx = {
    assistantMessage: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: `msg-${data.role}` })),
    },
    assistantConversation: { update: jest.fn().mockResolvedValue({}) },
  };

  const prisma = {
    assistantConversation: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'conv-1',
        organizationId: 'org-a',
        userId: 'user-a',
        activeRoleId: 'role-teacher',
        title: 'New conversation',
      }),
    },
    role: { findFirst: jest.fn().mockResolvedValue({ code: 'TEACHER', name: 'Teacher' }) },
    organization: {
      findUnique: jest.fn().mockResolvedValue({
        name: 'Green Valley',
        institutionType: InstitutionType.COLLEGE,
        settings: null,
      }),
    },
    assistantMessage: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };

  const permissionsService = {
    getEffectivePermissions: jest.fn().mockResolvedValue(['assistant.use', 'staff.self.leave.view']),
  };

  const toolsService = {
    getToolsFor: jest.fn().mockReturnValue([
      {
        name: 'get_my_leave_balances',
        description: 'balances',
        statusLabel: 'Checking your leave balances',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
    ]),
    findTool: jest.fn().mockReturnValue({ statusLabel: 'Checking your leave balances' }),
    execute: jest.fn().mockResolvedValue({ content: '{"data":[{"remaining":4}]}' }),
  };

  const configService = {
    get: (key: string) => (key === ASSISTANT_CONFIG_KEY ? config : undefined),
  } as unknown as ConfigService;

  const service = new AssistantChatService(
    prisma as never,
    permissionsService as never,
    toolsService as never,
    configService,
    // The loop is exercised through the real Claude provider over a mocked SDK client.
    new AnthropicLlmProvider(configService, client as unknown as Anthropic),
  );

  return { service, prisma, tx, toolsService, permissionsService, streamCalls, client };
}

async function collect(generator: AsyncGenerator<AssistantStreamEvent>): Promise<AssistantStreamEvent[]> {
  const out: AssistantStreamEvent[] = [];
  for await (const event of generator) out.push(event);
  return out;
}

describe('AssistantChatService', () => {
  describe('prepareTurn', () => {
    it('only loads conversations owned by the user in their organization', async () => {
      const { service, prisma } = build([]);
      prisma.assistantConversation.findFirst.mockResolvedValue(null);

      await expect(service.prepareTurn(user, 'conv-x', 'hi')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.assistantConversation.findFirst).toHaveBeenCalledWith({
        where: { id: 'conv-x', organizationId: 'org-a', userId: 'user-a', archivedAt: null },
      });
    });

    it('rejects a conversation started under a different role', async () => {
      const { service } = build([]);
      const promise = service.prepareTurn({ ...user, activeRoleId: 'role-admin' }, 'conv-1', 'hi');
      await expect(promise).rejects.toBeInstanceOf(ConflictException);
      await expect(promise).rejects.toMatchObject({ response: { code: ASSISTANT_ERROR_CODES.ROLE_CHANGED } });
    });

    it('rejects a full conversation', async () => {
      const { service, prisma } = build([]);
      prisma.assistantMessage.findMany.mockResolvedValue(
        Array.from({ length: 40 }, () => ({ role: AssistantMessageRole.USER, content: [] })),
      );
      await expect(service.prepareTurn(user, 'conv-1', 'hi')).rejects.toMatchObject({
        response: { code: ASSISTANT_ERROR_CODES.CONVERSATION_FULL },
      });
    });

    it('resolves permissions from the active role and uses the institution terminology', async () => {
      const { service, permissionsService } = build([]);
      const turn = await service.prepareTurn(user, 'conv-1', 'hi');
      expect(permissionsService.getEffectivePermissions).toHaveBeenCalledWith('user-a', 'org-a', 'role-teacher');
      expect(turn.toolContext.activeRoleCode).toBe('TEACHER');
      expect(turn.userContext).toContain('Green Valley');
      expect(turn.userContext).toContain('Program');
    });

    it('replays stored history: user rows as text, assistant rows as their saved messages', async () => {
      const { service, prisma } = build([]);
      prisma.assistantMessage.findMany.mockResolvedValue([
        { role: AssistantMessageRole.USER, content: [{ type: 'text', text: 'first' }] },
        {
          role: AssistantMessageRole.ASSISTANT,
          content: [{ role: 'assistant', content: [{ type: 'text', text: 'answer' }] }],
        },
      ]);
      const turn = await service.prepareTurn(user, 'conv-1', 'second');
      expect(turn.history).toEqual([
        { role: 'user', content: [{ type: 'text', text: 'first' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'answer' }] },
      ]);
      expect(turn.isFirstTurn).toBe(false);
    });
  });

  describe('streamTurn', () => {
    it('runs a tool round trip, streams text and persists the whole turn', async () => {
      const { service, toolsService, streamCalls, tx } = build([
        message([{ type: 'tool_use', id: 'tu1', name: 'get_my_leave_balances', input: {} }], 'tool_use'),
        message([{ type: 'text', text: 'You have 4 days left.' }], 'end_turn'),
      ]);

      const turn = await service.prepareTurn(user, 'conv-1', 'How much leave do I have?');
      const events = await collect(service.streamTurn(turn));

      expect(events).toEqual([
        { type: 'tool_status', label: 'Checking your leave balances' },
        { type: 'text_delta', text: 'You have 4 days left.' },
        {
          type: 'done',
          messageId: 'msg-ASSISTANT',
          text: 'You have 4 days left.',
          conversationTitle: 'How much leave do I have?',
        },
      ]);

      expect(toolsService.execute).toHaveBeenCalledWith('get_my_leave_balances', {}, turn.toolContext);

      // Second request carries the tool result paired with the tool_use.
      const second = streamCalls[1];
      expect(second.messages.at(-1)).toEqual({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tu1', content: '{"data":[{"remaining":4}]}' }],
      });
      expect(second.model).toBe('claude-opus-5-5');
      expect(second.thinking).toEqual({ type: 'adaptive' });
      expect(second.fallbacks).toBe('default');
      expect(second.system[0].cache_control).toEqual({ type: 'ephemeral' });
      expect(second.tools.map((t: { name: string }) => t.name)).toEqual(['get_my_leave_balances']);

      const saved = tx.assistantMessage.create.mock.calls.map(([arg]) => arg.data);
      expect(saved[0]).toMatchObject({ role: 'USER', organizationId: 'org-a', displayText: 'How much leave do I have?' });
      expect(saved[1]).toMatchObject({ role: 'ASSISTANT', displayText: 'You have 4 days left.', inputTokens: 20, outputTokens: 10 });
      expect(saved[1].content).toHaveLength(3); // assistant tool_use, user tool_result, assistant text
    });

    it('reports a tool failure to the model as an error result instead of failing the turn', async () => {
      const { service, toolsService, streamCalls } = build([
        message([{ type: 'tool_use', id: 'tu1', name: 'get_my_leave_balances', input: {} }], 'tool_use'),
        message([{ type: 'text', text: 'I could not find your records.' }], 'end_turn'),
      ]);
      toolsService.execute.mockRejectedValue(new Error('db down'));

      const turn = await service.prepareTurn(user, 'conv-1', 'balance?');
      const events = await collect(service.streamTurn(turn));

      expect(events.at(-1)?.type).toBe('done');
      expect(streamCalls[1].messages.at(-1).content[0]).toMatchObject({ is_error: true, tool_use_id: 'tu1' });
    });

    it('forces a final answer without tools once the iteration cap is reached', async () => {
      const toolTurn = () =>
        message([{ type: 'tool_use', id: `tu${Math.random()}`, name: 'get_my_leave_balances', input: {} }], 'tool_use');
      const { service, streamCalls } = build([
        toolTurn(),
        toolTurn(),
        message([{ type: 'text', text: 'Here is what I found.' }], 'end_turn'),
      ]);

      const turn = await service.prepareTurn(user, 'conv-1', 'loop');
      await collect(service.streamTurn(turn));

      expect(streamCalls).toHaveLength(3);
      expect(streamCalls[0].tool_choice).toBeUndefined();
      expect(streamCalls[2].tool_choice).toEqual({ type: 'none' });
    });

    it('shows a friendly message on refusal and still persists the turn', async () => {
      const { service, tx } = build([message([], 'refusal')]);
      const turn = await service.prepareTurn(user, 'conv-1', 'something');
      const events = await collect(service.streamTurn(turn));

      expect(events[0]).toEqual({ type: 'text_delta', text: "Sorry, I can't help with that request." });
      expect(tx.assistantMessage.create).toHaveBeenCalledTimes(2);
    });

    it('emits an error event and saves nothing when the Claude API fails', async () => {
      const { service, client, tx } = build([]);
      client.beta.messages.stream.mockImplementation(() => {
        throw new Error('network');
      });
      const turn = await service.prepareTurn(user, 'conv-1', 'hi');
      const events = await collect(service.streamTurn(turn));

      expect(events).toEqual([
        expect.objectContaining({ type: 'error', code: ASSISTANT_ERROR_CODES.UPSTREAM_ERROR }),
      ]);
      expect(tx.assistantMessage.create).not.toHaveBeenCalled();
    });
  });

  it('builds short single-line conversation titles', () => {
    expect(toConversationTitle('  When   is\nthe exam? ')).toBe('When is the exam?');
    expect(toConversationTitle('x'.repeat(200))).toHaveLength(80);
  });
});
