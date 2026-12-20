import { DocumentOwnerType, DocumentType } from '@prisma/client';

export const DOCUMENT_ERROR_CODES = {
  DOCUMENT_NOT_FOUND: 'DOCUMENT_NOT_FOUND',
  DOCUMENT_TEMPLATE_NOT_FOUND: 'DOCUMENT_TEMPLATE_NOT_FOUND',
  DOCUMENT_TYPE_NOT_SUPPORTED: 'DOCUMENT_TYPE_NOT_SUPPORTED',
  DOCUMENT_GENERATION_FAILED: 'DOCUMENT_GENERATION_FAILED',
  DOCUMENT_FILE_NOT_FOUND: 'DOCUMENT_FILE_NOT_FOUND',
  INVALID_TEMPLATE_CONTENT: 'INVALID_TEMPLATE_CONTENT',
  DOCUMENT_OWNER_INVALID: 'DOCUMENT_OWNER_INVALID',
  DOCUMENT_CONTEXT_INVALID: 'DOCUMENT_CONTEXT_INVALID',
  DOCUMENT_ALREADY_GENERATED: 'DOCUMENT_ALREADY_GENERATED',
  DOCUMENT_REGENERATE_FORBIDDEN: 'DOCUMENT_REGENERATE_FORBIDDEN',
} as const;

export interface DocumentTemplateDefinition {
  name: string;
  content: string;
  version: number;
}

function templateContent(documentType: DocumentType, title: string): string {
  return JSON.stringify({
    documentType,
    title,
    instructions: 'Rendered by CampusOps PDF generator.',
  });
}

/**
 * Editable default bodies. `{{variable}}` placeholders are filled at generation
 * and `**text**` prints in bold. An empty body makes the generator use its
 * built-in structured layout (used for salary certificates, which include a table).
 */
export const DEFAULT_TEMPLATE_BODIES: Partial<Record<DocumentType, string>> = {
  [DocumentType.BONAFIDE_CERTIFICATE]: [
    'TO WHOMSOEVER IT MAY CONCERN',
    'This is to certify that **{{student.name}}**, bearing Admission No. **{{student.admissionNumber}}**, is a bonafide student of **{{organization.name}}**{{student.classLine}} for the academic year **{{student.academicYear}}**.',
    'This certificate is issued on {{generated.date}} at the request of the student for official purposes. We wish the student every success in future endeavours.',
  ].join('\n\n'),
  [DocumentType.CHARACTER_CERTIFICATE]: [
    'TO WHOMSOEVER IT MAY CONCERN',
    'This is to certify that **{{student.name}}**, Admission No. **{{student.admissionNumber}}**{{student.classLine}}, has been a student of **{{organization.name}}** and has demonstrated good character and conduct.',
    'This certificate is issued on {{generated.date}} for official purposes. We wish the student success in all future endeavours.',
  ].join('\n\n'),
  [DocumentType.EXPERIENCE_LETTER]: [
    'TO WHOMSOEVER IT MAY CONCERN',
    'This is to certify that **{{staff.name}}** (Employee Code: **{{staff.employeeCode}}**) has been employed with **{{organization.name}}** as **{{staff.designation}}** in the {{staff.department}} department since **{{staff.joiningDate}}**.',
    'During this tenure, {{staff.name}} performed the assigned duties with diligence and maintained professional conduct.',
    'This certificate is issued on {{generated.date}} at the request of the employee for official purposes. We wish the employee every success in future endeavours.',
  ].join('\n\n'),
};

function editableTemplateContent(documentType: DocumentType, title: string): string {
  const body = DEFAULT_TEMPLATE_BODIES[documentType];
  if (!body) {
    return templateContent(documentType, title);
  }
  return JSON.stringify({ documentType, title, body });
}

