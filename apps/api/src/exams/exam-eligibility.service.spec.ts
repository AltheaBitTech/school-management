import { ExamTargetType } from '@prisma/client';
import { ExamEligibilityService } from './exam-eligibility.service';

const service = new ExamEligibilityService();
const target = (targetType: ExamTargetType, ids: { classId?: string; sectionId?: string; studentId?: string }) => ({
  targetType,
  classId: ids.classId ?? null,
  sectionId: ids.sectionId ?? null,
  studentId: ids.studentId ?? null,
});

describe('ExamEligibilityService', () => {
  const student = { id: 's1', sectionId: 'sec1', classId: 'c1' };

  it('covers a student through their class, section, or an individual pick', () => {
    expect(service.isCovered(student, [target(ExamTargetType.CLASS, { classId: 'c1' })])).toBe(true);
    expect(service.isCovered(student, [target(ExamTargetType.SECTION, { sectionId: 'sec1' })])).toBe(true);
    expect(service.isCovered(student, [target(ExamTargetType.STUDENT, { studentId: 's1' })])).toBe(true);
  });

  it('does not cover students outside the targets or without a section', () => {
    expect(service.isCovered(student, [target(ExamTargetType.SECTION, { sectionId: 'sec2' })])).toBe(false);
    expect(
      service.isCovered({ id: 's2', sectionId: null, classId: null }, [target(ExamTargetType.CLASS, { classId: 'c1' })]),
    ).toBe(false);
  });

  it('builds a tenant-scoped active-student filter, or null when nothing is targeted', () => {
    expect(service.studentWhere('org', [])).toBeNull();
    expect(
      service.studentWhere('org', [
        target(ExamTargetType.CLASS, { classId: 'c1' }),
        target(ExamTargetType.STUDENT, { studentId: 's9' }),
      ]),
    ).toEqual({
      organizationId: 'org',
      status: 'ACTIVE',
      OR: [{ id: { in: ['s9'] } }, { sectionRef: { classId: { in: ['c1'] } } }],
    });
  });
});
