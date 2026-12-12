import Anthropic from '@anthropic-ai/sdk';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AssistantConversation, AssistantMessageRole, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.types';
import { resolveTerminology } from '../../common/terminology/terminology';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';
import { PermissionsService } from '../../permissions/permissions.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ASSISTANT_ERROR_CODES, ASSISTANT_LIMITS } from '../constants/assistant.constants';
import { AssistantSourceRef } from '../knowledge/knowledge-retrieval.service';
import {
  ASSISTANT_LLM_PROVIDER,
  AssistantLlmProvider,
  LlmRoundResult,
  LlmToolUse,
  LlmUnavailableError,
} from '../llm/llm-provider';
import { AssistantToolContext, ToolInputError, ToolPermissionError } from '../tools/assistant-tool.types';
import { AssistantToolsService } from '../tools/assistant-tools.service';
import { AssistantStreamEvent } from './assistant-stream-events';
import { ASSISTANT_SYSTEM_PROMPT, buildUserContext } from './system-prompt';

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ContentBlockParam = Anthropic.Beta.BetaContentBlockParam;
type ToolResultParam = Anthropic.Beta.BetaToolResultBlockParam;

const REFUSAL_TEXT = "Sorry, I can't help with that request.";

export interface PreparedTurn {
  conversation: AssistantConversation;
  userText: string;
  isFirstTurn: boolean;
  history: MessageParam[];
  toolContext: AssistantToolContext;
  userContext: string;
}

/**
 * Runs one chat turn: a manual tool loop over the configured model provider (Claude in
 * production, optionally local Ollama for development), with tools filtered by the
 * user's active-role permissions. The loop is ours so every call is permission-checked,
 * logged and capped.
 */
@Injectable()
export class AssistantChatService {
  private readonly logger = new Logger(AssistantChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionsService: PermissionsService,
    private readonly tools: AssistantToolsService,
    private readonly configService: ConfigService,
    @Inject(ASSISTANT_LLM_PROVIDER) private readonly llm: AssistantLlmProvider,
  ) {}

  /**
   * Validates everything that can fail with a normal HTTP error, before the SSE stream
   * starts: conversation ownership, role binding, conversation length, permissions.
   */
  async prepareTurn(user: AuthenticatedUser, conversationId: string, text: string): Promise<PreparedTurn> {
    if (!user.activeRoleId) {
      throw new ForbiddenException({
        code: ASSISTANT_ERROR_CODES.NO_ACTIVE_ROLE,
        message: 'Select a role before using the assistant',
      });
    }

    const conversation = await this.prisma.assistantConversation.findFirst({
      where: { id: conversationId, organizationId: user.organizationId, userId: user.userId, archivedAt: null },
    });
    if (!conversation) {
      throw new NotFoundException({
        code: ASSISTANT_ERROR_CODES.CONVERSATION_NOT_FOUND,
        message: 'Conversation not found',
      });
    }

    if (conversation.activeRoleId !== user.activeRoleId) {
      throw new ConflictException({
        code: ASSISTANT_ERROR_CODES.ROLE_CHANGED,
        message: 'You switched role. Start a new conversation to continue.',
      });
    }

    const [permissions, role, organization, rows] = await Promise.all([
      this.permissionsService.getEffectivePermissions(user.userId, user.organizationId, user.activeRoleId),
      this.prisma.role.findFirst({
        where: { id: user.activeRoleId },
        select: { code: true, name: true },
      }),
      this.prisma.organization.findUnique({
        where: { id: user.organizationId },
        select: { name: true, institutionType: true, settings: { select: { terminology: true } } },
      }),
      this.prisma.assistantMessage.findMany({
        where: { conversationId: conversation.id, organizationId: user.organizationId },
        orderBy: [{ createdAt: 'asc' }, { role: 'asc' }],
        select: { role: true, content: true },
      }),
    ]);

    if (!permissions || !role || !organization) {
      throw new ForbiddenException({
        code: ASSISTANT_ERROR_CODES.NO_ACTIVE_ROLE,
        message: 'Your role could not be verified',
      });
    }

    const userTurns = rows.filter((row) => row.role === AssistantMessageRole.USER).length;
    if (userTurns >= ASSISTANT_LIMITS.maxUserTurnsPerConversation) {
      throw new ConflictException({
        code: ASSISTANT_ERROR_CODES.CONVERSATION_FULL,
        message: 'This conversation is full. Start a new conversation.',
      });
    }

    const history = rows.flatMap((row): MessageParam[] =>
      row.role === AssistantMessageRole.USER
        ? [{ role: 'user', content: row.content as unknown as ContentBlockParam[] }]
        : (row.content as unknown as MessageParam[]),
    );

    return {
      conversation,
      userText: text,
      isFirstTurn: userTurns === 0,
      history,
      toolContext: { user, permissions, activeRoleCode: role.code },
      userContext: buildUserContext({
        organizationName: organization.name,
        roleName: role.name,
        terminology: { ...resolveTerminology(organization.institutionType, organization.settings?.terminology) },
        today: new Date().toISOString().slice(0, 10),
      }),
    };
  }

