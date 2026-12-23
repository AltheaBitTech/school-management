import {
  bufferFromDocument,
  buildQrPng,
  closeLetterPage,
  createA4Document,
  createCustomDocument,
  DEFAULT_ACCENT,
  drawAmountTable,
  drawImageSafely,
  drawKeyValueTable,
  drawLetterhead,
  drawRefDateLine,
  drawTitle,
  drawVerificationFooter,
  drawWatermark,
  fontsOf,
  openLetterPage,
  PDF_CONTENT_WIDTH,
  PDF_MARGIN,
  PDF_PAGE_WIDTH,
  resolveAccent,
  writeParagraph,
  writeRichParagraph,
  writeTemplateBody,
  type PdfDocument,
  type TextRun,
} from './pdf-layout.util';
import type {
  BonafideData,
  CharacterData,
  CommonDocumentData,
  ExperienceData,
  IdCardData,
  SalaryData,
  VisitorPassData,
} from './pdf-generator.types';

/** @deprecated Legacy plain-text PDF helper for tests only. */
export interface PdfContent {
  title: string;
  body: string;
}

/** @deprecated Use template-specific generators instead. */
export async function generatePdfBuffer(content: PdfContent): Promise<Buffer> {
  const doc = createA4Document();
  const finished = bufferFromDocument(doc);
  const fonts = fontsOf(doc);
  doc.font(fonts.bold).fontSize(20).text(content.title, { align: 'center' });
  doc.moveDown(2);
  doc.font(fonts.regular).fontSize(12).text(content.body, { align: 'justify' });
  doc.end();
  return finished;
}

const b = (text: string): TextRun => ({ text, bold: true });

function unitPhrase(data: CommonDocumentData, unit?: string, subUnit?: string): string {
  if (!unit) return '';
  const unitLabel = data.unitLabel ?? 'Class';
  const subUnitLabel = data.subUnitLabel ?? 'Section';
  // Class names are often stored with their label already ("Class 9", "Grade 7").
  const unitText = /^(class|grade|std|standard|program|course)\b/i.test(unit.trim()) ? unit.trim() : `${unitLabel} ${unit}`;
  return subUnit ? `${unitText}, ${subUnitLabel} ${subUnit}` : unitText;
}

function purposeSentence(purpose: string | undefined, date: string): string {
  const trimmed = purpose?.trim();
  return trimmed
    ? `This certificate is issued on ${date} for the purpose of ${trimmed.replace(/\.$/, '')}.`
    : `This certificate is issued on ${date} at the request of the applicant for official purposes.`;
}

async function finishLetter(doc: PdfDocument, data: CommonDocumentData, finished: Promise<Buffer>): Promise<Buffer> {
  await closeLetterPage(doc, data);
  doc.end();
  return finished;
}

export async function generateBonafidePdf(data: BonafideData): Promise<Buffer> {
  const doc = createA4Document();
  const finished = bufferFromDocument(doc);
  openLetterPage(doc, data, 'Bonafide Certificate');

  if (data.body?.trim()) {
    writeTemplateBody(doc, data.body.trim());
    return finishLetter(doc, data, finished);
  }

  const student = data.student;
  writeParagraph(doc, 'TO WHOM IT MAY CONCERN');
  const guardian = student.guardianName?.trim();
  writeRichParagraph(doc, [
    'This is to certify that ',
    b(student.name),
    guardian ? ', child of ' : '',
    guardian ? b(guardian) : '',
    ', bearing Admission No. ',
    b(student.admissionNumber),
    student.rollNumber?.trim() ? ' and Roll No. ' : '',
    student.rollNumber?.trim() ? b(student.rollNumber.trim()) : '',
    ', is a bonafide student of ',
    b(data.organization.name),
    '.',
  ]);

  const placement = unitPhrase(data, student.class, student.section);
  if (placement) {
    writeRichParagraph(doc, [
      'The student is currently studying in ',
      b(placement),
      student.academicYear ? ' during the academic year ' : '',
      student.academicYear ? b(student.academicYear) : '',
      '.',
    ]);
  }

  writeParagraph(doc, purposeSentence(data.purpose, data.generatedDate));
  writeParagraph(doc, 'We wish the student every success in future endeavours.');
  return finishLetter(doc, data, finished);
}

