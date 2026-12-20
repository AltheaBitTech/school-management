import { DocumentType, Prisma } from '@prisma/client';
import { DOCUMENT_TEMPLATE_DEFINITIONS } from '../constants/document.constants';
import { ensureDefaultDocumentTemplates } from './document-template-seed.util';

describe('ensureDefaultDocumentTemplates', () => {
  it('creates only the document types the organization does not already have', async () => {
    const created: DocumentType[] = [];
    const client = {
      documentTemplate: {
        findUnique: jest.fn(async ({ where }: { where: { organizationId_documentType: { documentType: DocumentType } } }) => {
          if (where.organizationId_documentType.documentType === DocumentType.BONAFIDE_CERTIFICATE) {
            return { id: 'existing-bonafide', content: DOCUMENT_TEMPLATE_DEFINITIONS.BONAFIDE_CERTIFICATE.content, version: 3 };
          }
          return null;
        }),
        update: jest.fn(),
        create: jest.fn(async ({ data }: { data: { documentType: DocumentType; content: string; name: string } }) => {
          created.push(data.documentType);
          expect(data.name).toBe(DOCUMENT_TEMPLATE_DEFINITIONS[data.documentType].name);
          expect(data.content).toBe(DOCUMENT_TEMPLATE_DEFINITIONS[data.documentType].content);
          return { id: data.documentType };
        }),
      },
    };

    await ensureDefaultDocumentTemplates(client as never, 'org-1', 'user-1');

    expect(created).not.toContain(DocumentType.BONAFIDE_CERTIFICATE);
    expect(client.documentTemplate.update).not.toHaveBeenCalled();
    expect(created).toContain(DocumentType.STAFF_ID_CARD);
    expect(created).toContain(DocumentType.STUDENT_ID_CARD);
    expect(client.documentTemplate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          documentType: DocumentType.STAFF_ID_CARD,
          createdById: 'user-1',
          active: true,
        }),
      }),
    );
  });

  it('upgrades an untouched legacy template and keeps an admin-edited one', async () => {
    const updates: Array<{ id: string }> = [];
    const client = {
      documentTemplate: {
        findUnique: jest.fn(async ({ where }: { where: { organizationId_documentType: { documentType: DocumentType } } }) => {
          const type = where.organizationId_documentType.documentType;
          if (type === DocumentType.BONAFIDE_CERTIFICATE) {
            return { id: 'legacy', content: JSON.stringify({ documentType: type, title: 'Bonafide Certificate' }), version: 2 };
          }
          if (type === DocumentType.CHARACTER_CERTIFICATE) {
            return { id: 'edited', content: JSON.stringify({ title: 'Custom', body: 'Our own wording' }), version: 1 };
          }
          return { id: type, content: DOCUMENT_TEMPLATE_DEFINITIONS[type].content, version: DOCUMENT_TEMPLATE_DEFINITIONS[type].version };
        }),
        create: jest.fn(),
        update: jest.fn(async ({ where }: { where: { id: string } }) => {
          updates.push(where);
          return {};
        }),
      },
    };

    await ensureDefaultDocumentTemplates(client as never, 'org-1');

    expect(updates).toEqual([{ id: 'legacy' }]);
    expect(client.documentTemplate.create).not.toHaveBeenCalled();
  });

  it('leaves an existing template unchanged when another request creates it first', async () => {
    const client = {
      documentTemplate: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
        create: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: '6.19.3',
          }),
        ),
      },
    };

    await expect(ensureDefaultDocumentTemplates(client as never, 'org-1')).resolves.toBeUndefined();
  });
});
