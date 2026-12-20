import '../../common/pdf/pdfkit-standard-fonts';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { registerPdfFonts, type PdfFontNames } from '../../common/pdf/pdf-fonts';
import type { CommonDocumentData } from './pdf-generator.types';

const MARGIN = 56;
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const INK = '#1a1a1a';
const MUTED = '#4a4a4a';
const RULE_COLOR = '#C9CED6';
const TABLE_HEAD_BG = '#EEF1F6';
export const DEFAULT_ACCENT = '#0f2044';
const FOOTER_TOP = 740;

export const PDF_MARGIN = MARGIN;
export const PDF_CONTENT_WIDTH = CONTENT_WIDTH;
export const PDF_PAGE_WIDTH = PAGE_WIDTH;

export type PdfDocument = InstanceType<typeof PDFDocument>;

const fontRegistry = new WeakMap<object, PdfFontNames>();

export function fontsOf(doc: PdfDocument): PdfFontNames {
  return (
    fontRegistry.get(doc) ?? {
      regular: 'Helvetica',
      bold: 'Helvetica-Bold',
      italic: 'Helvetica-Oblique',
      unicode: false,
    }
  );
}

function prepareDocument(doc: PdfDocument): PdfDocument {
  fontRegistry.set(doc, registerPdfFonts(doc));
  doc.fillColor(INK);
  return doc;
}

export function createA4Document(): PdfDocument {
  return prepareDocument(
    new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN, bottom: 24, left: MARGIN, right: MARGIN },
    }),
  );
}

export function createCustomDocument(size: [number, number], margin: number): PdfDocument {
  return prepareDocument(new PDFDocument({ size, margin }));
}

