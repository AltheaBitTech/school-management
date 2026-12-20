import { DocumentType, Prisma } from '@prisma/client';
import { DOCUMENT_TEMPLATE_DEFINITIONS } from '../constants/document.constants';

type PrismaClientLike = Prisma.TransactionClient | {
  documentTemplate: Pick<Prisma.TransactionClient['documentTemplate'], 'findUnique' | 'create' | 'update'>;
};

export async function ensureDefaultDocumentTemplates(
  client: PrismaClientLike,
  organizationId: string,
  createdById?: string,
): Promise<void> {
  for (const documentType of Object.values(DocumentType)) {
    const definition = DOCUMENT_TEMPLATE_DEFINITIONS[documentType];
    const existing = await client.documentTemplate.findUnique({
      where: {
        organizationId_documentType: {
          organizationId,
          documentType,
        },
      },
      select: { id: true, content: true, version: true },
    });
    if (existing) {
      await upgradeLegacyTemplate(client, existing, definition);
      continue;
    }

    try {
      await client.documentTemplate.create({
        data: {
          organizationId,
          name: definition.name,
          documentType,
          content: definition.content,
          version: definition.version,
          active: true,
          createdById: createdById ?? null,
        },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        continue;
      }
      throw error;
    }
  }
}

/**
 * Templates seeded before editable bodies existed hold only a title. Replace
 * those untouched rows with the current default so admins see and can edit the
 * standard wording. Templates an admin already saved carry a body or a higher
 * version and are left alone.
 */
async function upgradeLegacyTemplate(
  client: PrismaClientLike,
  existing: { id: string; content: string; version: number },
  definition: { content: string; version: number },
): Promise<void> {
  if (existing.version >= definition.version) {
    return;
  }
  let hasBody = false;
  try {
    const parsed = JSON.parse(existing.content) as { body?: unknown };
    hasBody = typeof parsed.body === 'string' && parsed.body.trim().length > 0;
  } catch {
    hasBody = true;
  }
  if (hasBody) {
    return;
  }
  await client.documentTemplate.update({
    where: { id: existing.id },
    data: { content: definition.content, version: definition.version },
  });
}