export async function generateCharacterCertificatePdf(data: CharacterData): Promise<Buffer> {
  const doc = createA4Document();
  const finished = bufferFromDocument(doc);
  openLetterPage(doc, data, 'Character Certificate');

  if (data.body?.trim()) {
    writeTemplateBody(doc, data.body.trim());
    return finishLetter(doc, data, finished);
  }

  const student = data.student;
  writeParagraph(doc, 'TO WHOM IT MAY CONCERN');
  const guardian = student.guardianName?.trim();
  writeRichParagraph(doc, [
    'This is to certify that ',
    b(student.name),
    guardian ? ', child of ' : '',
    guardian ? b(guardian) : '',
    ', Admission No. ',
    b(student.admissionNumber),
    student.class ? ', of ' : '',
    student.class ? b(unitPhrase(data, student.class)) : '',
    ', has been a student of ',
    b(data.organization.name),
    student.academicYear ? ' during the academic year ' : '',
    student.academicYear ? b(student.academicYear) : '',
    '. During this period the student has demonstrated ',
    b(student.conduct.toLowerCase()),
    ' character and conduct.',
  ]);

  if (student.attendancePercentage) {
    writeRichParagraph(doc, [
      'The student maintained an attendance of ',
      b(student.attendancePercentage),
      ' during the academic period.',
    ]);
  }

  writeParagraph(doc, purposeSentence(data.purpose, data.generatedDate));
  writeParagraph(doc, 'We wish the student success in all future endeavours.');
  return finishLetter(doc, data, finished);
}

export async function generateExperienceLetterPdf(data: ExperienceData): Promise<Buffer> {
  const doc = createA4Document();
  const finished = bufferFromDocument(doc);
  openLetterPage(doc, data, 'Experience Certificate');

  if (data.body?.trim()) {
    writeTemplateBody(doc, data.body.trim());
    return finishLetter(doc, data, finished);
  }

  const staff = data.staff;
  const periodEnd = staff.leavingDate ?? 'the present date';
  writeParagraph(doc, 'TO WHOM IT MAY CONCERN');
  writeRichParagraph(doc, [
    'This is to certify that ',
    b(staff.name),
    ' (Employee Code: ',
    b(staff.employeeCode),
    ') was employed with ',
    b(data.organization.name),
    ' as ',
    b(staff.designation),
    ' in the ',
    b(staff.department),
    ' department from ',
    b(staff.joiningDate),
    ' to ',
    b(periodEnd),
    staff.tenure ? ', a total tenure of ' : '',
    staff.tenure ? b(staff.tenure) : '',
    '.',
  ]);

  if (data.relievingReason?.trim()) {
    writeRichParagraph(doc, ['Reason for leaving: ', b(data.relievingReason.trim()), '.']);
  }

  writeRichParagraph(doc, [
    'During this tenure, ',
    b(staff.name),
    ' performed the assigned duties with diligence and maintained professional conduct. We found the employee to be sincere, hardworking and dedicated.',
  ]);
  writeParagraph(
    doc,
    `This certificate is issued on ${data.generatedDate} at the request of the employee for official purposes. We wish the employee every success in future endeavours.`,
  );
  return finishLetter(doc, data, finished);
}