export function bufferFromDocument(doc: PdfDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

export function resolveAccent(data: CommonDocumentData): string {
  const accent = data.branding?.accentColor?.trim();
  return accent && /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : DEFAULT_ACCENT;
}

function safeImage(
  doc: PdfDocument,
  image: Buffer | undefined,
  x: number,
  y: number,
  options: { fit: [number, number]; align?: 'center'; valign?: 'center' },
): boolean {
  if (!image || image.length === 0) {
    return false;
  }
  try {
    doc.image(image, x, y, options);
    return true;
  } catch {
    return false;
  }
}

/** Diagonal watermark drawn behind the content of every page added after this call. */
export function drawWatermark(doc: PdfDocument, text: string): void {
  const fonts = fontsOf(doc);
  doc.save();
  doc.rotate(-35, { origin: [PAGE_WIDTH / 2, PAGE_HEIGHT / 2] });
  doc.font(fonts.bold).fontSize(64).fillColor('#D32F2F').fillOpacity(0.12);
  doc.text(text, 0, PAGE_HEIGHT / 2 - 40, { width: PAGE_WIDTH, align: 'center', lineBreak: false });
  doc.restore();
  doc.fillOpacity(1).fillColor(INK);
}

/**
 * Letterhead: logo at the left, institution name and contact block, accent rule.
 * Returns the y position where body content starts.
 */
export function drawLetterhead(doc: PdfDocument, data: CommonDocumentData): number {
  const fonts = fontsOf(doc);
  const accent = resolveAccent(data);
  const top = MARGIN - 8;
  const logoSize = 58;
  const hasLogo = safeImage(doc, data.logo, MARGIN, top, { fit: [logoSize, logoSize] });
  const textLeft = hasLogo ? MARGIN + logoSize + 14 : MARGIN;
  const textWidth = PAGE_WIDTH - MARGIN - textLeft;

  doc.font(fonts.bold).fontSize(19).fillColor(accent);
  doc.text(data.organization.name, textLeft, top + 2, { width: textWidth, align: hasLogo ? 'left' : 'center' });

  const addressLine = [data.organization.address, data.organization.city].filter(Boolean).join(', ');
  const contactLine = [
    data.organization.phone ? `Phone: ${data.organization.phone}` : '',
    data.organization.email ? `Email: ${data.organization.email}` : '',
  ]
    .filter(Boolean)
    .join('   ');
  const affiliation = data.branding?.affiliationNumber?.trim();

  doc.font(fonts.regular).fontSize(9).fillColor(MUTED);
  let y = doc.y + 3;
  for (const line of [addressLine, contactLine, affiliation ? `Affiliation / Reg. No.: ${affiliation}` : '']) {
    if (!line) continue;
    doc.text(line, textLeft, y, { width: textWidth, align: hasLogo ? 'left' : 'center' });
    y = doc.y + 1;
  }

  const ruleY = Math.max(y + 8, top + logoSize + 8);
  doc.lineWidth(2).moveTo(MARGIN, ruleY).lineTo(PAGE_WIDTH - MARGIN, ruleY).strokeColor(accent).stroke();
  doc.lineWidth(0.5).moveTo(MARGIN, ruleY + 3.5).lineTo(PAGE_WIDTH - MARGIN, ruleY + 3.5).strokeColor(accent).stroke();
  doc.lineWidth(1);

  doc.fillColor(INK);
  doc.y = ruleY + 16;
  return doc.y;
}

/** Reference number on the left and issue date on the right. */
export function drawRefDateLine(doc: PdfDocument, data: CommonDocumentData): void {
  const fonts = fontsOf(doc);
  const y = doc.y;
  doc.font(fonts.regular).fontSize(10).fillColor(INK);
  doc.text(`Ref: ${data.referenceNumber ?? data.documentId}`, MARGIN, y, {
    width: CONTENT_WIDTH / 2,
    align: 'left',
    lineBreak: false,
  });
  doc.text(`Date: ${data.generatedDate}`, MARGIN + CONTENT_WIDTH / 2, y, {
    width: CONTENT_WIDTH / 2,
    align: 'right',
    lineBreak: false,
  });
  doc.y = y + 26;
}

export function drawTitle(doc: PdfDocument, title: string, data?: CommonDocumentData): void {
  const fonts = fontsOf(doc);
  const accent = data ? resolveAccent(data) : DEFAULT_ACCENT;
  doc.font(fonts.bold).fontSize(15).fillColor(accent);
  const label = title.toUpperCase();
  doc.text(label, MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'center', characterSpacing: 0.6 });
  const textWidth = Math.min(doc.widthOfString(label, { characterSpacing: 0.6 }) + 24, CONTENT_WIDTH);
  const underlineY = doc.y + 3;
  const startX = (PAGE_WIDTH - textWidth) / 2;
  doc.lineWidth(1).moveTo(startX, underlineY).lineTo(startX + textWidth, underlineY).strokeColor(accent).stroke();
  doc.y = underlineY + 18;
  doc.fillColor(INK).font(fonts.regular).fontSize(11);
}

export interface TextRun {
  text: string;
  bold?: boolean;
}

/** Justified paragraph that can mix regular and bold runs (key facts in bold). */
export function writeRichParagraph(doc: PdfDocument, runs: Array<TextRun | string>, gap = 0.6): void {
  const fonts = fontsOf(doc);
  const normalized: TextRun[] = runs
    .map((run) => (typeof run === 'string' ? { text: run } : run))
    .filter((run) => run.text.length > 0);
  if (normalized.length === 0) {
    return;
  }
  doc.fontSize(11).fillColor(INK);
  // Continuation lines must start at the left margin; pdfkit otherwise resumes at the last x position.
  // pdfkit also drops a leading space on a continued run, so boundary spaces move to the end of the previous run.
  for (let i = 1; i < normalized.length; i += 1) {
    const leading = /^\s+/.exec(normalized[i].text)?.[0];
    if (leading) {
      normalized[i] = { ...normalized[i], text: normalized[i].text.slice(leading.length) };
      normalized[i - 1] = { ...normalized[i - 1], text: normalized[i - 1].text + leading };
    }
  }
  doc.x = MARGIN;
  normalized.forEach((run, index) => {
    doc.font(run.bold ? fonts.bold : fonts.regular);
    const continued = index < normalized.length - 1;
    if (index === 0) {
      doc.text(run.text, MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'justify', lineGap: 3, continued });
    } else {
      doc.text(run.text, { width: CONTENT_WIDTH, align: 'justify', lineGap: 3, continued });
    }
  });
  doc.x = MARGIN;
  doc.moveDown(gap);
}

