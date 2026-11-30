import { Injectable } from '@nestjs/common';
import { ExamTargetType, Prisma, StudentStatus } from '@prisma/client';

interface TargetRow {
  targetType: ExamTargetType;
  classId: string | null;
  sectionId: string | null;
  studentId: string | null;
}

export interface StudentPlacement {
  id: string;
  sectionId: string | null;
  classId: string | null;
}

/**
 * Who may sit an exam. Eligibility is evaluated when the student acts (not snapshotted at
 * publish), so a student moved into a targeted section mid-term sees the exam.
 */
@Injectable()
export class ExamEligibilityService {
  /** Active students covered by the given targets, or null when there are no targets. */
  studentWhere(organizationId: string, targets: TargetRow[]): Prisma.StudentWhereInput | null {
    const classIds = ids(targets, ExamTargetType.CLASS, 'classId');
    const sectionIds = ids(targets, ExamTargetType.SECTION, 'sectionId');
    const studentIds = ids(targets, ExamTargetType.STUDENT, 'studentId');
    const or: Prisma.StudentWhereInput[] = [];
    if (studentIds.length) or.push({ id: { in: studentIds } });
    if (sectionIds.length) or.push({ sectionId: { in: sectionIds } });
    if (classIds.length) or.push({ sectionRef: { classId: { in: classIds } } });
    if (or.length === 0) return null;
    return { organizationId, status: StudentStatus.ACTIVE, OR: or };
  }

  /** Exams whose targets cover this student. */
  examTargetFilter(student: StudentPlacement): Prisma.ExamWhereInput {
    const or: Prisma.ExamTargetWhereInput[] = [
      { targetType: ExamTargetType.STUDENT, studentId: student.id },
    ];
    if (student.sectionId) or.push({ targetType: ExamTargetType.SECTION, sectionId: student.sectionId });
    if (student.classId) or.push({ targetType: ExamTargetType.CLASS, classId: student.classId });
    return { targets: { some: { OR: or } } };
  }

  isCovered(student: StudentPlacement, targets: TargetRow[]): boolean {
    return targets.some(
      (target) =>
        (target.targetType === ExamTargetType.STUDENT && target.studentId === student.id) ||
        (target.targetType === ExamTargetType.SECTION && student.sectionId !== null && target.sectionId === student.sectionId) ||
        (target.targetType === ExamTargetType.CLASS && student.classId !== null && target.classId === student.classId),
    );
  }
}

function ids(targets: TargetRow[], type: ExamTargetType, key: 'classId' | 'sectionId' | 'studentId'): string[] {
  return targets
    .filter((target) => target.targetType === type)
    .map((target) => target[key])
    .filter((value): value is string => Boolean(value));
}
