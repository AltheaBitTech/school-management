import { Injectable, NotFoundException } from '@nestjs/common';
import { AssistantMessageRole } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { buildPaginationMeta, PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ASSISTANT_ERROR_CODES } from './constants/assistant.constants';

/** Conversations are private to the user who created them, inside their organization. */
@Injectable()
export class AssistantConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser, query: PaginationQueryDto) {
    const where = { organizationId: user.organizationId, userId: user.userId, archivedAt: null };
    const [items, total] = await Promise.all([
      this.prisma.assistantConversation.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: { id: true, title: true, activeRoleId: true, createdAt: true, updatedAt: true },
      }),
      this.prisma.assistantConversation.count({ where }),
    ]);

    return {
      data: items.map((item) => ({
        id: item.id,
        title: item.title,
        isCurrentRole: item.activeRoleId === user.activeRoleId,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async create(user: AuthenticatedUser) {
    const conversation = await this.prisma.assistantConversation.create({
      data: {
        organizationId: user.organizationId,
        userId: user.userId,
        activeRoleId: user.activeRoleId!,
        title: 'New conversation',
      },
    });
    return {
      id: conversation.id,
      title: conversation.title,
      isCurrentRole: true,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
    };
  }

  async listMessages(user: AuthenticatedUser, conversationId: string) {
    const conversation = await this.requireOwned(user, conversationId);
    const messages = await this.prisma.assistantMessage.findMany({
      where: { conversationId: conversation.id, organizationId: user.organizationId },
      orderBy: [{ createdAt: 'asc' }, { role: 'asc' }],
      select: { id: true, role: true, displayText: true, sources: true, createdAt: true },
    });

    return {
      data: messages.map((message) => ({
        id: message.id,
        role: message.role === AssistantMessageRole.USER ? 'user' : 'assistant',
        text: message.displayText,
        sources: message.sources ?? [],
        createdAt: message.createdAt.toISOString(),
      })),
      conversation: {
        id: conversation.id,
        title: conversation.title,
        isCurrentRole: conversation.activeRoleId === user.activeRoleId,
      },
    };
  }

  async archive(user: AuthenticatedUser, conversationId: string): Promise<void> {
    const conversation = await this.requireOwned(user, conversationId);
    await this.prisma.assistantConversation.update({
      where: { id: conversation.id },
      data: { archivedAt: new Date() },
    });
  }

  private async requireOwned(user: AuthenticatedUser, conversationId: string) {
    const conversation = await this.prisma.assistantConversation.findFirst({
      where: { id: conversationId, organizationId: user.organizationId, userId: user.userId, archivedAt: null },
    });
    if (!conversation) {
      throw new NotFoundException({
        code: ASSISTANT_ERROR_CODES.CONVERSATION_NOT_FOUND,
        message: 'Conversation not found',
      });
    }
    return conversation;
  }
}