export const DOCUMENT_TEMPLATE_DEFINITIONS: Record<DocumentType, DocumentTemplateDefinition> = {
  [DocumentType.BONAFIDE_CERTIFICATE]: {
    name: 'Bonafide Certificate',
    content: editableTemplateContent(DocumentType.BONAFIDE_CERTIFICATE, 'Bonafide Certificate'),
    version: 3,
  },
  [DocumentType.CHARACTER_CERTIFICATE]: {
    name: 'Character Certificate',
    content: editableTemplateContent(DocumentType.CHARACTER_CERTIFICATE, 'Character Certificate'),
    version: 2,
  },
  [DocumentType.EXPERIENCE_LETTER]: {
    name: 'Experience Letter',
    content: editableTemplateContent(DocumentType.EXPERIENCE_LETTER, 'Experience Letter'),
    version: 2,
  },
  [DocumentType.SALARY_CERTIFICATE]: {
    name: 'Salary Certificate',
    content: templateContent(DocumentType.SALARY_CERTIFICATE, 'Salary Certificate'),
    version: 2,
  },
  [DocumentType.VISITOR_PASS]: {
    name: 'Visitor Pass',
    content: templateContent(DocumentType.VISITOR_PASS, 'Visitor Pass'),
    version: 1,
  },
  [DocumentType.STUDENT_ID_CARD]: {
    name: 'Student ID Card',
    content: templateContent(DocumentType.STUDENT_ID_CARD, 'Student ID Card'),
    version: 1,
  },
  [DocumentType.STAFF_ID_CARD]: {
    name: 'Staff ID Card',
    content: templateContent(DocumentType.STAFF_ID_CARD, 'Staff ID Card'),
    version: 1,
  },
};

/** @deprecated Use DOCUMENT_TEMPLATE_DEFINITIONS.BONAFIDE_CERTIFICATE */
export const BONAFIDE_TEMPLATE_DEFINITION = DOCUMENT_TEMPLATE_DEFINITIONS.BONAFIDE_CERTIFICATE;

export const ALLOWED_TEMPLATE_VARIABLES = [
  'student.name',
  'student.admissionNumber',
  'student.class',
  'student.classLine',
  'student.rollNumber',
  'student.guardianName',
  'student.academicYear',
  'organization.name',
  'organization.code',
  'generated.date',
  'staff.name',
  'staff.employeeCode',
  'staff.designation',
  'staff.department',
  'staff.joiningDate',
  'salary.amount',
  'salary.amountWords',
  'salary.annualAmount',
  'purpose',
  'purpose.clause',
  'employment.period',
  'employment.tenure',
] as const;

export function resolveDocumentOwnerType(documentType: DocumentType): DocumentOwnerType {
  switch (documentType) {
    case DocumentType.BONAFIDE_CERTIFICATE:
    case DocumentType.CHARACTER_CERTIFICATE:
    case DocumentType.STUDENT_ID_CARD:
      return DocumentOwnerType.STUDENT;
    case DocumentType.EXPERIENCE_LETTER:
    case DocumentType.SALARY_CERTIFICATE:
    case DocumentType.STAFF_ID_CARD:
      return DocumentOwnerType.STAFF;
    case DocumentType.VISITOR_PASS:
      return DocumentOwnerType.VISITOR;
    default:
      throw new Error(`Unsupported document type: ${String(documentType)}`);
  }
}

export function documentTypeFileSlug(documentType: DocumentType): string {
  switch (documentType) {
    case DocumentType.BONAFIDE_CERTIFICATE:
      return 'bonafide';
    case DocumentType.CHARACTER_CERTIFICATE:
      return 'character';
    case DocumentType.EXPERIENCE_LETTER:
      return 'experience';
    case DocumentType.SALARY_CERTIFICATE:
      return 'salary';
    case DocumentType.VISITOR_PASS:
      return 'visitor-pass';
    case DocumentType.STUDENT_ID_CARD:
      return 'student-id';
    case DocumentType.STAFF_ID_CARD:
      return 'staff-id';
    default:
      return 'document';
  }
}