export async function generateSalaryCertificatePdf(data: SalaryData): Promise<Buffer> {
  const doc = createA4Document();
  const finished = bufferFromDocument(doc);
  openLetterPage(doc, data, 'Salary Certificate');

  if (data.body?.trim()) {
    writeTemplateBody(doc, data.body.trim());
    return finishLetter(doc, data, finished);
  }

  const staff = data.staff;
  writeParagraph(doc, 'TO WHOM IT MAY CONCERN');
  writeRichParagraph(doc, [
    'This is to certify that ',
    b(staff.name),
    ' (Employee Code: ',
    b(staff.employeeCode),
    ') is employed with ',
    b(data.organization.name),
    ' as ',
    b(staff.designation),
    ' in the ',
    b(staff.department),
    ' department',
    staff.joiningDate ? ' since ' : '',
    staff.joiningDate ? b(staff.joiningDate) : '',
    '.',
  ]);

  const amount = staff.salaryAmount;
  const words = formatSalaryInWords(amount ?? staff.monthlySalary);
  writeRichParagraph(doc, [
    `For the month of ${staff.salaryMonth}, the employee draws a gross monthly salary as detailed below:`,
  ]);

  const rows = [{ label: `Gross monthly salary (${staff.salaryMonth})`, amount: staff.monthlySalary }];
  if (staff.annualAmount) {
    rows.push({ label: 'Gross annual salary', amount: staff.annualAmount });
  }
  drawAmountTable(doc, rows, ['Particulars', 'Amount']);

  writeRichParagraph(doc, ['Gross monthly salary in words: ', b(words), '.']);
  writeParagraph(doc, purposeSentence(data.purpose, data.generatedDate));
  return finishLetter(doc, data, finished);
}

// ---------------------------------------------------------------------------
// Visitor pass and badge
// ---------------------------------------------------------------------------

async function visitorQr(data: VisitorPassData): Promise<Buffer | null> {
  const payload = data.visitor.qrPayload ?? `CAMPUSOPS-VISITOR-${data.visitor.visitorId}`;
  return buildQrPng(payload, 320);
}

