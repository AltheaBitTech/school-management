import { spawn } from 'child_process';
import { join } from 'path';
import {
  generateBonafidePdf,
  generateCharacterCertificatePdf,
  generateExperienceLetterPdf,
  generateIdCardPdf,
  generateSalaryCertificatePdf,
  generateVisitorBadgePdf,
  generateVisitorPassPdf,
} from './pdf-generator.service';
import { formatCurrencyInr } from '../utils/document-format.util';
import { hasUnicodeFonts } from '../../common/pdf/pdf-fonts';

/**
 * pdf-parse loads pdfjs through a dynamic import that Jest's VM cannot run, so
 * extraction happens in a plain Node child process.
 */
async function extract(buffer: Buffer): Promise<{ text: string; pages: number }> {
  const helper = join(__dirname, '../../../test/extract-pdf-text.cjs');
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [helper], { cwd: process.cwd() });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(stderr || `exit ${code}`))));
    child.stdin.end(buffer.toString('base64'));
  });
  const parsed = JSON.parse(output) as { text: string; pages: number };
  return { text: parsed.text.replace(/\s+/g, ' '), pages: parsed.pages };
}

function expectCleanText(text: string): void {
  expect(text).not.toMatch(/\bN\/A\b/);
  expect(text).not.toMatch(/for For/);
  expect(text).not.toMatch(/undefined|null/);
}

