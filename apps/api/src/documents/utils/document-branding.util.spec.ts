import {
  formatReferenceNumber,
  formatTenure,
  readBrandingSettings,
} from './document-branding.util';

describe('document-branding.util', () => {
  it('reads defaults when nothing is configured', () => {
    expect(readBrandingSettings(null)).toEqual({
      accentColor: '',
      signatoryName: '',
      signatoryDesignation: '',
      affiliationNumber: '',
      referencePrefix: '',
      receiptTerms: '',
      sealFileId: null,
    });
  });

  it('drops an invalid accent colour and trims text', () => {
    const settings = readBrandingSettings({
      branding: { accentColor: 'red', signatoryName: '  Asha Rao ', referencePrefix: 'hps' },
    });
    expect(settings.accentColor).toBe('');
    expect(settings.signatoryName).toBe('Asha Rao');
    expect(settings.referencePrefix).toBe('HPS');
  });

  it('formats reference numbers with prefix, type code, year and padded sequence', () => {
    expect(formatReferenceNumber('HPS', 'heritage', 'BONAFIDE_CERTIFICATE', 2026, 7)).toBe('HPS/BON/2026/0007');
    expect(formatReferenceNumber('', 'heritage-public', 'STAFF_ID_CARD', 2026, 1234)).toBe('HERITAGEPUBL/EID/2026/1234');
  });

  it('describes tenure in years and months', () => {
    expect(formatTenure(new Date('2022-04-01'), new Date('2026-11-30'))).toBe('4 years 7 months');
    expect(formatTenure(new Date('2026-01-15'), new Date('2026-02-10'))).toBe('0 months');
    expect(formatTenure(new Date('2026-05-01'), new Date('2026-04-01'))).toBe('');
  });
});
