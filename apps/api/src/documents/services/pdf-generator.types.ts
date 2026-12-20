export interface DocumentBranding {
  /** Hex accent colour (#RRGGBB) used for the letterhead rule, titles and card bands. */
  accentColor?: string;
  signatoryName?: string;
  signatoryDesignation?: string;
  affiliationNumber?: string;
  /** Institution seal image (PNG/JPEG). */
  seal?: Buffer;
}

export interface CommonDocumentData {
  organization: { name: string; address?: string; city?: string; phone?: string; email?: string };
  generatedDate: string;
  documentId: string;
  /** Human-readable reference such as HPS/BON/2026/0007. */
  referenceNumber?: string;
  /** Public URL encoded in the verification QR code. */
  verificationUrl?: string;
  /** Marks regenerated copies with a DUPLICATE COPY watermark. */
  duplicateCopy?: boolean;
  branding?: DocumentBranding;
  /** Institution head label from terminology (Principal, Dean, Director). */
  headLabel?: string;
  logo?: Buffer;
  heading?: string;
  body?: string;
  /** Institution-specific label for the academic unit (Class / Program / Course). */
  unitLabel?: string;
  /** Institution-specific label for the sub-unit (Section / Division / Batch). */
  subUnitLabel?: string;
}

export interface IdCardData extends CommonDocumentData {
  kind: 'student' | 'staff';
  person: {
    name: string;
    code: string;
    line2?: string;
    line3?: string;
    /** Extra labelled rows, for example [['Date of birth', '12 Mar 2012']]. */
    details?: Array<[string, string]>;
    validUntil?: string;
  };
  photo?: Buffer;
  layout?: {
    showPhoto: boolean;
    showCode: boolean;
    footerLine?: string;
  };
}

export interface BonafideData extends CommonDocumentData {
  student: {
    name: string;
    admissionNumber: string;
    rollNumber?: string;
    guardianName?: string;
    class?: string;
    section?: string;
    academicYear?: string;
  };
  purpose?: string;
}

export interface CharacterData extends CommonDocumentData {
  student: {
    name: string;
    admissionNumber: string;
    guardianName?: string;
    class?: string;
    academicYear?: string;
    conduct: string;
    attendancePercentage?: string;
  };
  purpose?: string;
}

export interface ExperienceData extends CommonDocumentData {
  staff: {
    name: string;
    designation: string;
    department: string;
    joiningDate: string;
    leavingDate?: string;
    tenure?: string;
    employeeCode: string;
  };
  relievingReason?: string;
}

export interface SalaryData extends CommonDocumentData {
  staff: {
    name: string;
    designation: string;
    department: string;
    employeeCode: string;
    monthlySalary: string;
    salaryAmount?: number;
    annualAmount?: string;
    salaryMonth: string;
    joiningDate?: string;
  };
  purpose?: string;
}

export interface VisitorPassData extends CommonDocumentData {
  visitor: {
    name: string;
    mobile: string;
    organization?: string;
    purpose: string;
    host: string;
    checkInTime: string;
    validUntil: string;
    visitorId: string;
    vehicleNumber?: string;
    photo?: Buffer;
    /** Payload encoded in the visitor QR code (same as the on-screen pass). */
    qrPayload?: string;
  };
}