export function writeParagraph(doc: PdfDocument, text: string): void {
  writeRichParagraph(doc, [text]);
}

/**
 * Renders an admin-edited template body. Paragraphs are separated by blank
 * lines; `**text**` marks bold runs.
 */
export function writeTemplateBody(doc: PdfDocument, body: string): void {
  for (const paragraph of body.split(/\n\s*\n/)) {
    const trimmed = paragraph.replace(/\s*\n\s*/g, ' ').trim();
    if (!trimmed) continue;
    const runs: TextRun[] = [];
    const pattern = /\*\*(.+?)\*\*/g;
    let lastIndex = 0;
    for (const match of trimmed.matchAll(pattern)) {
      const index = match.index ?? 0;
      if (index > lastIndex) runs.push({ text: trimmed.slice(lastIndex, index) });
      runs.push({ text: match[1] ?? '', bold: true });
      lastIndex = index + match[0].length;
    }
    if (lastIndex < trimmed.length) runs.push({ text: trimmed.slice(lastIndex) });
    writeRichParagraph(doc, runs);
  }
}

export interface KeyValueRow {
  label: string;
  value: string;
}

/** Two-column bordered table (label, value) used for receipts and certificates. */
export function drawKeyValueTable(doc: PdfDocument, rows: KeyValueRow[], labelWidth = 170): void {
  const fonts = fontsOf(doc);
  const rowPad = 5;
  let y = doc.y;
  for (const row of rows) {
    doc.font(fonts.regular).fontSize(10);
    const valueHeight = doc.heightOfString(row.value || '—', { width: CONTENT_WIDTH - labelWidth - 16 });
    const rowHeight = Math.max(valueHeight, 12) + rowPad * 2;
    doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight).strokeColor(RULE_COLOR).stroke();
    doc.moveTo(MARGIN + labelWidth, y).lineTo(MARGIN + labelWidth, y + rowHeight).stroke();
    doc.font(fonts.bold).fillColor(MUTED).text(row.label, MARGIN + 8, y + rowPad, { width: labelWidth - 16 });
    doc.font(fonts.regular).fillColor(INK).text(row.value || '—', MARGIN + labelWidth + 8, y + rowPad, {
      width: CONTENT_WIDTH - labelWidth - 16,
    });
    y += rowHeight;
  }
  doc.y = y + 10;
  doc.x = MARGIN;
}

export interface AmountRow {
  label: string;
  amount: string;
  emphasis?: boolean;
}

/** Particulars / amount table with a header row and right-aligned amounts. */
export function drawAmountTable(
  doc: PdfDocument,
  rows: AmountRow[],
  headers: [string, string] = ['Particulars', 'Amount'],
): void {
  const fonts = fontsOf(doc);
  const amountWidth = 150;
  const rowHeight = 22;
  let y = doc.y;

  doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight).fill(TABLE_HEAD_BG);
  doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight).strokeColor(RULE_COLOR).stroke();
  doc.font(fonts.bold).fontSize(10).fillColor(INK);
  doc.text(headers[0], MARGIN + 8, y + 6, { width: CONTENT_WIDTH - amountWidth - 16, lineBreak: false });
  doc.text(headers[1], MARGIN + CONTENT_WIDTH - amountWidth, y + 6, { width: amountWidth - 8, align: 'right', lineBreak: false });
  y += rowHeight;

  for (const row of rows) {
    doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight).strokeColor(RULE_COLOR).stroke();
    doc.font(row.emphasis ? fonts.bold : fonts.regular).fontSize(10).fillColor(INK);
    doc.text(row.label, MARGIN + 8, y + 6, { width: CONTENT_WIDTH - amountWidth - 16, lineBreak: false });
    doc.text(row.amount, MARGIN + CONTENT_WIDTH - amountWidth, y + 6, {
      width: amountWidth - 8,
      align: 'right',
      lineBreak: false,
    });
    y += rowHeight;
  }
  doc.moveTo(MARGIN + CONTENT_WIDTH - amountWidth, y - rows.length * rowHeight - rowHeight)
    .lineTo(MARGIN + CONTENT_WIDTH - amountWidth, y)
    .strokeColor(RULE_COLOR)
    .stroke();
  doc.y = y + 10;
  doc.x = MARGIN;
}

