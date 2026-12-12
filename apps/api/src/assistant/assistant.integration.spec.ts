import { NotFoundException } from '@nestjs/common';
import {
  KnowledgeSourceType,
  NoticeAudienceType,
  NoticeStatus,
  PrismaClient,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { NoticesService } from '../notices/notices.service';
import { SYSTEM_PERMISSIONS } from '../permissions/constants/system-permissions';
import { ORGANIZATION_ROLE_CODES, ORGANIZATION_ROLE_DEFINITIONS } from '../permissions/constants/system-roles';
import { PrismaService } from '../prisma/prisma.service';
import { ensureOrganizationRole } from '../roles/organization-role-seed.util';
import { AssistantConversationsService } from './assistant-conversations.service';
import { EMBEDDING_DIMENSIONS } from './constants/assistant.constants';
import { EmbeddingProvider } from './embeddings/embedding-provider';
import { KnowledgeIndexerService } from './knowledge/knowledge-indexer.service';
import { KnowledgeRetrievalService, RetrievalContext } from './knowledge/knowledge-retrieval.service';

const describeIfDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

/** Deterministic bag-of-words vectors: texts sharing words are close. No network. */
class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly modelId = 'fake:bag-of-words';
  async embed(inputs: string[]): Promise<number[][]> {
    return inputs.map((text) => {
      const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
        const bucket = createHash('md5').update(word).digest().readUInt32BE(0) % EMBEDDING_DIMENSIONS;
        vector[bucket] += 1;
      }
      vector[0] += 0.001; // never all zeros
      return vector;
    });
  }
}

