import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { AssistantFeatureGuard } from '../common/features/assistant-feature.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { AssistantConversationsService } from './assistant-conversations.service';
import { AssistantChatService } from './chat/assistant-chat.service';
import { formatSseEvent } from './chat/assistant-stream-events';
import { ASSISTANT_PERMISSIONS } from './constants/assistant.constants';
import { SendAssistantMessageDto } from './dto/assistant.dto';

@ApiTags('assistant')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, AssistantFeatureGuard)
@Controller('assistant/conversations')
export class AssistantController {
  constructor(
    private readonly conversations: AssistantConversationsService,
    private readonly chat: AssistantChatService,
  ) {}

  @Get()
  @RequirePermissions(ASSISTANT_PERMISSIONS.USE)
  @ApiOperation({ summary: "List the current user's assistant conversations" })
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.conversations.list(user, query);
  }

  @Post()
  @RequirePermissions(ASSISTANT_PERMISSIONS.USE)
  @ApiOperation({ summary: 'Start a conversation bound to the active role' })
  async create(@CurrentUser() user: AuthenticatedUser) {
    return { data: await this.conversations.create(user) };
  }

  @Get(':id/messages')
  @RequirePermissions(ASSISTANT_PERMISSIONS.USE)
  @ApiOperation({ summary: 'List the messages of one of your conversations' })
  listMessages(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.listMessages(user, id);
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(ASSISTANT_PERMISSIONS.USE)
  @ApiOperation({ summary: 'Archive one of your conversations' })
  async archive(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.conversations.archive(user, id);
  }

  @Post(':id/messages')
  @RequirePermissions(ASSISTANT_PERMISSIONS.USE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiProduces('text/event-stream')
  @ApiOperation({
    summary: 'Send a message and stream the reply (SSE events: text_delta, tool_status, sources, done, error)',
  })
  async sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendAssistantMessageDto,
    @Res() response: Response,
  ): Promise<void> {
    // Validation errors are thrown here, before any byte is streamed, so the global
    // exception filter still answers with a normal JSON error.
    const turn = await this.chat.prepareTurn(user, id, dto.message);

    const abort = new AbortController();
    response.on('close', () => {
      if (!response.writableFinished) abort.abort();
    });

    response.status(HttpStatus.OK);
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders();

    for await (const event of this.chat.streamTurn(turn, abort.signal)) {
      if (abort.signal.aborted) break;
      response.write(formatSseEvent(event));
    }
    response.end();
  }
}