/**
 * Signature row: place and date at the left, seal in the middle, named
 * signatory with designation at the right.
 */
export function drawSignatureRow(doc: PdfDocument, data: CommonDocumentData): void {
  const fonts = fontsOf(doc);
  const blockTop = Math.max(doc.y + 28, 560);
  const rightWidth = 200;
  const rightX = PAGE_WIDTH - MARGIN - rightWidth;

  doc.font(fonts.regular).fontSize(10).fillColor(INK);
  doc.text(`Place: ${data.organization.city?.trim() || '____________'}`, MARGIN, blockTop + 30, {
    width: 170,
    lineBreak: false,
  });
  doc.text(`Date: ${data.generatedDate}`, MARGIN, blockTop + 46, { width: 170, lineBreak: false });

  const sealSize = 64;
  const sealX = (PAGE_WIDTH - sealSize) / 2;
  if (!safeImage(doc, data.branding?.seal, sealX, blockTop - 6, { fit: [sealSize, sealSize] })) {
    doc.circle(sealX + sealSize / 2, blockTop + sealSize / 2 - 6, sealSize / 2)
      .dash(2, { space: 2 })
      .strokeColor(RULE_COLOR)
      .stroke()
      .undash();
    doc.font(fonts.regular).fontSize(7).fillColor(MUTED);
    doc.text('Seal', sealX, blockTop + sealSize / 2 - 10, { width: sealSize, align: 'center', lineBreak: false });
  }

  const signatoryName = data.branding?.signatoryName?.trim();
  const designation = data.branding?.signatoryDesignation?.trim() || data.headLabel || 'Authorized Signatory';
  doc.lineWidth(0.6).moveTo(rightX + 30, blockTop + 26).lineTo(rightX + rightWidth, blockTop + 26).strokeColor(MUTED).stroke();
  doc.lineWidth(1);
  let y = blockTop + 30;
  if (signatoryName) {
    doc.font(fonts.bold).fontSize(10.5).fillColor(INK).text(signatoryName, rightX, y, { width: rightWidth, align: 'right' });
    y = doc.y + 1;
  }
  doc.font(fonts.regular).fontSize(10).fillColor(INK).text(designation, rightX, y, { width: rightWidth, align: 'right' });
  doc.font(fonts.regular).fontSize(9).fillColor(MUTED).text(data.organization.name, rightX, doc.y + 1, {
    width: rightWidth,
    align: 'right',
  });
  doc.fillColor(INK);
  doc.y = Math.max(doc.y, blockTop + sealSize) + 8;
}

async function qrPng(payload: string, width = 200): Promise<Buffer | null> {
  try {
    return await QRCode.toBuffer(payload, { type: 'png', errorCorrectionLevel: 'M', margin: 1, width });
  } catch {
    return null;
  }
}