describeIfDatabase('Assistant integration (tenant isolation and access control)', () => {
  const stamp = Date.now();
  const helpSlug = `test/help-${stamp}`;
  let prisma: PrismaClient;
  let indexer: KnowledgeIndexerService;
  let retrieval: KnowledgeRetrievalService;
  let conversations: AssistantConversationsService;
  let orgAId: string;
  let orgBId: string;
  let teacherA: AuthenticatedUser;
  let otherTeacherA: AuthenticatedUser;
  let principalA: AuthenticatedUser;
  let userB: AuthenticatedUser;
  let principalRoleCode: string;

  async function createUser(organizationId: string, label: string) {
    return prisma.user.create({ data: { organizationId, email: `assistant-${label}-${stamp}@example.com` } });
  }

  async function publishNotice(organizationId: string, createdByUserId: string, title: string, audienceType: NoticeAudienceType) {
    const notice = await prisma.notice.create({
      data: {
        organizationId,
        createdByUserId,
        title,
        content: `${title}. The annual sports day is on Friday at the main ground.`,
        status: NoticeStatus.PUBLISHED,
        publishedAt: new Date(),
        audiences: { create: [{ organizationId, audienceType }] },
      },
    });
    await indexer.indexNotice(notice.id);
    return notice;
  }

  const context = (user: AuthenticatedUser, permissions: string[], roleCode: string): RetrievalContext => ({
    user,
    permissions,
    activeRoleCode: roleCode,
  });

  beforeAll(async () => {
    prisma = new PrismaClient();
    await prisma.$connect();
    const prismaService = prisma as unknown as PrismaService;
    const embeddings = new FakeEmbeddingProvider();
    indexer = new KnowledgeIndexerService(prismaService, embeddings, null as never);
    const noticesService = new NoticesService(prismaService, null as never);
    retrieval = new KnowledgeRetrievalService(prismaService, embeddings, noticesService);
    conversations = new AssistantConversationsService(prismaService);

    for (const permission of SYSTEM_PERMISSIONS) {
      await prisma.permission.upsert({
        where: { code: permission.code },
        update: { description: permission.description },
        create: permission,
      });
    }

    const orgA = await prisma.organization.create({ data: { name: 'Assistant School A', code: `assistant-a-${stamp}` } });
    const orgB = await prisma.organization.create({ data: { name: 'Assistant School B', code: `assistant-b-${stamp}` } });
    orgAId = orgA.id;
    orgBId = orgB.id;

    for (const definition of ORGANIZATION_ROLE_DEFINITIONS) {
      await ensureOrganizationRole(prisma, orgAId, definition);
      await ensureOrganizationRole(prisma, orgBId, definition);
    }
    const roleId = async (organizationId: string, code: string) =>
      (await prisma.role.findFirstOrThrow({ where: { organizationId, code } })).id;

    const teacherUser = await createUser(orgAId, 'teacher');
    const otherTeacherUser = await createUser(orgAId, 'teacher2');
    const principalUser = await createUser(orgAId, 'principal');
    const userBRecord = await createUser(orgBId, 'b');

    // Staff profiles make the teacher and principal part of the STAFF notice audience.
    await prisma.staff.create({
      data: { organizationId: orgAId, employeeCode: `as-p-${stamp}`, firstName: 'P', lastName: 'A', userId: principalUser.id },
    });

    const base = { sessionId: 's', email: 'x@example.com' };
    teacherA = {
      ...base,
      userId: teacherUser.id,
      organizationId: orgAId,
      activeRoleId: await roleId(orgAId, ORGANIZATION_ROLE_CODES.TEACHER),
      activeRoleCode: ORGANIZATION_ROLE_CODES.TEACHER,
    };
    otherTeacherA = { ...teacherA, userId: otherTeacherUser.id };
    principalA = {
      ...base,
      userId: principalUser.id,
      organizationId: orgAId,
      activeRoleId: await roleId(orgAId, ORGANIZATION_ROLE_CODES.PRINCIPAL),
      activeRoleCode: ORGANIZATION_ROLE_CODES.PRINCIPAL,
    };
    principalRoleCode = ORGANIZATION_ROLE_CODES.PRINCIPAL;
    userB = {
      ...base,
      userId: userBRecord.id,
      organizationId: orgBId,
      activeRoleId: await roleId(orgBId, ORGANIZATION_ROLE_CODES.TEACHER),
      activeRoleCode: ORGANIZATION_ROLE_CODES.TEACHER,
    };

    await publishNotice(orgAId, principalUser.id, 'School A sports day', NoticeAudienceType.ENTIRE_ORGANIZATION);
    await publishNotice(orgAId, principalUser.id, 'School A staff sports duty', NoticeAudienceType.STAFF);
    await publishNotice(orgBId, userBRecord.id, 'School B sports day', NoticeAudienceType.ENTIRE_ORGANIZATION);

    // A knowledge document limited to principals (indexed directly; PDF extraction is unit-level).
    const file = await prisma.file.create({
      data: {
        organizationId: orgAId,
        originalName: 'leadership.pdf',
        storageKey: `assistant-test/${stamp}.pdf`,
        mimeType: 'application/pdf',
        size: 1,
        createdById: principalUser.id,
      },
    });
    const document = await prisma.knowledgeDocument.create({
      data: {
        organizationId: orgAId,
        title: 'Leadership sports budget',
        fileId: file.id,
        audienceRoleCodes: [principalRoleCode],
        uploadedById: principalUser.id,
      },
    });
    await indexer.indexSource({
      organizationId: orgAId,
      sourceType: KnowledgeSourceType.KNOWLEDGE_DOCUMENT,
      sourceId: document.id,
      title: document.title,
      content: 'The sports day budget is confidential to leadership.',
      requiredPermission: null,
      audienceRoleCodes: document.audienceRoleCodes,
      sourceUpdatedAt: new Date(),
    });

    await indexer.indexSource({
      organizationId: null,
      sourceType: KnowledgeSourceType.PRODUCT_HELP,
      sourceId: helpSlug,
      title: 'Approving sports leave',
      content: 'Approvers review sports day leave requests on the approvals screen.',
      requiredPermission: 'leave.view',
      audienceRoleCodes: [],
      sourceUpdatedAt: new Date(),
    });
  });

  afterAll(async () => {
    // Global product-help rows are shared by every tenant: never leave test rows behind.
    await prisma.knowledgeSource.deleteMany({ where: { sourceType: KnowledgeSourceType.PRODUCT_HELP, sourceId: helpSlug } });
    await prisma.$disconnect();
  });

  it('never returns another tenant\'s chunks', async () => {
    const results = await retrieval.search(context(teacherA, ['assistant.use', 'notice.view'], 'TEACHER'), 'sports day', 20);
    const titles = results.map((row) => row.title);
    expect(titles).toContain('School A sports day');
    expect(titles).not.toContain('School B sports day');

    const resultsB = await retrieval.search(context(userB, ['assistant.use', 'notice.view'], 'TEACHER'), 'sports day', 20);
    expect(resultsB.map((row) => row.title)).not.toEqual(expect.arrayContaining(['School A sports day']));
  });

  it('drops notices outside the user\'s audience after the vector search', async () => {
    const teacherTitles = (
      await retrieval.search(context(teacherA, ['assistant.use', 'notice.view'], 'TEACHER'), 'staff sports duty', 20)
    ).map((row) => row.title);
    expect(teacherTitles).not.toContain('School A staff sports duty'); // teacher user has no staff profile

    const principalTitles = (
      await retrieval.search(context(principalA, ['assistant.use', 'notice.view'], 'PRINCIPAL'), 'staff sports duty', 20)
    ).map((row) => row.title);
    expect(principalTitles).toContain('School A staff sports duty');
  });

  it('hides notices entirely without notice.view', async () => {
    const titles = (await retrieval.search(context(teacherA, ['assistant.use'], 'TEACHER'), 'sports day', 20)).map(
      (row) => row.title,
    );
    expect(titles).not.toContain('School A sports day');
  });

  it('limits knowledge documents to their audience roles', async () => {
    const asTeacher = await retrieval.search(context(teacherA, ['assistant.use'], 'TEACHER'), 'sports budget', 20);
    expect(asTeacher.map((row) => row.title)).not.toContain('Leadership sports budget');

    const asPrincipal = await retrieval.search(context(principalA, ['assistant.use'], 'PRINCIPAL'), 'sports budget', 20);
    expect(asPrincipal.map((row) => row.title)).toContain('Leadership sports budget');
  });

  it('stops returning an archived knowledge document even if chunks remain', async () => {
    const document = await prisma.knowledgeDocument.findFirstOrThrow({ where: { organizationId: orgAId } });
    await prisma.knowledgeDocument.update({ where: { id: document.id }, data: { archivedAt: new Date() } });
    try {
      const results = await retrieval.search(context(principalA, ['assistant.use'], 'PRINCIPAL'), 'sports budget', 20);
      expect(results.map((row) => row.title)).not.toContain('Leadership sports budget');
    } finally {
      await prisma.knowledgeDocument.update({ where: { id: document.id }, data: { archivedAt: null } });
    }
  });

  it('shows product help only to roles holding its permission', async () => {
    const without = await retrieval.search(context(teacherA, ['assistant.use'], 'TEACHER'), 'approving sports leave', 50);
    expect(without.map((row) => row.title)).not.toContain('Approving sports leave');

    const withPermission = await retrieval.search(
      context(userB, ['assistant.use', 'leave.view'], 'TEACHER'),
      'approving sports leave',
      50,
    );
    expect(withPermission.map((row) => row.title)).toContain('Approving sports leave');
  });

  it('keeps conversations private to their owner and tenant', async () => {
    const conversation = await conversations.create(teacherA);

    await expect(conversations.listMessages(teacherA, conversation.id)).resolves.toBeDefined();
    await expect(conversations.listMessages(otherTeacherA, conversation.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(conversations.listMessages(userB, conversation.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(conversations.archive(userB, conversation.id)).rejects.toBeInstanceOf(NotFoundException);

    const listedByOther = await conversations.list(otherTeacherA, { page: 1, pageSize: 50 });
    expect(listedByOther.data.map((item) => item.id)).not.toContain(conversation.id);
  });

  it('removes a notice from the index once it is no longer published', async () => {
    const notice = await prisma.notice.findFirstOrThrow({ where: { organizationId: orgAId, title: 'School A sports day' } });
    await prisma.notice.update({ where: { id: notice.id }, data: { status: NoticeStatus.ARCHIVED } });
    await indexer.indexNotice(notice.id);

    const sources = await prisma.knowledgeSource.count({
      where: { sourceType: KnowledgeSourceType.NOTICE, sourceId: notice.id },
    });
    expect(sources).toBe(0);
  });
});