export async function generateVisitorPassPdf(data: VisitorPassData): Promise<Buffer> {
  const doc = createA4Document();
  const finished = bufferFromDocument(doc);
  const fonts = fontsOf(doc);
  const accent = resolveAccent(data);
  const visitor = data.visitor;

  const cardX = PDF_MARGIN;
  const cardY = PDF_MARGIN;
  const cardW = PDF_CONTENT_WIDTH;
  const cardH = 470;

  // Header band
  doc.rect(cardX, cardY, cardW, 92).fill(accent);
  const hasLogo = drawImageSafely(doc, data.logo, cardX + 18, cardY + 18, { fit: [56, 56] });
  const headLeft = hasLogo ? cardX + 88 : cardX + 18;
  doc.font(fonts.bold).fontSize(17).fillColor('#FFFFFF');
  doc.text(data.organization.name, headLeft, cardY + 20, { width: cardX + cardW - headLeft - 18, lineBreak: false });
  doc.font(fonts.regular).fontSize(9.5).fillColor('#E3E8F0');
  const sub = [data.organization.address, data.organization.city, data.organization.phone].filter(Boolean).join('  ·  ');
  if (sub) doc.text(sub, headLeft, cardY + 44, { width: cardX + cardW - headLeft - 18, lineBreak: false });
  doc.font(fonts.bold).fontSize(11).fillColor('#FFFFFF');
  doc.text('VISITOR PASS', headLeft, cardY + 62, { width: cardX + cardW - headLeft - 18, characterSpacing: 1.2, lineBreak: false });

  // Pass id strip
  doc.rect(cardX, cardY + 92, cardW, 30).fill('#EEF2F8');
  doc.font(fonts.bold).fontSize(12).fillColor(accent);
  doc.text(visitor.visitorId, cardX, cardY + 100, { width: cardW, align: 'center', lineBreak: false });

  // Body
  const bodyTop = cardY + 140;
  let textLeft = cardX + 20;
  if (visitor.photo && drawImageSafely(doc, visitor.photo, cardX + 20, bodyTop, { fit: [84, 100] })) {
    doc.rect(cardX + 20, bodyTop, 84, 100).strokeColor('#C9CED6').stroke();
    textLeft = cardX + 120;
  }
  doc.font(fonts.bold).fontSize(18).fillColor('#1a1a1a');
  doc.text(visitor.name, textLeft, bodyTop, { width: cardX + cardW - textLeft - 150 });

  const rows: Array<[string, string]> = [
    ['Host', visitor.host],
    ['Purpose', visitor.purpose],
    ['Mobile', visitor.mobile],
    ['Check-in', visitor.checkInTime],
  ];
  if (visitor.organization) rows.push(['Organisation', visitor.organization]);
  if (visitor.vehicleNumber) rows.push(['Vehicle', visitor.vehicleNumber]);

  let y = Math.max(doc.y + 8, bodyTop + 30);
  for (const [label, value] of rows) {
    doc.font(fonts.bold).fontSize(9.5).fillColor('#4a4a4a').text(label, textLeft, y, { width: 80, lineBreak: false });
    doc.font(fonts.regular).fontSize(10.5).fillColor('#1a1a1a').text(value, textLeft + 84, y - 1, {
      width: cardX + cardW - textLeft - 84 - 150,
    });
    y = Math.max(y + 20, doc.y + 6);
  }

  const qr = await visitorQr(data);
  if (qr) {
    drawImageSafely(doc, qr, cardX + cardW - 140, bodyTop, { fit: [120, 120] });
    doc.font(fonts.regular).fontSize(7.5).fillColor('#4a4a4a');
    doc.text('Scan at reception on exit', cardX + cardW - 140, bodyTop + 124, { width: 120, align: 'center' });
  }

  // Footer band
  const footY = cardY + cardH - 56;
  doc.rect(cardX, footY, cardW, 56).fill('#F5F7FA');
  doc.font(fonts.bold).fontSize(10.5).fillColor('#B71C1C');
  doc.text(`Valid until ${visitor.validUntil}`, cardX, footY + 12, { width: cardW, align: 'center', lineBreak: false });
  doc.font(fonts.regular).fontSize(8.5).fillColor('#4a4a4a');
  doc.text('Please wear this pass while on campus and return it at reception on exit.', cardX, footY + 30, {
    width: cardW,
    align: 'center',
    lineBreak: false,
  });

  doc.rect(cardX, cardY, cardW, cardH).lineWidth(1.2).strokeColor(accent).stroke();
  doc.lineWidth(1);

  doc.font(fonts.regular).fontSize(8).fillColor('#4a4a4a');
  doc.text(`Issued ${data.generatedDate}  ·  ${data.organization.name}`, cardX, cardY + cardH + 12, {
    width: cardW,
    align: 'center',
  });
  doc.end();
  return finished;
}