/** Footer with verification QR (when a URL is supplied), document id and a short note. */
export async function drawVerificationFooter(doc: PdfDocument, data: CommonDocumentData): Promise<void> {
  const fonts = fontsOf(doc);
  const accent = resolveAccent(data);
  doc.lineWidth(1).moveTo(MARGIN, FOOTER_TOP).lineTo(PAGE_WIDTH - MARGIN, FOOTER_TOP).strokeColor(accent).stroke();

  const qrSize = 52;
  let textLeft = MARGIN;
  if (data.verificationUrl) {
    const png = await qrPng(data.verificationUrl);
    if (png && safeImage(doc, png, MARGIN, FOOTER_TOP + 8, { fit: [qrSize, qrSize] })) {
      textLeft = MARGIN + qrSize + 10;
    }
  }

  doc.font(fonts.regular).fontSize(7.5).fillColor(MUTED);
  const textWidth = PAGE_WIDTH - MARGIN - textLeft;
  doc.text(
    data.verificationUrl
      ? 'Scan the QR code or visit the link to verify this document.'
      : 'This is a computer-generated document.',
    textLeft,
    FOOTER_TOP + 10,
    { width: textWidth, lineBreak: false },
  );
  if (data.verificationUrl) {
    doc.fillColor(accent).text(data.verificationUrl, textLeft, FOOTER_TOP + 21, { width: textWidth, lineBreak: false });
  }
  doc.fillColor(MUTED).text(
    `Document ID: ${data.documentId}   ·   Ref: ${data.referenceNumber ?? data.documentId}   ·   Generated on ${data.generatedDate}`,
    textLeft,
    FOOTER_TOP + 33,
    { width: textWidth, lineBreak: false },
  );
  doc.text(
    'Valid only with the seal and signature of the issuing institution.',
    textLeft,
    FOOTER_TOP + 44,
    { width: textWidth, lineBreak: false },
  );
  doc.fillColor(INK);
}

/** Opens a letter/certificate page: watermark, letterhead, ref/date and title. */
export function openLetterPage(doc: PdfDocument, data: CommonDocumentData, title: string): void {
  if (data.duplicateCopy) {
    drawWatermark(doc, 'DUPLICATE COPY');
  }
  drawLetterhead(doc, data);
  drawRefDateLine(doc, data);
  drawTitle(doc, data.heading?.trim() || title, data);
}

/** Closes a letter/certificate page with the signature row and verification footer. */
export async function closeLetterPage(doc: PdfDocument, data: CommonDocumentData): Promise<void> {
  drawSignatureRow(doc, data);
  await drawVerificationFooter(doc, data);
}

export { safeImage as drawImageSafely, qrPng as buildQrPng };

// ---------------------------------------------------------------------------
// Legacy helpers kept for callers that have not moved to the new kit yet.
// ---------------------------------------------------------------------------

export function drawStandardHeader(doc: PdfDocument, data: CommonDocumentData): number {
  return drawLetterhead(doc, data);
}

export function drawStandardFooter(doc: PdfDocument, data: CommonDocumentData): void {
  const fonts = fontsOf(doc);
  doc.lineWidth(1).moveTo(MARGIN, FOOTER_TOP).lineTo(PAGE_WIDTH - MARGIN, FOOTER_TOP).strokeColor(RULE_COLOR).stroke();
  doc.font(fonts.regular).fontSize(8).fillColor(MUTED);
  doc.text(`Generated on ${data.generatedDate}`, MARGIN, FOOTER_TOP + 8, { width: CONTENT_WIDTH / 2, align: 'left' });
  doc.text(`Document ID: ${data.documentId}`, MARGIN, FOOTER_TOP + 8, { width: CONTENT_WIDTH, align: 'right' });
  doc.fillColor(INK);
}

export function drawCenteredTitle(doc: PdfDocument, title: string): void {
  drawTitle(doc, title);
}

export function drawSignatureBlock(doc: PdfDocument, organizationName: string): void {
  const fonts = fontsOf(doc);
  doc.moveDown(2);
  const blockY = doc.y;
  doc.font(fonts.regular).fontSize(11);
  doc.text('Authorized Signatory', MARGIN, blockY, { width: CONTENT_WIDTH, align: 'right' });
  doc.text(organizationName, MARGIN, doc.y + 4, { width: CONTENT_WIDTH, align: 'right' });
}
