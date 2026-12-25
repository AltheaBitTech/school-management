import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FeePayment,
  FeePaymentMethod,
  Prisma,
  Student,
  StudentFee,
  StudentFeeStatus,
  StudentStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../audit/constants/audit.constants';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import type { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { PrismaService } from '../prisma/prisma.service';
import { FEE_ERROR_CODES } from './constants/fee.constants';
import { AssignStudentFeeBulkDto } from './dto/assign-student-fee-bulk.dto';
import { CreateStudentFeeDto } from './dto/create-student-fee.dto';
import { ListStudentFeesQueryDto } from './dto/list-student-fees-query.dto';
import { RecordFeePaymentDto } from './dto/record-fee-payment.dto';
import { FeeStructuresService } from './fee-structures.service';
import { PaymentReceiptPdfService } from './services/payment-receipt-pdf.service';
import { buildStudentClassName } from '../students/utils/student-class.util';
import { getStudentDisplayName } from '../students/utils/student-display.util';
import { FilesService } from '../files/files.service';
import { resolveTerminology } from '../common/terminology/terminology';
import { readBrandingSettings, toPdfBranding } from '../documents/utils/document-branding.util';
import {
  calculateOutstanding,
  decimalToNumber,
  deriveStudentFeeStatus,
  sumPaymentAmounts,
  toFeeDecimal,
} from './utils/fee-amount.util';
import {
  assertPaymentDateNotInFuture,
  formatFeeDate,
  parseFeeDate,
  parseOptionalFeeDate,
  todayInTimezone,
} from './utils/fee-date.util';

type StudentFeeWithRelations = StudentFee & {
  student: Pick<
    Student,
    | 'id'
    | 'studentCode'
    | 'firstName'
    | 'lastName'
    | 'displayName'
    | 'className'
    | 'studentClass'
    | 'section'
  >;
  feeStructure: { id: string; name: string };
  payments: FeePayment[];
};

const studentFeeListInclude = {
  student: {
    select: {
      id: true,
      studentCode: true,
      firstName: true,
      lastName: true,
      displayName: true,
      className: true,
      studentClass: true,
      section: true,
    },
  },
  feeStructure: {
    select: {
      id: true,
      name: true,
    },
  },
  payments: {
    orderBy: { paymentDate: 'desc' as const },
  },
} satisfies Prisma.StudentFeeInclude;

