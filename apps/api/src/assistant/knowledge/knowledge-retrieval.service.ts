import { Inject, Injectable } from '@nestjs/common';
import { KnowledgeSourceType } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.types';
import { NoticesService } from '../../notices/notices.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ASSISTANT_LIMITS } from '../constants/assistant.constants';
import { EMBEDDING_PROVIDER, EmbeddingProvider } from '../embeddings/embedding-provider';
import { toVectorLiteral } from './knowledge-indexer.service';

export interface RetrievedChunk {
  chunkId: string;
  content: string;
  score: number;
  sourceType: KnowledgeSourceType;
  sourceId: string;
  title: string;
}

export interface AssistantSourceRef {
  type: 'notice' | 'document' | 'help';
  title: string;
  /** Web route the UI can link to, when the source has a page. */
  href: string | null;
}

export interface RetrievalContext {
  user: AuthenticatedUser;
  permissions: string[];
  /** The code of the user's active role, e.g. TEACHER. */
  activeRoleCode: string;
}

interface CandidateRow {
  chunkId: string;
  content: string;
  score: number;
  sourceType: KnowledgeSourceType;
  sourceId: string;
  title: string;
}

export function toSourceRef(chunk: Pick<RetrievedChunk, 'sourceType' | 'sourceId' | 'title'>): AssistantSourceRef {
  switch (chunk.sourceType) {
    case KnowledgeSourceType.NOTICE:
      return { type: 'notice', title: chunk.title, href: `/notices/${chunk.sourceId}` };
    case KnowledgeSourceType.KNOWLEDGE_DOCUMENT:
      return { type: 'document', title: chunk.title, href: null };
    default:
      return { type: 'help', title: chunk.title, href: null };
  }
}

/**
 * Vector search with access control in two layers:
 * 1. SQL: tenant (own organization or global help), required permission, audience role.
 * 2. Re-check of notice audiences and knowledge-document state through the owning domain,
 *    so the assistant never sees text the user could not open in the app.
 */
@Injectable()
export class KnowledgeRetrievalService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    private readonly noticesService: NoticesService,
  ) {}

  async search(
    context: RetrievalContext,
    query: string,
    topK: number = ASSISTANT_LIMITS.retrievalTopK,
  ): Promise<RetrievedChunk[]> {
    const [queryVector] = await this.embeddings.embed([query], 'query');
    const candidates = await this.findCandidates(context, queryVector, topK * ASSISTANT_LIMITS.retrievalCandidateMultiplier);
    const visible = await this.filterVisible(context, candidates);
    return visible.slice(0, topK);
  }

  /** Exposed for tests: the SQL layer only. */
  async findCandidates(
    context: RetrievalContext,
    queryVector: number[],
    limit: number,
  ): Promise<CandidateRow[]> {
    const vector = toVectorLiteral(queryVector);
    return this.prisma.$queryRaw<CandidateRow[]>`
      SELECT
        c."id"::text AS "chunkId",
        c."content",
        (1 - (c."embedding" <=> ${vector}::vector))::float8 AS "score",
        s."sourceType",
        s."sourceId",
        s."title"
      FROM "KnowledgeChunk" c
      JOIN "KnowledgeSource" s ON s."id" = c."sourceId"
      WHERE (s."organizationId" = ${context.user.organizationId}::uuid OR s."organizationId" IS NULL)
        AND (s."requiredPermission" IS NULL OR s."requiredPermission" = ANY(${context.permissions}::text[]))
        AND (cardinality(s."audienceRoleCodes") = 0 OR ${context.activeRoleCode} = ANY(s."audienceRoleCodes"))
      ORDER BY c."embedding" <=> ${vector}::vector
      LIMIT ${limit}
    `;
  }

  private async filterVisible(context: RetrievalContext, candidates: CandidateRow[]): Promise<CandidateRow[]> {
    const noticeIds = unique(
      candidates.filter((row) => row.sourceType === KnowledgeSourceType.NOTICE).map((row) => row.sourceId),
    );
    const documentIds = unique(
      candidates
        .filter((row) => row.sourceType === KnowledgeSourceType.KNOWLEDGE_DOCUMENT)
        .map((row) => row.sourceId),
    );

    const [visibleNotices, liveDocuments] = await Promise.all([
      this.noticesService.filterVisiblePublishedNoticeIds(
        context.user.organizationId,
        context.user,
        noticeIds,
        context.permissions.includes('notice.publish'),
      ),
      documentIds.length === 0
        ? Promise.resolve(new Set<string>())
        : this.prisma.knowledgeDocument
            .findMany({
              where: { id: { in: documentIds }, organizationId: context.user.organizationId, archivedAt: null },
              select: { id: true },
            })
            .then((rows) => new Set(rows.map((row) => row.id))),
    ]);

    return candidates.filter((row) => {
      if (row.sourceType === KnowledgeSourceType.NOTICE) return visibleNotices.has(row.sourceId);
      if (row.sourceType === KnowledgeSourceType.KNOWLEDGE_DOCUMENT) return liveDocuments.has(row.sourceId);
      return true;
    });
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