/** CR80-proportion badge (about 3.4 x 2.2 in) drawn on an A4 sheet with a cut guide. */
export async function generateVisitorBadgePdf(data: VisitorPassData): Promise<Buffer> {
  const doc = createA4Document();
  const finished = bufferFromDocument(doc);
  const fonts = fontsOf(doc);
  const accent = resolveAccent(data);
  const visitor = data.visitor;

  const w = 260;
  const h = 380;
  const x = (PDF_PAGE_WIDTH - w) / 2;
  const y = PDF_MARGIN + 20;

  doc.rect(x, y, w, h).fill('#FFFFFF');
  doc.rect(x, y, w, 64).fill(accent);
  const hasLogo = drawImageSafely(doc, data.logo, x + 12, y + 12, { fit: [40, 40] });
  const headLeft = hasLogo ? x + 60 : x + 12;
  doc.font(fonts.bold).fontSize(11).fillColor('#FFFFFF');
  doc.text(data.organization.name, headLeft, y + 14, { width: x + w - headLeft - 12 });
  doc.font(fonts.bold).fontSize(9).fillColor('#E3E8F0');
  doc.text('VISITOR', headLeft, Math.max(doc.y + 2, y + 40), { width: x + w - headLeft - 12, characterSpacing: 1.5, lineBreak: false });

  const photoTop = y + 78;
  if (visitor.photo && drawImageSafely(doc, visitor.photo, x + (w - 84) / 2, photoTop, { fit: [84, 96] })) {
    doc.rect(x + (w - 84) / 2, photoTop, 84, 96).strokeColor('#C9CED6').stroke();
  } else {
    doc.rect(x + (w - 84) / 2, photoTop, 84, 96).fill('#EEF1F6');
    doc.font(fonts.regular).fontSize(8).fillColor('#4a4a4a');
    doc.text('No photo', x + (w - 84) / 2, photoTop + 44, { width: 84, align: 'center', lineBreak: false });
  }

  doc.font(fonts.bold).fontSize(14).fillColor('#1a1a1a');
  doc.text(visitor.name, x + 12, photoTop + 104, { width: w - 24, align: 'center' });
  doc.font(fonts.regular).fontSize(9).fillColor('#4a4a4a');
  doc.text(visitor.visitorId, x + 12, doc.y + 2, { width: w - 24, align: 'center' });
  doc.text(`Host: ${visitor.host}`, x + 12, doc.y + 2, { width: w - 24, align: 'center' });

  const qr = await visitorQr(data);
  const qrTop = y + h - 118;
  if (qr) drawImageSafely(doc, qr, x + (w - 76) / 2, qrTop, { fit: [76, 76] });

  doc.rect(x, y + h - 30, w, 30).fill(accent);
  doc.font(fonts.bold).fontSize(8.5).fillColor('#FFFFFF');
  doc.text(`Valid until ${visitor.validUntil}`, x, y + h - 20, { width: w, align: 'center', lineBreak: false });

  doc.rect(x, y, w, h).lineWidth(1).dash(3, { space: 2 }).strokeColor('#9AA3B2').stroke().undash();
  doc.font(fonts.regular).fontSize(7.5).fillColor('#4a4a4a');
  doc.text('Cut along the dashed line', x, y + h + 8, { width: w, align: 'center' });
  doc.end();
  return finished;
}

// ---------------------------------------------------------------------------
// ID cards (CR80: 242.6 x 153 pt)
// ---------------------------------------------------------------------------

