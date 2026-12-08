import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { KnowledgeDocument, KnowledgeIndexStatus, KnowledgeSourceType } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.types';
import { buildPaginationMeta, PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { ASSISTANT_ERROR_CODES } from '../constants/assistant.constants';
import { CreateKnowledgeDocumentDto } from '../dto/assistant.dto';
import { KnowledgeIndexerService } from './knowledge-indexer.service';

type KnowledgeDocumentWithFile = KnowledgeDocument & {
  file: { originalName: string; size: number };
};

@Injectable()
export class KnowledgeDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly indexer: KnowledgeIndexerService,
  ) {}

  async list(organizationId: string, query: PaginationQueryDto) {
    const where = { organizationId, archivedAt: null };
    const [items, total] = await Promise.all([
      this.prisma.knowledgeDocument.findMany({
        where,
        include: { file: { select: { originalName: true, size: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.knowledgeDocument.count({ where }),
    ]);

    return {
      data: items.map((item) => this.toDto(item)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  /** Registers an uploaded PDF and indexes it straight away (admins see the result at once). */
  async create(user: AuthenticatedUser, dto: CreateKnowledgeDocumentDto) {
    const organizationId = user.organizationId;
    const file = await this.prisma.file.findFirst({
      where: { id: dto.fileId, organizationId },
      select: { id: true, mimeType: true },
    });
    if (!file) {
      throw new NotFoundException({
        code: ASSISTANT_ERROR_CODES.KNOWLEDGE_FILE_NOT_FOUND,
        message: 'File not found',
      });
    }
    if (file.mimeType !== 'application/pdf') {
      throw new BadRequestException({
        code: ASSISTANT_ERROR_CODES.KNOWLEDGE_FILE_TYPE_UNSUPPORTED,
        message: 'Only PDF files can be added to the assistant',
      });
    }

    const audienceRoleCodes = await this.validateRoleCodes(organizationId, dto.audienceRoleCodes ?? []);

    const document = await this.prisma.knowledgeDocument.create({
      data: {
        organizationId,
        title: dto.title,
        fileId: file.id,
        audienceRoleCodes,
        uploadedById: user.userId,
      },
    });

    await this.indexer.indexKnowledgeDocument(organizationId, document.id);
    return this.findDto(organizationId, document.id);
  }

  async reindex(organizationId: string, documentId: string) {
    await this.requireDocument(organizationId, documentId);
    await this.prisma.knowledgeDocument.update({
      where: { id: documentId },
      data: { status: KnowledgeIndexStatus.PENDING, lastError: null },
    });
    await this.indexer.indexKnowledgeDocument(organizationId, documentId);
    return this.findDto(organizationId, documentId);
  }

  /** Archives the document and removes its chunks so the assistant stops using it at once. */
  async archive(organizationId: string, documentId: string): Promise<void> {
    await this.requireDocument(organizationId, documentId);
    await this.prisma.$transaction(async (tx) => {
      await tx.knowledgeDocument.update({
        where: { id: documentId },
        data: { archivedAt: new Date() },
      });
      await tx.knowledgeSource.deleteMany({
        where: { sourceType: KnowledgeSourceType.KNOWLEDGE_DOCUMENT, sourceId: documentId },
      });
    });
  }

  private async validateRoleCodes(organizationId: string, codes: string[]): Promise<string[]> {
    const unique = [...new Set(codes)];
    if (unique.length === 0) return [];
    const roles = await this.prisma.role.findMany({
      where: { organizationId, code: { in: unique } },
      select: { code: true },
    });
    const known = new Set(roles.map((role) => role.code));
    const unknown = unique.filter((code) => !known.has(code));
    if (unknown.length > 0) {
      throw new BadRequestException({
        code: ASSISTANT_ERROR_CODES.KNOWLEDGE_INVALID_ROLE_CODES,
        message: 'One or more selected roles do not exist',
      });
    }
    return unique;
  }

  private async requireDocument(organizationId: string, documentId: string) {
    const document = await this.prisma.knowledgeDocument.findFirst({
      where: { id: documentId, organizationId, archivedAt: null },
      select: { id: true },
    });
    if (!document) {
      throw new NotFoundException({
        code: ASSISTANT_ERROR_CODES.KNOWLEDGE_DOCUMENT_NOT_FOUND,
        message: 'Document not found',
      });
    }
    return document;
  }

  private async findDto(organizationId: string, documentId: string) {
    const document = await this.prisma.knowledgeDocument.findFirstOrThrow({
      where: { id: documentId, organizationId },
      include: { file: { select: { originalName: true, size: true } } },
    });
    return this.toDto(document);
  }

  private toDto(document: KnowledgeDocumentWithFile) {
    return {
      id: document.id,
      title: document.title,
      fileName: document.file.originalName,
      fileSize: document.file.size,
      audienceRoleCodes: document.audienceRoleCodes,
      status: document.status,
      lastError: document.lastError,
      indexedAt: document.indexedAt?.toISOString() ?? null,
      createdAt: document.createdAt.toISOString(),
    };
  }
}
