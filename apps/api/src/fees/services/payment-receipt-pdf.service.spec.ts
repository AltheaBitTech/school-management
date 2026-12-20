import { spawn } from 'child_process';
import { join } from 'path';
import { FeePaymentMethod } from '@prisma/client';
import { PaymentReceiptPdfService } from './payment-receipt-pdf.service';

async function extractText(buffer: Buffer): Promise<string> {
  const helper = join(__dirname, '../../../test/extract-pdf-text.cjs');
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [helper]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(stderr))));
    child.stdin.end(buffer.toString('base64'));
  });
  return (JSON.parse(output) as { text: string }).text.replace(/\s+/g, ' ');
}

describe('PaymentReceiptPdfService', () => {
  it('prints an itemised receipt with rupee amounts, words, balance and terms', async () => {
    const service = new PaymentReceiptPdfService();
    const buffer = await service.generate({
      organization: { id: 'org', name: 'Green Valley School', code: 'GVS' } as never,
      organizationSettings: {
        documentSettings: { address: 'Plot 12', city: 'Pune', phone: '9876543210' },
      } as never,
      payment: {
        id: '9b1f4c2e-1111-4222-8333-444455556666',
        amount: 5000,
        paymentDate: '2026-12-03',
        paymentMethod: FeePaymentMethod.CASH,
        reference: null,
      },
      student: { name: 'Myra Desai', studentCode: 'ADM-002', classLabel: 'Grade 7 - A', guardianName: 'Kiran Desai' },
      feeStructureName: 'Annual Tuition Fee',
      assignedAmount: 30000,
      paidTotal: 20000,
      outstandingAmount: 10000,
      headLabel: 'Principal',
    });

    const text = await extractText(buffer);
    expect(text).toContain('FEE RECEIPT');
    expect(text).toContain('Myra Desai');
    expect(text).toContain('Kiran Desai');
    expect(text).toContain('Annual Tuition Fee');
    expect(text).toContain('₹5,000');
    expect(text).toContain('Five Thousand Rupees Only');
    expect(text).toContain('₹10,000');
    expect(text).toContain('Fees once paid are not refundable.');
    expect(text).toContain('Principal');
    expect(text).not.toMatch(/undefined|null|N\/A/);
  });
});
