import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildImportErrorReportCsv, downloadAuthenticatedFile } from '@/lib/imports/csv-transfer';

describe('buildImportErrorReportCsv', () => {
  it('lists failed rows without emails or invite links', () => {
    const csv = buildImportErrorReportCsv([
      {
        row: 2,
        status: 'error',
        category: 'duplicate',
        column: 'email',
        reason: 'This email is already registered and will not create another account',
        email: 'secret.parent@school.edu',
        inviteUrl: 'http://localhost/reset-password?token=secret-token',
      },
      {
        row: 3,
        status: 'imported',
        email: 'created@school.edu',
        inviteUrl: 'http://localhost/reset-password?token=created-token',
      },
    ]);

    expect(csv).toContain('duplicate');
    expect(csv).toContain('email');
    expect(csv).not.toContain('secret.parent@school.edu');
    expect(csv).not.toContain('secret-token');
    expect(csv).not.toContain('created-token');
  });
});

describe('downloadAuthenticatedFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects a sample file whose header belongs to another import', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        blob: async () => new Blob(['firstName,lastName,email\nAsha,Menon,asha@example.com\n']),
      }),
    );

    await expect(
      downloadAuthenticatedFile(
        '/students/import/sample.csv',
        'campusops-students-import-sample.csv',
        'studentCode,firstName,lastName',
      ),
    ).rejects.toThrow('The sample file did not match this import');
  });
});