@Injectable()
export class StudentFeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly feeStructuresService: FeeStructuresService,
    private readonly auditService: AuditService,
    private readonly paymentReceiptPdfService: PaymentReceiptPdfService,
    private readonly filesService: FilesService,
  ) {}

  private async loadReceiptImage(organizationId: string, fileId: string | null | undefined): Promise<Buffer | undefined> {
    if (!fileId) {
      return undefined;
    }
    try {
      const downloaded = await this.filesService.download(organizationId, fileId);
      if (!downloaded.file.mimeType.startsWith('image/') || downloaded.buffer.length > 2 * 1024 * 1024) {
        return undefined;
      }
      return downloaded.buffer;
    } catch {
      return undefined;
    }
  }

  async assign(
    actor: AuthenticatedUser,
    dto: CreateStudentFeeDto,
    options?: { requestId?: string },
  ): Promise<StudentFeeWithRelations> {
    const student = await this.prisma.student.findFirst({
      where: {
        id: dto.studentId,
        organizationId: actor.organizationId,
        status: StudentStatus.ACTIVE,
      },
    });

    if (!student) {
      throw new NotFoundException({
        code: FEE_ERROR_CODES.STUDENT_NOT_FOUND,
        message: 'Student not found',
      });
    }

    const feeStructure = await this.feeStructuresService.assertActiveFeeStructure(
      actor.organizationId,
      dto.feeStructureId,
    );

    const alreadyAssigned = await this.prisma.studentFee.findFirst({
      where: {
        organizationId: actor.organizationId,
        studentId: student.id,
        feeStructureId: feeStructure.id,
      },
      select: { id: true },
    });
    if (alreadyAssigned) {
      throw new ConflictException({
        code: FEE_ERROR_CODES.STUDENT_FEE_ALREADY_ASSIGNED,
        message: 'This fee is already assigned to the student',
      });
    }

    const assignedAmount = dto.amount !== undefined
      ? toFeeDecimal(dto.amount)
      : feeStructure.amount;
    const dueDate = parseOptionalFeeDate(dto.dueDate, 'Due date');

    return this.createAssignment(actor, student.id, feeStructure.id, assignedAmount, dueDate, options);
  }

  /** Assigns one fee structure to every active student in a class or section, skipping students who already have it. */
  async assignBulk(
    actor: AuthenticatedUser,
    dto: AssignStudentFeeBulkDto,
    options?: { requestId?: string },
  ): Promise<{ assigned: number; skipped: number }> {
    if (!dto.sectionId && !dto.classId) {
      throw new BadRequestException({
        code: 'FEE_BULK_TARGET_REQUIRED',
        message: 'Choose a class or a section',
      });
    }
    const feeStructure = await this.feeStructuresService.assertActiveFeeStructure(
      actor.organizationId,
      dto.feeStructureId,
    );
    const students = await this.prisma.student.findMany({
      where: {
        organizationId: actor.organizationId,
        status: StudentStatus.ACTIVE,
        ...(dto.sectionId ? { sectionId: dto.sectionId } : {}),
        ...(dto.classId ? { sectionRef: { classId: dto.classId } } : {}),
      },
      select: { id: true },
    });
    const existing = await this.prisma.studentFee.findMany({
      where: {
        organizationId: actor.organizationId,
        feeStructureId: feeStructure.id,
        studentId: { in: students.map((student) => student.id) },
      },
      select: { studentId: true },
    });
    const already = new Set(existing.map((row) => row.studentId));
    const dueDate = parseOptionalFeeDate(dto.dueDate, 'Due date');
    let assigned = 0;
    for (const student of students) {
      if (already.has(student.id)) continue;
      await this.createAssignment(actor, student.id, feeStructure.id, feeStructure.amount, dueDate, options);
      assigned += 1;
    }
    return { assigned, skipped: students.length - assigned };
  }

  private async createAssignment(
    actor: AuthenticatedUser,
    studentId: string,
    feeStructureId: string,
    assignedAmount: Prisma.Decimal,
    dueDate: Date | null,
    options?: { requestId?: string },
  ): Promise<StudentFeeWithRelations> {
    const studentFee = await this.prisma.studentFee.create({
      data: {
        organizationId: actor.organizationId,
        studentId,
        feeStructureId,
        amount: assignedAmount,
        dueDate,
        status: StudentFeeStatus.PENDING,
      },
      include: studentFeeListInclude,
    });

    await this.auditService.record({
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: AUDIT_ACTIONS.STUDENT_FEE_ASSIGNED,
      entityType: AUDIT_ENTITY_TYPES.STUDENT_FEE,
      entityId: studentFee.id,
      requestId: options?.requestId,
      after: {
        studentId: studentFee.studentId,
        feeStructureId: studentFee.feeStructureId,
        assignedAmount: decimalToNumber(studentFee.amount),
        dueDate: studentFee.dueDate ? formatFeeDate(studentFee.dueDate) : null,
      },
    });

    return studentFee;
  }

  async listAssignableStudents(organizationId: string, query: PaginationQueryDto) {
    const where: Prisma.StudentWhereInput = {
      organizationId,
      status: StudentStatus.ACTIVE,
    };

    const [items, total] = await Promise.all([
      this.prisma.student.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          studentCode: true,
          firstName: true,
          lastName: true,
          displayName: true,
        },
      }),
      this.prisma.student.count({ where }),
    ]);

    return {
      data: items,
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async list(organizationId: string, query: ListStudentFeesQueryDto) {
    const where: Prisma.StudentFeeWhereInput = {
      organizationId,
      ...(query.studentId ? { studentId: query.studentId } : {}),
      ...(query.feeStructureId ? { feeStructureId: query.feeStructureId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.studentFee.findMany({
        where,
        include: studentFeeListInclude,
        orderBy: [{ createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.studentFee.count({ where }),
    ]);

    return {
      data: items.map((item) => this.toListDto(item)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async listForStudent(organizationId: string, studentId: string, query: PaginationQueryDto) {
    const where: Prisma.StudentFeeWhereInput = {
      organizationId,
      studentId,
    };

    const [items, total] = await Promise.all([
      this.prisma.studentFee.findMany({
        where,
        include: studentFeeListInclude,
        orderBy: [{ createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.studentFee.count({ where }),
    ]);

    return {
      data: items.map((item) => this.toDetailDto(item)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async findById(organizationId: string, studentFeeId: string): Promise<StudentFeeWithRelations> {
    const studentFee = await this.prisma.studentFee.findFirst({
      where: { id: studentFeeId, organizationId },
      include: studentFeeListInclude,
    });

    if (!studentFee) {
      throw new NotFoundException({
        code: FEE_ERROR_CODES.STUDENT_FEE_NOT_FOUND,
        message: 'Student fee not found',
      });
    }

    return studentFee;
  }

  async getStudentSummary(organizationId: string, studentId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, organizationId },
    });

    if (!student) {
      throw new NotFoundException({
        code: FEE_ERROR_CODES.STUDENT_NOT_FOUND,
        message: 'Student not found',
      });
    }

    const studentFees = await this.prisma.studentFee.findMany({
      where: { organizationId, studentId },
      include: {
        feeStructure: { select: { id: true, name: true } },
        payments: true,
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    let totalAssigned = 0;
    let totalPaid = 0;
    let totalOutstanding = 0;

    const fees = studentFees.map((studentFee) => {
      const paidAmount = sumPaymentAmounts(studentFee.payments);
      const outstandingAmount = calculateOutstanding(studentFee.amount, paidAmount);
      const assignedAmount = decimalToNumber(studentFee.amount);
      const paid = decimalToNumber(paidAmount);
      const outstanding = decimalToNumber(outstandingAmount);

      totalAssigned += assignedAmount;
      totalPaid += paid;
      totalOutstanding += outstanding;

      return {
        id: studentFee.id,
        feeStructureName: studentFee.feeStructure.name,
        assignedAmount,
        paidAmount: paid,
        outstandingAmount: outstanding,
        status: deriveStudentFeeStatus(studentFee.amount, paidAmount),
        dueDate: studentFee.dueDate ? formatFeeDate(studentFee.dueDate) : null,
      };
    });

    return {
      studentId: student.id,
      totalAssigned,
      totalPaid,
      totalOutstanding,
      fees,
    };
  }

  async recordPayment(
    actor: AuthenticatedUser,
    studentFeeId: string,
    dto: RecordFeePaymentDto,
    options?: { requestId?: string },
  ) {
    const paymentAmount = toFeeDecimal(dto.amount);
    const paymentDate = parseFeeDate(dto.paymentDate, 'Payment date');
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId: actor.organizationId },
      select: { timezone: true },
    });
    assertPaymentDateNotInFuture(
      formatFeeDate(paymentDate),
      todayInTimezone(settings?.timezone ?? 'UTC'),
    );

    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "StudentFee"
        WHERE id = ${studentFeeId}::uuid
          AND "organizationId" = ${actor.organizationId}::uuid
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException({
          code: FEE_ERROR_CODES.STUDENT_FEE_NOT_FOUND,
          message: 'Student fee not found',
        });
      }

      const studentFee = await tx.studentFee.findFirstOrThrow({
        where: { id: studentFeeId, organizationId: actor.organizationId },
        include: studentFeeListInclude,
      });

      if (studentFee.status === StudentFeeStatus.PAID) {
        throw new ConflictException({
          code: FEE_ERROR_CODES.STUDENT_FEE_ALREADY_PAID,
          message: 'This student fee is already fully paid',
        });
      }

      const totalPaid = sumPaymentAmounts(studentFee.payments);
      const outstanding = calculateOutstanding(studentFee.amount, totalPaid);

      if (paymentAmount.gt(outstanding)) {
        throw new BadRequestException({
          code: FEE_ERROR_CODES.PAYMENT_EXCEEDS_OUTSTANDING,
          message: 'Payment amount exceeds the outstanding balance',
        });
      }

      const payment = await tx.feePayment.create({
        data: {
          organizationId: actor.organizationId,
          studentFeeId: studentFee.id,
          amount: paymentAmount,
          paymentDate,
          paymentMethod: dto.paymentMethod as FeePaymentMethod,
          reference: dto.reference?.trim() || null,
          notes: dto.notes?.trim() || null,
          createdByUserId: actor.userId,
        },
      });

      const updatedTotalPaid = totalPaid.add(paymentAmount);
      const nextStatus = deriveStudentFeeStatus(studentFee.amount, updatedTotalPaid);

      const updatedStudentFee = await tx.studentFee.update({
        where: { id: studentFee.id },
        data: { status: nextStatus },
        include: studentFeeListInclude,
      });

      await this.auditService.record(
        {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: AUDIT_ACTIONS.FEE_PAYMENT_RECORDED,
          entityType: AUDIT_ENTITY_TYPES.FEE_PAYMENT,
          entityId: payment.id,
          requestId: options?.requestId,
          after: {
            studentFeeId: studentFee.id,
            amount: decimalToNumber(payment.amount),
            paymentDate: formatFeeDate(payment.paymentDate),
            paymentMethod: payment.paymentMethod,
            nextStatus,
          },
        },
        tx,
      );

      return {
        payment: this.toPaymentDto(payment),
        studentFee: this.toDetailDto(updatedStudentFee),
      };
    });
  }

  async downloadPaymentReceipt(
    actor: AuthenticatedUser,
    studentFeeId: string,
    paymentId: string,
    effectivePermissions: string[],
  ): Promise<{ buffer: Buffer; filename: string }> {
    const canRecordPayment = effectivePermissions.includes('fee.record_payment');
    const canDownloadSelfReceipt = effectivePermissions.includes(
      'student.self.fee.receipt.download',
    );

    if (!canRecordPayment && !canDownloadSelfReceipt) {
      throw new ForbiddenException({
        code: FEE_ERROR_CODES.FEE_RECEIPT_FORBIDDEN,
        message: 'You do not have permission to download this receipt',
      });
    }

    const studentFee = await this.prisma.studentFee.findFirst({
      where: { id: studentFeeId, organizationId: actor.organizationId },
      include: {
        student: true,
        feeStructure: { select: { id: true, name: true } },
        payments: { orderBy: { paymentDate: 'desc' } },
      },
    });

    if (!studentFee) {
      throw new NotFoundException({
        code: FEE_ERROR_CODES.STUDENT_FEE_NOT_FOUND,
        message: 'Student fee not found',
      });
    }

    if (canDownloadSelfReceipt && !canRecordPayment) {
      const linkedStudent = await this.prisma.student.findFirst({
        where: {
          organizationId: actor.organizationId,
          userId: actor.userId,
        },
        select: { id: true },
      });

      if (!linkedStudent || linkedStudent.id !== studentFee.studentId) {
        throw new ForbiddenException({
          code: FEE_ERROR_CODES.FEE_RECEIPT_FORBIDDEN,
          message: 'You do not have permission to download this receipt',
        });
      }
    }

    const payment = studentFee.payments.find((item) => item.id === paymentId);

    if (!payment) {
      throw new NotFoundException({
        code: FEE_ERROR_CODES.FEE_PAYMENT_NOT_FOUND,
        message: 'Payment not found',
      });
    }

    const paidAmount = sumPaymentAmounts(studentFee.payments);
    const outstandingAmount = calculateOutstanding(studentFee.amount, paidAmount);

    const [organization, organizationSettings] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({
        where: { id: actor.organizationId },
      }),
      this.prisma.organizationSettings.findUnique({
        where: { organizationId: actor.organizationId },
      }),
    ]);

    const brandingSettings = readBrandingSettings(organizationSettings?.documentSettings);
    const [logo, seal] = await Promise.all([
      this.loadReceiptImage(actor.organizationId, organizationSettings?.logoFileId),
      this.loadReceiptImage(actor.organizationId, brandingSettings.sealFileId),
    ]);
    const terminology = resolveTerminology(organization.institutionType, organizationSettings?.terminology);

    const buffer = await this.paymentReceiptPdfService.generate({
      organization,
      organizationSettings,
      logo,
      branding: toPdfBranding(brandingSettings, seal),
      headLabel: terminology.head,
      receiptTerms: brandingSettings.receiptTerms,
      payment: {
        id: payment.id,
        amount: decimalToNumber(payment.amount),
        paymentDate: formatFeeDate(payment.paymentDate),
        paymentMethod: payment.paymentMethod,
        reference: payment.reference,
      },
      student: {
        name: getStudentDisplayName(studentFee.student),
        studentCode: studentFee.student.studentCode,
        classLabel: buildStudentClassName(studentFee.student),
        guardianName: studentFee.student.guardianName,
      },
      feeStructureName: studentFee.feeStructure.name,
      assignedAmount: decimalToNumber(studentFee.amount),
      paidTotal: decimalToNumber(paidAmount),
      outstandingAmount: decimalToNumber(outstandingAmount),
    });

    const filename = `fee-receipt-${studentFee.student.studentCode}-${formatFeeDate(payment.paymentDate)}.pdf`;

    return { buffer, filename };
  }

  toListDto(studentFee: StudentFeeWithRelations) {
    const paidAmount = sumPaymentAmounts(studentFee.payments);
    const outstandingAmount = calculateOutstanding(studentFee.amount, paidAmount);

    return {
      id: studentFee.id,
      studentId: studentFee.studentId,
      feeStructureId: studentFee.feeStructureId,
      assignedAmount: decimalToNumber(studentFee.amount),
      paidAmount: decimalToNumber(paidAmount),
      outstandingAmount: decimalToNumber(outstandingAmount),
      dueDate: studentFee.dueDate ? formatFeeDate(studentFee.dueDate) : null,
      status: deriveStudentFeeStatus(studentFee.amount, paidAmount),
      createdAt: studentFee.createdAt.toISOString(),
      updatedAt: studentFee.updatedAt.toISOString(),
      student: {
        id: studentFee.student.id,
        studentCode: studentFee.student.studentCode,
        firstName: studentFee.student.firstName,
        lastName: studentFee.student.lastName,
        displayName: studentFee.student.displayName,
      },
      feeStructure: {
        id: studentFee.feeStructure.id,
        name: studentFee.feeStructure.name,
      },
    };
  }

  toDetailDto(studentFee: StudentFeeWithRelations) {
    return {
      ...this.toListDto(studentFee),
      payments: studentFee.payments.map((payment) => this.toPaymentDto(payment)),
    };
  }

  toPaymentDto(payment: FeePayment) {
    return {
      id: payment.id,
      amount: decimalToNumber(payment.amount),
      paymentDate: formatFeeDate(payment.paymentDate),
      paymentMethod: payment.paymentMethod,
      reference: payment.reference,
      notes: payment.notes,
      createdByUserId: payment.createdByUserId,
      createdAt: payment.createdAt.toISOString(),
    };
  }
}
