/**
 * "How do I use CampusOps" pages, indexed for every organization (organizationId = null).
 * A page is only retrieved for users whose active role holds `requiredPermission`.
 * Keep wording institution-neutral: the assistant maps it to the organization's terminology.
 * Edit freely; the reindex cron picks up changed pages by content hash.
 */
export interface ProductHelpPage {
  slug: string;
  title: string;
  requiredPermission: string | null;
  body: string;
}

export const PRODUCT_HELP_PAGES: ProductHelpPage[] = [
  {
    slug: 'help/assistant',
    title: 'Using the AI assistant',
    requiredPermission: 'assistant.use',
    body: `The assistant answers questions using notices, policy documents uploaded by your administrators, and your own records.
It only sees what your current role is allowed to see. If you switch role, start a new conversation.
The assistant cannot change anything: it will tell you which screen to use for actions such as applying for leave or raising a complaint.
Answers can be wrong. Check important details on the linked notice or screen.`,
  },
  {
    slug: 'help/staff-leave',
    title: 'Applying for leave and checking your balance',
    requiredPermission: 'staff.self.leave.view',
    body: `Open My leave (Staff self-service > Leave) to see your leave balances by leave type and the status of every request.
To apply, choose New leave request, pick the leave type, the dates, and give a reason. You can attach a supporting file.
A request goes through the approval workflow configured by your administrators. You are notified when it is approved or rejected.
Rejected or cancelled requests do not reduce your balance.`,
  },
  {
    slug: 'help/staff-attendance',
    title: 'Your attendance',
    requiredPermission: 'staff.self.attendance.view',
    body: `Staff attendance is recorded by scanning the attendance QR code (Attendance > Scan) or by an administrator.
Open your staff dashboard to see your attendance history for a date range. If a record is wrong, ask your administrator to correct it.`,
  },
  {
    slug: 'help/leave-approvals',
    title: 'Reviewing leave requests',
    requiredPermission: 'leave.view',
    body: `Leave > Requests lists leave requests for the organization, filterable by status and leave type.
Approvers act on requests from the Approvals screen, which follows the configured multi-level workflow. Approving a request deducts the staff member's balance.
Leave types and balances are managed under Leave > Types and Leave > Balances by users with permission to configure them.`,
  },
  {
    slug: 'help/complaints',
    title: 'Complaints',
    requiredPermission: 'complaint.view',
    body: `Raise a complaint from Complaints > New complaint with a title, category, priority, location and description. You can attach photos.
You can follow the status of complaints you raised. Staff assigned to a complaint see the complaints assigned to them and can update them.
Administrators can assign complaints to staff and close them.`,
  },
  {
    slug: 'help/notices',
    title: 'Notices and circulars',
    requiredPermission: 'notice.view',
    body: `Notices lists the published notices meant for you, newest first. Open a notice to read it and its attachments; some notices ask you to acknowledge them.
Users who can create notices draft them under Notices > New, choose the audience (everyone, staff, a department, students or parents), and publish now or schedule them.`,
  },
  {
    slug: 'help/visitors',
    title: 'Visitor management',
    requiredPermission: 'visitor.view',
    body: `Visitors shows who checked in, filterable by date and status. Reception registers a visitor under Visitors > New, records the host staff member, and can print a visitor pass.
Check a visitor out from the visitor's page when they leave.`,
  },
  {
    slug: 'help/student-fees',
    title: 'Your fees',
    requiredPermission: 'student.self.fee.view',
    body: `My fees (Student portal > Fees) lists your fee dues, amounts paid, and the payment history. Download a receipt for any recorded payment from the same screen.
Payments are recorded by the accounts office. Contact them if a payment you made is missing.`,
  },
  {
    slug: 'help/parent-portal',
    title: 'Parent portal',
    requiredPermission: 'parent.portal.view',
    body: `The parent portal lists the students linked to your account, with their class, section and transport details.
If a child is missing, ask the administration office to link them to your account.`,
  },
];
