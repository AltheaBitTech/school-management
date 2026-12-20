import { createApiError } from '@/lib/api/client';
import { getApiV1BaseUrl } from '@/lib/api/config';
import { getAccessToken } from '@/lib/auth/session';

/**
 * Fetches an authenticated PDF and opens it in a new tab so the browser's PDF
 * viewer prints only the document, without the application shell.
 * Falls back to a download when the browser blocks the new tab.
 */
export async function openAuthenticatedPdf(path: string, filename: string): Promise<void> {
  const token = getAccessToken();
  const response = await fetch(`${getApiV1BaseUrl()}${path}`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
      code?: string;
      requestId?: string;
    } | null;
    throw createApiError(payload, response.status, 'The PDF could not be prepared');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const opened = window.open(url, '_blank', 'noopener');
  if (!opened) {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
