import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { FeePaymentMethod, Organization, OrganizationSettings } from '@prisma/client';
import {
  buildOrganizationBlock,
  formatCurrencyInr,
  formatDocumentDate,
  shortDocumentReference,
} from '../../documents/utils/document-format.util';
import {
  bufferFromDocument,
  createA4Document,
  drawAmountTable,
  drawKeyValueTable,
  drawLetterhead,
  drawRefDateLine,
  drawSignatureRow,
  drawTitle,
  drawVerificationFooter,
  fontsOf,
  writeRichParagraph,
  PDF_CONTENT_WIDTH,
  PDF_MARGIN,
} from '../../documents/services/pdf-layout.util';
import { formatSalaryInWords } from '../../documents/services/pdf-generator.service';
import type { DocumentBranding } from '../../documents/services/pdf-generator.types';
import { DEFAULT_RECEIPT_TERMS } from '../../documents/utils/document-branding.util';
import { formatFeePaymentMethodLabel } from '../utils/fee-payment-label.util';

export interface PaymentReceiptPdfInput {
  organization: Organization;
  organizationSettings: OrganizationSettings | null;
  payment: {
    id: string;
    amount: number;
    paymentDate: string;
    paymentMethod: FeePaymentMethod;
    reference?: string | null;
  };
  student: {
    name: string;
    studentCode: string;
    classLabel?: string | null;
    guardianName?: string | null;
  };
  feeStructureName: string;
  assignedAmount: number;
  paidTotal: number;
  outstandingAmount: number;
  logo?: Buffer;
  branding?: DocumentBranding;
  headLabel?: string;
  receiptTerms?: string;
}

@Injectable()
export class PaymentReceiptPdfService {
  private readonly logger = new Logger(PaymentReceiptPdfService.name);

  async generate(input: PaymentReceiptPdfInput): Promise<Buffer> {
    try {
      return await this.render(input);
    } catch (error: unknown) {
      if (error instanceof InternalServerErrorException) {
        throw error;
      }
      this.logger.error(
        'PDF generation failed',
        error instanceof Error ? error.stack : undefined,
      );
      throw new InternalServerErrorException({
        code: 'PDF_GENERATION_FAILED',
        message: 'The PDF could not be generated',
      });
    }
  }

  private async render(input: PaymentReceiptPdfInput): Promise<Buffer> {
    const doc = createA4Document();
    const finished = bufferFromDocument(doc);
    const fonts = fontsOf(doc);
    const orgBlock = buildOrganizationBlock(input.organization, input.organizationSettings);

    const generatedDate = formatDocumentDate(new Date());
    const receiptRef = shortDocumentReference(input.payment.id);
    const paymentDate = formatDocumentDate(new Date(`${input.payment.paymentDate}T00:00:00`));
    const common = {
      organization: orgBlock,
      generatedDate,
      documentId: receiptRef,
      referenceNumber: `RCPT/${receiptRef}`,
      logo: input.logo,
      branding: input.branding,
      headLabel: input.headLabel,
    };

    drawLetterhead(doc, common);
    drawRefDateLine(doc, { ...common, generatedDate: paymentDate });
    drawTitle(doc, 'Fee Receipt', common);

    drawKeyValueTable(doc, [
      { label: 'Receipt No.', value: receiptRef },
      { label: 'Student name', value: input.student.name },
      { label: 'Admission No.', value: input.student.studentCode },
      { label: 'Class', value: input.student.classLabel?.trim() || '—' },
      ...(input.student.guardianName?.trim()
        ? [{ label: 'Guardian', value: input.student.guardianName.trim() }]
        : []),
      { label: 'Payment date', value: paymentDate },
      { label: 'Payment mode', value: formatFeePaymentMethodLabel(input.payment.paymentMethod) },
      ...(input.payment.reference?.trim()
        ? [{ label: 'Transaction reference', value: input.payment.reference.trim() }]
        : []),
    ]);

    drawAmountTable(doc, [
      { label: input.feeStructureName, amount: formatCurrencyInr(input.payment.amount) },
      { label: 'Total received with this payment', amount: formatCurrencyInr(input.payment.amount), emphasis: true },
    ]);

    writeRichParagraph(doc, [
      'Amount received in words: ',
      { text: formatSalaryInWords(input.payment.amount), bold: true },
      '.',
    ]);

    drawAmountTable(
      doc,
      [
        { label: 'Fee assigned', amount: formatCurrencyInr(input.assignedAmount) },
        { label: 'Paid to date (including this payment)', amount: formatCurrencyInr(input.paidTotal) },
        { label: 'Balance outstanding', amount: formatCurrencyInr(input.outstandingAmount), emphasis: true },
      ],
      ['Fee summary', 'Amount'],
    );

    doc.font(fonts.italic).fontSize(8.5).fillColor('#4a4a4a');
    doc.text(input.receiptTerms?.trim() || DEFAULT_RECEIPT_TERMS, PDF_MARGIN, doc.y + 2, {
      width: PDF_CONTENT_WIDTH,
    });
    doc.fillColor('#1a1a1a');

    drawSignatureRow(doc, common);
    await drawVerificationFooter(doc, common);

    doc.end();
    return finished;
  }
}