describe('pdf-generator.service', () => {
  const common = {
    organization: {
      name: 'Green Valley School',
      address: 'Plot 12, Baner Road',
      city: 'Pune',
      phone: '9876543210',
      email: 'office@greenvalley.example',
    },
    generatedDate: '29 September 2026',
    documentId: 'AB12CD34',
    referenceNumber: 'GVS/BON/2026/0007',
    verificationUrl: 'http://localhost:3000/verify/0123456789abcdef01234567',
    headLabel: 'Principal',
    unitLabel: 'Class',
    subUnitLabel: 'Section',
    branding: { signatoryName: 'Meera Joshi' },
  };

  it('embeds a Unicode font so the rupee sign can be printed', () => {
    expect(hasUnicodeFonts()).toBe(true);
    expect(formatCurrencyInr(45000)).toBe('₹45,000');
  });

  it('prints a bonafide certificate with letterhead, reference, bold facts and one page', async () => {
    const buffer = await generateBonafidePdf({
      ...common,
      student: {
        name: 'Anita Desai',
        admissionNumber: 'ADM-001',
        rollNumber: '14',
        guardianName: 'Rakesh Desai',
        class: 'Grade 8',
        section: 'A',
        academicYear: '2026-2027',
      },
      purpose: 'scholarship application',
    });
    expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
    const { text, pages } = await extract(buffer);
    expect(pages).toBe(1);
    expect(text).toContain('Green Valley School');
    expect(text).toContain('Ref: GVS/BON/2026/0007');
    expect(text).toContain('Date: 29 September 2026');
    expect(text).toContain('BONAFIDE CERTIFICATE');
    expect(text).toContain('Anita Desai');
    expect(text).toContain('Rakesh Desai');
    expect(text).toContain('Roll No. 14');
    expect(text).toContain('Grade 8, Section A');
    expect(text).not.toContain('Class Grade');
    expect(text).toContain('for the purpose of scholarship application');
    expect(text).toContain('Meera Joshi');
    expect(text).toContain('Principal');
    expect(text).toContain(common.verificationUrl);
    expectCleanText(text);
  });

  it('omits the purpose clause when no purpose is given', async () => {
    const buffer = await generateCharacterCertificatePdf({
      ...common,
      student: { name: 'Test Student', admissionNumber: 'ADM-002', guardianName: 'Parent Name', class: 'Class 9 - Section A', conduct: 'Excellent', attendancePercentage: '94%' },
    });
    const { text, pages } = await extract(buffer);
    expect(pages).toBe(1);
    expect(text).toContain('CHARACTER CERTIFICATE');
    expect(text).toContain('excellent character and conduct');
    expect(text).toContain('child of Parent Name');
    expect(text).toContain('of Class 9 - Section A');
    expect(text).not.toContain('Class Class');
    expect(text).not.toContain('son / daughter');
    expect(text).toContain('94%');
    expect(text).toContain('for official purposes');
    expectCleanText(text);
  });

  it('prints experience tenure and the leaving reason only when supplied', async () => {
    const buffer = await generateExperienceLetterPdf({
      ...common,
      staff: {
        name: 'Test Staff',
        designation: 'Teacher',
        department: 'Science',
        joiningDate: '1 April 2022',
        leavingDate: '30 November 2026',
        tenure: '4 years 7 months',
        employeeCode: 'emp-001',
      },
      relievingReason: 'Personal reasons',
    });
    const { text, pages } = await extract(buffer);
    expect(pages).toBe(1);
    expect(text).toContain('EXPERIENCE CERTIFICATE');
    expect(text).toContain('from 1 April 2022 to 30 November 2026');
    expect(text).toContain('4 years 7 months');
    expect(text).toContain('Reason for leaving: Personal reasons');
    expectCleanText(text);
  });

  it('prints the rupee sign, amount in words and annual total on the salary certificate', async () => {
    const buffer = await generateSalaryCertificatePdf({
      ...common,
      staff: {
        name: 'Test Staff',
        designation: 'Teacher',
        department: 'Science',
        employeeCode: 'emp-001',
        monthlySalary: formatCurrencyInr(45000),
        salaryAmount: 45000,
        annualAmount: formatCurrencyInr(540000),
        salaryMonth: 'September 2026',
        joiningDate: '1 April 2022',
      },
      purpose: 'bank loan',
    });
    const { text, pages } = await extract(buffer);
    expect(pages).toBe(1);
    expect(text).toContain('₹45,000');
    expect(text).toContain('₹5,40,000');
    expect(text).toContain('Forty Five Thousand Rupees Only');
    expect(text).toContain('since 1 April 2022');
    expect(text).toContain('for the purpose of bank loan');
    expect(text).not.toContain("'45,000");
    expectCleanText(text);
  });

  it('marks regenerated copies as duplicates', async () => {
    const buffer = await generateBonafidePdf({
      ...common,
      duplicateCopy: true,
      student: { name: 'Anita Desai', admissionNumber: 'ADM-001' },
    });
    const { text } = await extract(buffer);
    expect(text).toContain('DUPLICATE COPY');
  });

  it('renders an admin-edited body with bold markers', async () => {
    const buffer = await generateBonafidePdf({
      ...common,
      body: 'Custom wording for **Anita Desai** only.',
      student: { name: 'Anita Desai', admissionNumber: 'ADM-001' },
    });
    const { text } = await extract(buffer);
    expect(text).toContain('Custom wording for Anita Desai only.');
    expect(text).not.toContain('**');
  });

  it('prints a visitor pass with host, validity and no app chrome', async () => {
    const buffer = await generateVisitorPassPdf({
      ...common,
      visitor: {
        name: 'Guest Parent',
        mobile: '+919876543210',
        purpose: 'PTM',
        host: 'Rajesh Kumar',
        checkInTime: '29 Sep 2026, 10:00 am',
        validUntil: '29 Sep 2026, 06:00 pm',
        visitorId: 'VIS-001',
        vehicleNumber: 'MH 12 XY 7890',
      },
    });
    const { text, pages } = await extract(buffer);
    expect(pages).toBe(1);
    expect(text.replace(/ /g, '')).toContain('VISITORPASS');
    expect(text).toContain('Guest Parent');
    expect(text).toContain('Rajesh Kumar');
    expect(text).toContain('MH 12 XY 7890');
    expect(text).toContain('Valid until 29 Sep 2026, 06:00 pm');
    expect(text).not.toContain('Print visitor badge');
    expectCleanText(text);
  });

  it('prints a visitor badge with a cut guide', async () => {
    const buffer = await generateVisitorBadgePdf({
      ...common,
      visitor: {
        name: 'Guest Parent',
        mobile: '+919876543210',
        purpose: 'PTM',
        host: 'Rajesh Kumar',
        checkInTime: '29 Sep 2026, 10:00 am',
        validUntil: '29 Sep 2026, 06:00 pm',
        visitorId: 'VIS-001',
      },
    });
    const { text, pages } = await extract(buffer);
    expect(pages).toBe(1);
    expect(text.replace(/ /g, '')).toContain('VISITOR');
    expect(text).toContain('Guest Parent');
    expect(text).toContain('Cut along the dashed line');
  });

  it('prints labelled ID card fields', async () => {
    const buffer = await generateIdCardPdf({
      ...common,
      kind: 'student',
      person: {
        name: 'Anita Desai',
        code: 'ADM-001',
        line2: 'Grade 8 - A',
        line3: '2026-2027',
        details: [['Roll No.', '14']],
        validUntil: '2026-2027',
      },
    });
    const { text, pages } = await extract(buffer);
    expect(pages).toBe(1);
    expect(text).toContain('STUDENT IDENTITY CARD');
    expect(text).toContain('Anita Desai');
    expect(text).toContain('ADM-001');
    expect(text).toContain('Roll No.');
    expect(text).toContain('Valid: 2026-2027');
  });
});