export async function generateIdCardPdf(data: IdCardData): Promise<Buffer> {
  const doc = createCustomDocument([242.6, 153], 0);
  const finished = bufferFromDocument(doc);
  const fonts = fontsOf(doc);
  const accent = data.branding?.accentColor && /^#[0-9a-fA-F]{6}$/.test(data.branding.accentColor)
    ? data.branding.accentColor
    : DEFAULT_ACCENT;
  const W = 242.6;
  const H = 153;

  // Header band
  doc.rect(0, 0, W, 34).fill(accent);
  const hasLogo = drawImageSafely(doc, data.logo, 8, 5, { fit: [24, 24] });
  const headLeft = hasLogo ? 38 : 10;
  doc.font(fonts.bold).fontSize(8.5).fillColor('#FFFFFF');
  doc.text(data.organization.name, headLeft, 7, { width: W - headLeft - 8, lineBreak: false, ellipsis: true });
  doc.font(fonts.regular).fontSize(6.5).fillColor('#E3E8F0');
  doc.text(data.kind === 'student' ? 'STUDENT IDENTITY CARD' : 'STAFF IDENTITY CARD', headLeft, 19, {
    width: W - headLeft - 8,
    characterSpacing: 0.6,
    lineBreak: false,
  });

  // Photo box
  const showPhoto = data.layout?.showPhoto !== false;
  const photoX = 10;
  const photoY = 42;
  const photoW = 52;
  const photoH = 64;
  if (showPhoto) {
    if (!(data.photo && drawImageSafely(doc, data.photo, photoX, photoY, { fit: [photoW, photoH] }))) {
      doc.rect(photoX, photoY, photoW, photoH).fill('#EEF1F6');
      doc.font(fonts.regular).fontSize(6).fillColor('#4a4a4a');
      doc.text('Photo', photoX, photoY + photoH / 2 - 3, { width: photoW, align: 'center', lineBreak: false });
    }
    doc.rect(photoX, photoY, photoW, photoH).lineWidth(0.6).strokeColor('#C9CED6').stroke();
  }

  // Details
  const textX = showPhoto ? photoX + photoW + 8 : 10;
  const textW = W - textX - 8;
  doc.font(fonts.bold).fontSize(10).fillColor('#1a1a1a');
  doc.text(data.person.name, textX, photoY, { width: textW, lineBreak: false, ellipsis: true });

  const rows: Array<[string, string]> = [];
  if (data.layout?.showCode !== false) {
    rows.push([data.kind === 'student' ? 'Adm. No.' : 'Emp. Code', data.person.code]);
  }
  if (data.person.line2) rows.push([data.kind === 'student' ? (data.unitLabel ?? 'Class') : 'Designation', data.person.line2]);
  if (data.person.line3) rows.push([data.kind === 'student' ? 'Year' : 'Department', data.person.line3]);
  for (const detail of data.person.details ?? []) rows.push(detail);

  let y = photoY + 15;
  for (const [label, value] of rows.slice(0, 5)) {
    doc.font(fonts.regular).fontSize(6.5).fillColor('#4a4a4a').text(label, textX, y + 0.5, { width: 44, lineBreak: false });
    doc.font(fonts.bold).fontSize(7).fillColor('#1a1a1a').text(value, textX + 46, y, {
      width: textW - 46,
      lineBreak: false,
      ellipsis: true,
    });
    y += 10;
  }

  // QR (verification or card id)
  if (data.verificationUrl) {
    const qr = await buildQrPng(data.verificationUrl, 120);
    if (qr) drawImageSafely(doc, qr, W - 40, H - 58, { fit: [32, 32] });
  }

  // Footer band
  doc.rect(0, H - 20, W, 20).fill(accent);
  doc.font(fonts.regular).fontSize(6).fillColor('#FFFFFF');
  const contact = [data.organization.phone, data.organization.email].filter(Boolean).join('  ·  ');
  const footer = data.layout?.footerLine?.trim()
    || [data.person.validUntil ? `Valid: ${data.person.validUntil}` : `Issued ${data.generatedDate}`, contact]
      .filter(Boolean)
      .join('  ·  ');
  doc.text(footer, 8, H - 13.5, { width: W - 16, lineBreak: false, ellipsis: true });
  doc.end();
  return finished;
}

// ---------------------------------------------------------------------------
// Number to words (Indian system)
// ---------------------------------------------------------------------------

export function formatSalaryInWords(amount: number | string): string {
  const numeric = typeof amount === 'number'
    ? amount
    : Number.parseFloat(amount.replace(/[^0-9.]/g, ''));
  if (Number.isNaN(numeric)) {
    return 'amount as stated above';
  }
  return `${numberToWordsIndian(Math.round(numeric))} Rupees Only`;
}

function numberToWordsIndian(value: number): string {
  if (value === 0) {
    return 'Zero';
  }

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const chunkToWords = (num: number): string => {
    let n = num;
    const parts: string[] = [];
    if (n >= 100) {
      parts.push(`${ones[Math.floor(n / 100)]} Hundred`);
      n %= 100;
    }
    if (n >= 20) {
      parts.push(tens[Math.floor(n / 10)]);
      n %= 10;
    }
    if (n > 0) {
      parts.push(ones[n]);
    }
    return parts.filter(Boolean).join(' ');
  };

  const crore = Math.floor(value / 10000000);
  const lakh = Math.floor((value % 10000000) / 100000);
  const thousand = Math.floor((value % 100000) / 1000);
  const remainder = value % 1000;
  const segments: string[] = [];

  if (crore) segments.push(`${chunkToWords(crore)} Crore`);
  if (lakh) segments.push(`${chunkToWords(lakh)} Lakh`);
  if (thousand) segments.push(`${chunkToWords(thousand)} Thousand`);
  if (remainder) segments.push(chunkToWords(remainder));

  return segments.join(' ');
}

export { drawLetterhead, drawRefDateLine, drawTitle, drawVerificationFooter, drawWatermark, drawKeyValueTable };
