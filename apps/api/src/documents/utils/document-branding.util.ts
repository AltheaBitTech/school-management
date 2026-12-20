import type { DocumentBranding } from '../services/pdf-generator.types';

export interface DocumentBrandingSettings {
  accentColor: string;
  signatoryName: string;
  signatoryDesignation: string;
  affiliationNumber: string;
  referencePrefix: string;
  receiptTerms: string;
  sealFileId: string | null;
}

export const DEFAULT_RECEIPT_TERMS = 'Fees once paid are not refundable.';

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function readBrandingSettings(documentSettings: unknown): DocumentBrandingSettings {
  const branding = asObject(asObject(documentSettings).branding);
  const accent = text(branding.accentColor, 7);
  return {
    accentColor: /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '',
    signatoryName: text(branding.signatoryName, 80),
    signatoryDesignation: text(branding.signatoryDesignation, 60),
    affiliationNumber: text(branding.affiliationNumber, 60),
    referencePrefix: text(branding.referencePrefix, 12).toUpperCase(),
    receiptTerms: text(branding.receiptTerms, 300),
    sealFileId: typeof branding.sealFileId === 'string' && branding.sealFileId ? branding.sealFileId : null,
  };
}

export function toPdfBranding(settings: DocumentBrandingSettings, seal?: Buffer): DocumentBranding {
  return {
    accentColor: settings.accentColor || undefined,
    signatoryName: settings.signatoryName || undefined,
    signatoryDesignation: settings.signatoryDesignation || undefined,
    affiliationNumber: settings.affiliationNumber || undefined,
    seal,
  };
}

const TYPE_CODES: Record<string, string> = {
  BONAFIDE_CERTIFICATE: 'BON',
  CHARACTER_CERTIFICATE: 'CHR',
  EXPERIENCE_LETTER: 'EXP',
  SALARY_CERTIFICATE: 'SAL',
  VISITOR_PASS: 'VIS',
  STUDENT_ID_CARD: 'SID',
  STAFF_ID_CARD: 'EID',
};

export function documentTypeCode(documentType: string): string {
  return TYPE_CODES[documentType] ?? 'DOC';
}

/** Builds PREFIX/TYPE/YEAR/0001. Falls back to the organization code when no prefix is configured. */
export function formatReferenceNumber(
  prefix: string,
  organizationCode: string,
  documentType: string,
  year: number,
  sequence: number,
): string {
  const cleanPrefix = (prefix || organizationCode || 'ORG').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12) || 'ORG';
  return `${cleanPrefix}/${documentTypeCode(documentType)}/${year}/${String(sequence).padStart(4, '0')}`;
}

/** "2 years 3 months" between two dates; empty when the end precedes the start. */
export function formatTenure(start: Date, end: Date): string {
  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  if (end.getUTCDate() < start.getUTCDate()) {
    months -= 1;
  }
  if (months < 0) {
    return '';
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} year${years === 1 ? '' : 's'}`);
  if (rest > 0 || years === 0) parts.push(`${rest} month${rest === 1 ? '' : 's'}`);
  return parts.join(' ');
}
