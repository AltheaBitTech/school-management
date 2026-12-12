import { Inject, Injectable, Logger } from '@nestjs/common';
import { KnowledgeIndexStatus, KnowledgeSourceType, NoticeStatus } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ASSISTANT_ERROR_CODES, ASSISTANT_LIMITS } from '../constants/assistant.constants';
import { EMBEDDING_PROVIDER, EmbeddingProvider } from '../embeddings/embedding-provider';
import { PRODUCT_HELP_PAGES } from '../help/product-help.content';
import { chunkText } from './chunker.util';

export interface KnowledgeSourceInput {
  organizationId: string | null;
  sourceType: KnowledgeSourceType;
  sourceId: string;
  title: string;
  content: string;
  requiredPermission: string | null;
  audienceRoleCodes: string[];
  sourceUpdatedAt: Date;
}

export type IndexOutcome = 'indexed' | 'unchanged' | 'empty';

export interface ReindexSummary {
  productHelp: { indexed: number; unchanged: number; removed: number };
  notices: { indexed: number; unchanged: number; removed: number; failed: number };
  documents: { indexed: number; failed: number };
}

export class KnowledgeExtractionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(',')}]`;
}

function hashSource(input: KnowledgeSourceInput, embeddingModelId: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        embeddingModelId,
        input.title,
        input.content,
        input.requiredPermission,
        [...input.audienceRoleCodes].sort(),
      ]),
    )
    .digest('hex');
}

/**
 * Turns notices, knowledge documents and product help into embedded chunks.
 * Embedding calls happen outside database transactions; each source is then replaced
 * atomically (delete + insert) so readers never see a half-indexed source.
 */
@Injectable()
export class KnowledgeIndexerService {
  private readonly logger = new Logger(KnowledgeIndexerService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    private readonly filesService: FilesService,
  ) {}

  async indexSource(input: KnowledgeSourceInput): Promise<IndexOutcome> {
    const contentHash = hashSource(input, this.embeddings.modelId);
    const existing = await this.prisma.knowledgeSource.findUnique({
      where: { sourceType_sourceId: { sourceType: input.sourceType, sourceId: input.sourceId } },
      select: { id: true, contentHash: true },
    });

    if (existing?.contentHash === contentHash) {
      await this.prisma.knowledgeSource.update({
        where: { id: existing.id },
        data: { sourceUpdatedAt: input.sourceUpdatedAt },
      });
      return 'unchanged';
    }

    const chunks = chunkText(`${input.title}\n\n${input.content}`);
    if (chunks.length === 0) {
      await this.removeSource(input.sourceType, input.sourceId);
      return 'empty';
    }

    const vectors = await this.embeddings.embed(chunks, 'document');

    await this.prisma.$transaction(
      async (tx) => {
        await tx.knowledgeSource.deleteMany({
          where: { sourceType: input.sourceType, sourceId: input.sourceId },
        });
        const source = await tx.knowledgeSource.create({
          data: {
            organizationId: input.organizationId,
            sourceType: input.sourceType,
            sourceId: input.sourceId,
            title: input.title,
            requiredPermission: input.requiredPermission,
            audienceRoleCodes: input.audienceRoleCodes,
            contentHash,
            sourceUpdatedAt: input.sourceUpdatedAt,
          },
          select: { id: true },
        });
        for (let index = 0; index < chunks.length; index++) {
          await tx.$executeRaw`
            INSERT INTO "KnowledgeChunk" ("id", "sourceId", "chunkIndex", "content", "embedding")
            VALUES (${randomUUID()}::uuid, ${source.id}::uuid, ${index}, ${chunks[index]}, ${toVectorLiteral(vectors[index])}::vector)
          `;
        }
      },
      { timeout: 30_000 },
    );

    return 'indexed';
  }

  async removeSource(sourceType: KnowledgeSourceType, sourceId: string): Promise<number> {
    const result = await this.prisma.knowledgeSource.deleteMany({ where: { sourceType, sourceId } });
    return result.count;
  }

  async indexNotice(noticeId: string): Promise<IndexOutcome> {
    const notice = await this.prisma.notice.findUnique({
      where: { id: noticeId },
      select: { id: true, organizationId: true, title: true, content: true, status: true, updatedAt: true },
    });

    if (!notice || notice.status !== NoticeStatus.PUBLISHED) {
      await this.removeSource(KnowledgeSourceType.NOTICE, noticeId);
      return 'empty';
    }

    // Audience (staff / department / student / parent) is re-checked at query time through
    // NoticesService, so the chunk only carries the base permission.
    return this.indexSource({
      organizationId: notice.organizationId,
      sourceType: KnowledgeSourceType.NOTICE,
      sourceId: notice.id,
      title: notice.title,
      content: notice.content,
      requiredPermission: 'notice.view',
      audienceRoleCodes: [],
      sourceUpdatedAt: notice.updatedAt,
    });
  }

  /** Indexes one knowledge document and records the outcome on the document row. */
  async indexKnowledgeDocument(organizationId: string, documentId: string): Promise<KnowledgeIndexStatus> {
    const document = await this.prisma.knowledgeDocument.findFirst({
      where: { id: documentId, organizationId },
    });
    if (!document) {
      return KnowledgeIndexStatus.FAILED;
    }
    if (document.archivedAt) {
      await this.removeSource(KnowledgeSourceType.KNOWLEDGE_DOCUMENT, document.id);
      return document.status;
    }

    try {
      const text = await this.extractDocumentText(organizationId, document.fileId);
      const outcome = await this.indexSource({
        organizationId,
        sourceType: KnowledgeSourceType.KNOWLEDGE_DOCUMENT,
        sourceId: document.id,
        title: document.title,
        content: text,
        requiredPermission: null,
        audienceRoleCodes: document.audienceRoleCodes,
        sourceUpdatedAt: document.updatedAt,
      });
      if (outcome === 'empty') {
        throw new KnowledgeExtractionError(
          ASSISTANT_ERROR_CODES.KNOWLEDGE_NO_TEXT,
          'No readable text was found in this PDF. Scanned documents are not supported yet.',
        );
      }

      await this.prisma.knowledgeDocument.update({
        where: { id: document.id },
        data: { status: KnowledgeIndexStatus.INDEXED, lastError: null, indexedAt: new Date() },
      });
      return KnowledgeIndexStatus.INDEXED;
    } catch (error) {
      const message =
        error instanceof KnowledgeExtractionError
          ? error.message
          : 'Indexing failed. Try again later.';
      this.logger.warn(`Knowledge document indexing failed: ${(error as Error).message}`);
      await this.prisma.knowledgeDocument.update({
        where: { id: document.id },
        data: { status: KnowledgeIndexStatus.FAILED, lastError: message },
      });
      return KnowledgeIndexStatus.FAILED;
    }
  }

  async syncProductHelp(): Promise<ReindexSummary['productHelp']> {
    const summary = { indexed: 0, unchanged: 0, removed: 0 };
    const slugs = new Set(PRODUCT_HELP_PAGES.map((page) => page.slug));

    for (const page of PRODUCT_HELP_PAGES) {
      const outcome = await this.indexSource({
        organizationId: null,
        sourceType: KnowledgeSourceType.PRODUCT_HELP,
        sourceId: page.slug,
        title: page.title,
        content: page.body,
        requiredPermission: page.requiredPermission,
        audienceRoleCodes: [],
        sourceUpdatedAt: new Date(),
      });
      summary[outcome === 'indexed' ? 'indexed' : 'unchanged'] += 1;
    }

    const stale = await this.prisma.knowledgeSource.findMany({
      where: { sourceType: KnowledgeSourceType.PRODUCT_HELP },
      select: { sourceId: true },
    });
    for (const source of stale) {
      if (!slugs.has(source.sourceId)) {
        summary.removed += await this.removeSource(KnowledgeSourceType.PRODUCT_HELP, source.sourceId);
      }
    }
    return summary;
  }

  /** Called by the reindex cron: product help, changed notices, then pending documents. */
  async runScheduledReindex(): Promise<ReindexSummary> {
    const productHelp = await this.syncProductHelp();
    const notices = { indexed: 0, unchanged: 0, removed: 0, failed: 0 };

    // Sources whose notice was unpublished, archived or deleted.
    const staleNoticeSources = await this.prisma.$queryRaw<Array<{ sourceId: string }>>`
      SELECT s."sourceId"
      FROM "KnowledgeSource" s
      LEFT JOIN "Notice" n ON n."id"::text = s."sourceId"
      WHERE s."sourceType" = 'NOTICE'::"KnowledgeSourceType"
        AND (n."id" IS NULL OR n."status" <> 'PUBLISHED'::"NoticeStatus")
    `;
    for (const row of staleNoticeSources) {
      notices.removed += await this.removeSource(KnowledgeSourceType.NOTICE, row.sourceId);
    }

    // Published notices never indexed, or edited since they were indexed.
    const dueNotices = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT n."id"::text AS "id"
      FROM "Notice" n
      LEFT JOIN "KnowledgeSource" s
        ON s."sourceType" = 'NOTICE'::"KnowledgeSourceType" AND s."sourceId" = n."id"::text
      WHERE n."status" = 'PUBLISHED'::"NoticeStatus"
        AND (s."id" IS NULL OR n."updatedAt" > s."sourceUpdatedAt")
      ORDER BY n."updatedAt" ASC
      LIMIT ${ASSISTANT_LIMITS.noticeBatchPerRun}
    `;
    for (const row of dueNotices) {
      try {
        const outcome = await this.indexNotice(row.id);
        if (outcome === 'indexed') notices.indexed += 1;
        else notices.unchanged += 1;
      } catch (error) {
        notices.failed += 1;
        this.logger.warn(`Notice indexing failed: ${(error as Error).message}`);
      }
    }

    const documents = { indexed: 0, failed: 0 };
    const pendingDocuments = await this.prisma.knowledgeDocument.findMany({
      where: { status: KnowledgeIndexStatus.PENDING, archivedAt: null },
      select: { id: true, organizationId: true },
      orderBy: { createdAt: 'asc' },
      take: ASSISTANT_LIMITS.documentBatchPerRun,
    });
    for (const document of pendingDocuments) {
      const status = await this.indexKnowledgeDocument(document.organizationId, document.id);
      documents[status === KnowledgeIndexStatus.INDEXED ? 'indexed' : 'failed'] += 1;
    }

    return { productHelp, notices, documents };
  }

  private async extractDocumentText(organizationId: string, fileId: string): Promise<string> {
    const { file, buffer } = await this.filesService.download(organizationId, fileId);
    if (file.mimeType !== 'application/pdf') {
      throw new KnowledgeExtractionError(
        ASSISTANT_ERROR_CODES.KNOWLEDGE_FILE_TYPE_UNSUPPORTED,
        'Only PDF files can be indexed.',
      );
    }

    // Loaded lazily: pdf-parse pulls in pdfjs and a native canvas binary at import time.
    // A top-level import would crash the whole API at boot on hosts where that fails
    // (e.g. a serverless bundle), taking login and every other route down with it.
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      return result.text;
    } finally {
      await parser.destroy();
    }
  }
}