  async *streamTurn(turn: PreparedTurn, signal?: AbortSignal): AsyncGenerator<AssistantStreamEvent> {
    const config = this.getConfig();
    const tools = this.tools.getToolsFor(turn.toolContext.permissions).map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    }));

    const userMessage: MessageParam = { role: 'user', content: [{ type: 'text', text: turn.userText }] };
    const turnMessages: MessageParam[] = [];
    const sources: AssistantSourceRef[] = [];
    const usage = { input: 0, output: 0, cacheRead: 0 };
    let displayText = '';

    try {
      for (let round = 0; ; round++) {
        const forceAnswer = round >= config.maxToolIterations;
        let result: LlmRoundResult | undefined;
        for await (const event of this.llm.streamRound(
          {
            system: ASSISTANT_SYSTEM_PROMPT,
            userContext: turn.userContext,
            tools,
            forceAnswer,
            messages: [...turn.history, userMessage, ...turnMessages],
          },
          signal,
        )) {
          if (event.type === 'tool_use_start') {
            const label = this.tools.findTool(event.name)?.statusLabel;
            if (label) yield { type: 'tool_status', label };
          } else if (event.type === 'text_delta') {
            yield { type: 'text_delta', text: event.text };
          } else {
            result = event.result;
          }
        }
        if (!result) {
          throw new LlmUnavailableError('The model stream ended without a final message');
        }

        usage.input += result.usage.input;
        usage.output += result.usage.output;
        usage.cacheRead += result.usage.cacheRead;
        turnMessages.push({ role: 'assistant', content: result.content });
        displayText += result.text;
        const toolUses = result.toolUses;

        if (result.stopReason === 'refusal') {
          if (!displayText.trim()) {
            displayText = REFUSAL_TEXT;
            yield { type: 'text_delta', text: REFUSAL_TEXT };
          }
          this.closeDanglingToolUses(turnMessages, toolUses, 'Request declined.');
          break;
        }

        if (result.stopReason === 'tool_use' && toolUses.length > 0 && !forceAnswer) {
          const results = await Promise.all(
            toolUses.map((block) => this.runTool(block, turn.toolContext, sources)),
          );
          turnMessages.push({ role: 'user', content: results });
          continue;
        }

        // max_tokens mid tool call, or a tool call on the forced final round: keep the
        // history valid (every tool_use needs a tool_result) without running anything.
        this.closeDanglingToolUses(turnMessages, toolUses, 'Not run: the answer was cut short.');
        break;
      }
    } catch (error) {
      if (signal?.aborted) {
        return;
      }
      yield this.toErrorEvent(error);
      return;
    }

    if (sources.length > 0) {
      yield { type: 'sources', sources: dedupeSources(sources) };
    }

    let saved: { messageId: string; title: string };
    try {
      saved = await this.persistTurn(turn, userMessage, turnMessages, displayText, dedupeSources(sources), usage);
    } catch (error) {
      // Headers are already sent, so report through the stream rather than throwing.
      yield this.toErrorEvent(error);
      return;
    }
    yield { type: 'done', messageId: saved.messageId, text: displayText, conversationTitle: saved.title };
  }

  private async runTool(
    block: LlmToolUse,
    context: AssistantToolContext,
    sources: AssistantSourceRef[],
  ): Promise<ToolResultParam> {
    try {
      const result = await this.tools.execute(block.name, block.input, context);
      if (result.sources) sources.push(...result.sources);
      return { type: 'tool_result', tool_use_id: block.id, content: result.content };
    } catch (error) {
      return {
        type: 'tool_result',
        tool_use_id: block.id,
        content: this.describeToolError(block.name, error),
        is_error: true,
      };
    }
  }

  private describeToolError(toolName: string, error: unknown): string {
    if (error instanceof ToolInputError) {
      return `Invalid input: ${error.message}`;
    }
    if (error instanceof ToolPermissionError) {
      return 'This lookup is not available for the user\'s current role.';
    }
    if (error instanceof HttpException && error.getStatus() < 500) {
      const response = error.getResponse();
      const message =
        typeof response === 'object' && response && 'message' in response
          ? String((response as { message: unknown }).message)
          : error.message;
      return `No result: ${message}`;
    }
    this.logger.warn(`Assistant tool ${toolName} failed: ${(error as Error)?.message}`);
    return 'The lookup failed because of a temporary problem.';
  }

  private closeDanglingToolUses(
    turnMessages: MessageParam[],
    toolUses: LlmToolUse[],
    reason: string,
  ): void {
    if (toolUses.length === 0) return;
    turnMessages.push({
      role: 'user',
      content: toolUses.map((block) => ({
        type: 'tool_result' as const,
        tool_use_id: block.id,
        content: reason,
        is_error: true,
      })),
    });
  }

  private async persistTurn(
    turn: PreparedTurn,
    userMessage: MessageParam,
    turnMessages: MessageParam[],
    displayText: string,
    sources: AssistantSourceRef[],
    usage: { input: number; output: number; cacheRead: number },
  ): Promise<{ messageId: string; title: string }> {
    const { conversation, toolContext } = turn;
    const title = turn.isFirstTurn ? toConversationTitle(turn.userText) : conversation.title;

    return this.prisma.$transaction(async (tx) => {
      await tx.assistantMessage.create({
        data: {
          organizationId: toolContext.user.organizationId,
          conversationId: conversation.id,
          role: AssistantMessageRole.USER,
          content: userMessage.content as unknown as Prisma.InputJsonValue,
          displayText: turn.userText,
        },
      });
      const assistantMessage = await tx.assistantMessage.create({
        data: {
          organizationId: toolContext.user.organizationId,
          conversationId: conversation.id,
          role: AssistantMessageRole.ASSISTANT,
          content: turnMessages as unknown as Prisma.InputJsonValue,
          displayText,
          sources: sources.length > 0 ? (sources as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
          inputTokens: usage.input,
          outputTokens: usage.output,
          cacheReadTokens: usage.cacheRead,
        },
        select: { id: true },
      });
      await tx.assistantConversation.update({
        where: { id: conversation.id },
        data: { title },
      });
      return { messageId: assistantMessage.id, title };
    });
  }

  private toErrorEvent(error: unknown): AssistantStreamEvent {
    if (error instanceof Anthropic.RateLimitError) {
      return {
        type: 'error',
        code: ASSISTANT_ERROR_CODES.RATE_LIMITED,
        message: 'The assistant is busy right now. Please try again in a minute.',
      };
    }
    if (error instanceof Anthropic.APIError) {
      this.logger.warn(`Claude API error ${error.status}: ${error.message}`);
    } else if (error instanceof LlmUnavailableError) {
      this.logger.warn(`Assistant model unavailable: ${error.message}`);
    } else {
      this.logger.error(`Assistant turn failed: ${(error as Error)?.message}`, (error as Error)?.stack);
    }
    return {
      type: 'error',
      code: ASSISTANT_ERROR_CODES.UPSTREAM_ERROR,
      message: 'The assistant could not answer right now. Please try again.',
    };
  }

  private getConfig(): AssistantConfig {
    const config = this.configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY);
    if (!config) {
      throw new Error('Assistant configuration is missing');
    }
    return config;
  }
}

export function toConversationTitle(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  return singleLine.length > ASSISTANT_LIMITS.conversationTitleLength
    ? `${singleLine.slice(0, ASSISTANT_LIMITS.conversationTitleLength - 1).trimEnd()}…`
    : singleLine || 'New conversation';
}

function dedupeSources(sources: AssistantSourceRef[]): AssistantSourceRef[] {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const key = `${source.type}:${source.title}:${source.href}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
