import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EmploymentStatus, LeaveRequestStatus, PrismaClient } from '@prisma/client';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { PermissionsService } from '../permissions/permissions.service';
import { SYSTEM_PERMISSIONS } from '../permissions/constants/system-permissions';
import { ApprovalActionsService } from '../approvals/approval-actions.service';
import { ApprovalEntityIntegrationService } from '../approvals/approval-entity-integration.service';
import { ApprovalNotificationService } from '../approvals/approval-notification.service';
import { ApprovalRequestsService } from '../approvals/approval-requests.service';
import { ApproverResolutionService } from '../approvals/approver-resolution.service';
import {
  DEFAULT_LEAVE_APPROVAL_WORKFLOW_CODE,
  MAINTENANCE_APPROVAL_WORKFLOW_CODE,
} from '../approvals/constants/approval.constants';
import {
  ensureDefaultLeaveApprovalWorkflow,
  ensureDefaultOperationalApprovalWorkflows,
} from '../approvals/utils/approval-workflow-seed.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  ORGANIZATION_ROLE_CODES,
  ORGANIZATION_ROLE_DEFINITIONS,
} from '../permissions/constants/system-roles';
import { ensureOrganizationRole } from '../roles/organization-role-seed.util';
import { LEAVE_ERROR_CODES } from './constants/leave.constants';
import { LeaveApprovalIntegrationService } from './leave-approval-integration.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmailProvider } from '../notifications/providers/email-provider.interface';
import { LeaveBalancesService } from './leave-balances.service';
import { LeaveRequestsService } from './leave-requests.service';
import { LeaveTypesService } from './leave-types.service';

const describeIfDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeIfDatabase('Leave integration', () => {
  let prisma: PrismaClient;
  let leaveTypesService: LeaveTypesService;
  let leaveBalancesService: LeaveBalancesService;
  let leaveRequestsService: LeaveRequestsService;
  let permissionsService: PermissionsService;
  let permissionsGuard: PermissionsGuard;
  let orgAId: string;
  let orgBId: string;
  let staffAId: string;
  let staffBId: string;
  let staffCId: string;
  let userAId: string;
  let approverUserId: string;
  let principalRoleId: string;
  let leaveTypeAId: string;

  beforeAll(async () => {
    prisma = new PrismaClient();
    await prisma.$connect();

    for (const permission of SYSTEM_PERMISSIONS) {
      await prisma.permission.upsert({
        where: { code: permission.code },
        update: { description: permission.description },
        create: permission,
      });
    }

    const orgA = await prisma.organization.create({
      data: { name: 'Leave School A', code: `leave-a-${Date.now()}` },
    });
    const orgB = await prisma.organization.create({
      data: { name: 'Leave School B', code: `leave-b-${Date.now()}` },
    });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const userA = await prisma.user.create({
      data: { organizationId: orgAId, email: `leave-user-a-${Date.now()}@example.com` },
    });
    userAId = userA.id;

    const approverUser = await prisma.user.create({
      data: { organizationId: orgAId, email: `leave-approver-${Date.now()}@example.com` },
    });
    approverUserId = approverUser.id;

    const staffA = await prisma.staff.create({
      data: {
        organizationId: orgAId,
        employeeCode: 'leave-staff-a',
        firstName: 'Leave',
        lastName: 'StaffA',
        userId: userAId,
      },
    });
    const staffB = await prisma.staff.create({
      data: {
        organizationId: orgBId,
        employeeCode: 'leave-staff-b',
        firstName: 'Leave',
        lastName: 'StaffB',
      },
    });
    const staffC = await prisma.staff.create({
      data: {
        organizationId: orgAId,
        employeeCode: 'leave-staff-c',
        firstName: 'Leave',
        lastName: 'StaffC',
      },
    });
    staffAId = staffA.id;
    staffBId = staffB.id;
    staffCId = staffC.id;

    for (const roleDefinition of ORGANIZATION_ROLE_DEFINITIONS) {
      await ensureOrganizationRole(prisma, orgAId, roleDefinition);
    }
    await ensureDefaultLeaveApprovalWorkflow(prisma, orgAId);

    const principalRole = await prisma.role.findFirstOrThrow({
      where: { organizationId: orgAId, code: ORGANIZATION_ROLE_CODES.PRINCIPAL },
    });
    principalRoleId = principalRole.id;
    await prisma.userRole.create({
      data: { userId: approverUserId, roleId: principalRole.id },
    });

    leaveTypesService = new LeaveTypesService(prisma as unknown as PrismaService);
    leaveBalancesService = new LeaveBalancesService(
      prisma as unknown as PrismaService,
      leaveTypesService,
    );
    const leaveApprovalIntegration = new LeaveApprovalIntegrationService();
    const approvalEntityIntegration = new ApprovalEntityIntegrationService(leaveApprovalIntegration);
    const approverResolutionService = new ApproverResolutionService();
    const approvalRequestsService = new ApprovalRequestsService(
      prisma as unknown as PrismaService,
      approverResolutionService,
    );
    const emailProvider: EmailProvider = { sendEmail: jest.fn().mockResolvedValue(undefined) };
    const notificationsService = new NotificationsService(
      prisma as unknown as PrismaService,
      emailProvider,
    );
    const approvalNotificationService = new ApprovalNotificationService(
      prisma as unknown as PrismaService,
      notificationsService,
    );
    const approvalActionsService = new ApprovalActionsService(
      prisma as unknown as PrismaService,
      approverResolutionService,
      approvalEntityIntegration,
      approvalNotificationService,
    );
    leaveRequestsService = new LeaveRequestsService(
      prisma as unknown as PrismaService,
      leaveTypesService,
      approvalRequestsService,
      approvalActionsService,
    );
    permissionsService = new PermissionsService(prisma as unknown as PrismaService);
    permissionsGuard = new PermissionsGuard(new Reflector(), permissionsService);

    const leaveTypeA = await leaveTypesService.create(orgAId, {
      name: 'Casual Leave',
      code: 'casual',
      tracksBalance: true,
      requiresReason: true,
    });
    const leaveTypeB = await leaveTypesService.create(orgBId, {
      name: 'Casual Leave',
      code: 'casual',
      tracksBalance: true,
    });
    leaveTypeAId = leaveTypeA.id;
    void leaveTypeB;
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.approvalAction.deleteMany({ where: { approvalRequest: { organizationId: { in: [orgAId, orgBId] } } } });
    await prisma.approvalRequest.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.approvalLevel.deleteMany({ where: { workflow: { organizationId: { in: [orgAId, orgBId] } } } });
    await prisma.approvalWorkflow.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.leaveRequest.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.leaveBalance.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.leaveType.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.userRole.deleteMany({ where: { user: { organizationId: { in: [orgAId, orgBId] } } } });
    await prisma.rolePermission.deleteMany({
      where: { role: { organizationId: { in: [orgAId, orgBId] } } },
    });
    await prisma.role.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.staff.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.user.deleteMany({ where: { organizationId: { in: [orgAId, orgBId] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [orgAId, orgBId] } } });
    await prisma.$disconnect();
  });

  it('creates leave types and enforces tenant isolation', async () => {
    const leaveType = await leaveTypesService.findById(orgAId, leaveTypeAId);
    expect(leaveType.code).toBe('casual');

    await expect(leaveTypesService.findById(orgBId, leaveTypeAId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('initializes leave balances with tenant-safe validation', async () => {
    const balance = await leaveBalancesService.create(orgAId, {
      staffId: staffAId,
      leaveTypeId: leaveTypeAId,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      allocatedAmount: 12,
    });

    expect(balance.organizationId).toBe(orgAId);

    await expect(
      leaveBalancesService.create(orgAId, {
        staffId: staffBId,
        leaveTypeId: leaveTypeAId,
        periodStart: '2026-01-01',
        periodEnd: '2026-12-31',
        allocatedAmount: 12,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates, approves, and consumes leave balance transactionally', async () => {
    const request = await leaveRequestsService.create(
      orgAId,
      {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-1',
        email: 'admin@example.com',
      },
      {
        staffId: staffAId,
        leaveTypeId: leaveTypeAId,
        startDate: '2026-03-01',
        endDate: '2026-03-02',
        reason: 'Personal work',
      },
      true,
    );

    expect(request.status).toBe(LeaveRequestStatus.PENDING_APPROVAL);

    const approved = await leaveRequestsService.approve(orgAId, request.id, {
      userId: approverUserId,
      organizationId: orgAId,
      sessionId: 'session-2',
      email: 'approver@example.com',
      activeRoleId: principalRoleId,
    });

    expect(approved.status).toBe(LeaveRequestStatus.APPROVED);

    const balances = await leaveBalancesService.list(orgAId, {
      page: 1,
      pageSize: 10,
      staffId: staffAId,
      leaveTypeId: leaveTypeAId,
    });
    expect(balances.data[0]?.usedAmount).toBe(2);
    expect(balances.data[0]?.availableAmount).toBe(10);
  });

  it('rejects duplicate overlapping leave and invalid transitions', async () => {
    await expect(
      leaveRequestsService.create(
        orgAId,
        {
          userId: userAId,
          organizationId: orgAId,
          sessionId: 'session-1',
          email: 'admin@example.com',
        },
        {
          staffId: staffAId,
          leaveTypeId: leaveTypeAId,
          startDate: '2026-03-01',
          endDate: '2026-03-01',
          reason: 'Overlap test',
        },
        true,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    const pending = await leaveRequestsService.create(
      orgAId,
      {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-1',
        email: 'admin@example.com',
      },
      {
        staffId: staffAId,
        leaveTypeId: leaveTypeAId,
        startDate: '2026-04-01',
        endDate: '2026-04-01',
        reason: 'Reject me',
      },
      true,
    );

    const rejected = await leaveRequestsService.reject(orgAId, pending.id, {
      userId: approverUserId,
      organizationId: orgAId,
      sessionId: 'session-2',
      email: 'approver@example.com',
      activeRoleId: principalRoleId,
    });
    expect(rejected.status).toBe(LeaveRequestStatus.REJECTED);

    await expect(
      leaveRequestsService.approve(orgAId, pending.id, {
        userId: approverUserId,
        organizationId: orgAId,
        sessionId: 'session-2',
        email: 'approver@example.com',
        activeRoleId: principalRoleId,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows only one concurrent approval to consume a shared one-day balance', async () => {
    const concurrencyType = await leaveTypesService.create(orgAId, {
      name: 'Concurrency Leave',
      code: `concurrency-${Date.now()}`,
      tracksBalance: true,
      requiresReason: true,
    });

    await leaveBalancesService.create(orgAId, {
      staffId: staffAId,
      leaveTypeId: concurrencyType.id,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      allocatedAmount: 1,
    });

    const actor = {
      userId: userAId,
      organizationId: orgAId,
      sessionId: 'session-1',
      email: 'staff@example.com',
    };
    const approver = {
      userId: approverUserId,
      organizationId: orgAId,
      sessionId: 'session-2',
      email: 'approver@example.com',
      activeRoleId: principalRoleId,
    };

    const requestA = await leaveRequestsService.create(
      orgAId,
      actor,
      {
        staffId: staffAId,
        leaveTypeId: concurrencyType.id,
        startDate: '2026-07-01',
        endDate: '2026-07-01',
        reason: 'Concurrent request A',
      },
      true,
    );

    const requestB = await leaveRequestsService.create(
      orgAId,
      actor,
      {
        staffId: staffAId,
        leaveTypeId: concurrencyType.id,
        startDate: '2026-07-02',
        endDate: '2026-07-02',
        reason: 'Concurrent request B',
      },
      true,
    );

    const results = await Promise.allSettled([
      leaveRequestsService.approve(orgAId, requestA.id, approver),
      leaveRequestsService.approve(orgAId, requestB.id, approver),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(BadRequestException);

    const refreshedA = await leaveRequestsService.findById(orgAId, requestA.id);
    const refreshedB = await leaveRequestsService.findById(orgAId, requestB.id);
    const approvedStatuses = [refreshedA.status, refreshedB.status].filter(
      (status) => status === LeaveRequestStatus.APPROVED,
    );
    const pendingStatuses = [refreshedA.status, refreshedB.status].filter(
      (status) => status === LeaveRequestStatus.PENDING_APPROVAL,
    );

    expect(approvedStatuses).toHaveLength(1);
    expect(pendingStatuses).toHaveLength(1);

    const balances = await leaveBalancesService.list(orgAId, {
      page: 1,
      pageSize: 10,
      staffId: staffAId,
      leaveTypeId: concurrencyType.id,
    });

    expect(balances.data[0]?.usedAmount).toBe(1);
    expect(balances.data[0]?.availableAmount).toBe(0);
  });

  it('blocks self-approval and insufficient balance approval', async () => {
    const balanceLimitedType = await leaveTypesService.create(orgAId, {
      name: 'Limited Leave',
      code: `limited-${Date.now()}`,
      tracksBalance: true,
      requiresReason: true,
    });

    const limitedBalance = await leaveBalancesService.create(orgAId, {
      staffId: staffAId,
      leaveTypeId: balanceLimitedType.id,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      allocatedAmount: 3,
    });

    const request = await leaveRequestsService.create(
      orgAId,
      {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-1',
        email: 'staff@example.com',
      },
      {
        staffId: staffAId,
        leaveTypeId: balanceLimitedType.id,
        startDate: '2026-05-01',
        endDate: '2026-05-03',
        reason: 'Need more than available',
      },
      true,
    );

    await expect(
      leaveRequestsService.approve(orgAId, request.id, {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-2',
        email: 'staff@example.com',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Balance consumed elsewhere after submission: approval must re-check under lock.
    await prisma.leaveBalance.update({
      where: { id: limitedBalance.id },
      data: { usedAmount: 2 },
    });

    await expect(
      leaveRequestsService.approve(orgAId, request.id, {
        userId: approverUserId,
        organizationId: orgAId,
        sessionId: 'session-2',
        email: 'approver@example.com',
        activeRoleId: principalRoleId,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: LEAVE_ERROR_CODES.INSUFFICIENT_LEAVE_BALANCE }),
    });
  });

  it('rejects submission when no balance is allocated for the leave period', async () => {
    const unallocatedType = await leaveTypesService.create(orgAId, {
      name: 'Unallocated Leave',
      code: `unallocated-${Date.now()}`,
      tracksBalance: true,
    });

    await expect(
      leaveRequestsService.create(
        orgAId,
        { userId: userAId, organizationId: orgAId, sessionId: 's', email: 'staff@example.com' },
        {
          staffId: staffAId,
          leaveTypeId: unallocatedType.id,
          startDate: '2026-11-02',
          endDate: '2026-11-02',
        },
        true,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: LEAVE_ERROR_CODES.LEAVE_BALANCE_NOT_CONFIGURED }),
    });

    // A balance for a different period does not cover the request.
    await leaveBalancesService.create(orgAId, {
      staffId: staffAId,
      leaveTypeId: unallocatedType.id,
      periodStart: '2025-01-01',
      periodEnd: '2025-12-31',
      allocatedAmount: 10,
    });

    await expect(
      leaveRequestsService.create(
        orgAId,
        { userId: userAId, organizationId: orgAId, sessionId: 's', email: 'staff@example.com' },
        {
          staffId: staffAId,
          leaveTypeId: unallocatedType.id,
          startDate: '2026-11-02',
          endDate: '2026-11-02',
        },
        true,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: LEAVE_ERROR_CODES.LEAVE_BALANCE_NOT_CONFIGURED }),
    });
  });

  it('rejects submission that exceeds the available balance', async () => {
    const smallType = await leaveTypesService.create(orgAId, {
      name: 'Small Leave',
      code: `small-${Date.now()}`,
      tracksBalance: true,
    });
    await leaveBalancesService.create(orgAId, {
      staffId: staffAId,
      leaveTypeId: smallType.id,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      allocatedAmount: 1,
    });

    await expect(
      leaveRequestsService.create(
        orgAId,
        { userId: userAId, organizationId: orgAId, sessionId: 's', email: 'staff@example.com' },
        {
          staffId: staffAId,
          leaveTypeId: smallType.id,
          startDate: '2026-11-09',
          endDate: '2026-11-11',
        },
        true,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: LEAVE_ERROR_CODES.INSUFFICIENT_LEAVE_BALANCE }),
    });
  });

  it('submits and approves leave types that do not track balance without any allocation', async () => {
    const untrackedType = await leaveTypesService.create(orgAId, {
      name: 'On Duty',
      code: `on-duty-${Date.now()}`,
      tracksBalance: false,
    });

    const request = await leaveRequestsService.create(
      orgAId,
      { userId: userAId, organizationId: orgAId, sessionId: 's', email: 'staff@example.com' },
      {
        staffId: staffAId,
        leaveTypeId: untrackedType.id,
        startDate: '2026-11-16',
        endDate: '2026-11-16',
      },
      true,
    );

    const approved = await leaveRequestsService.approve(orgAId, request.id, {
      userId: approverUserId,
      organizationId: orgAId,
      sessionId: 'session-2',
      email: 'approver@example.com',
      activeRoleId: principalRoleId,
    });
    expect(approved.status).toBe(LeaveRequestStatus.APPROVED);
  });

  it('bulk allocates balances, skips existing ones, and enforces tenant isolation', async () => {
    const bulkType = await leaveTypesService.create(orgAId, {
      name: 'Bulk Leave',
      code: `bulk-${Date.now()}`,
      tracksBalance: true,
    });
    const bulkInput = {
      leaveTypeId: bulkType.id,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      allocatedAmount: 8,
    };

    await expect(
      leaveBalancesService.bulkCreate(orgAId, { ...bulkInput, staffIds: [staffAId] }),
    ).resolves.toEqual({ created: 1, skipped: 0 });

    await expect(
      leaveBalancesService.bulkCreate(orgAId, { ...bulkInput, staffIds: [staffAId, staffCId] }),
    ).resolves.toEqual({ created: 1, skipped: 1 });

    const listed = await leaveBalancesService.list(orgAId, {
      page: 1,
      pageSize: 10,
      leaveTypeId: bulkType.id,
    });
    expect(listed.data).toHaveLength(2);
    expect(listed.data.map((row) => row.leaveTypeName)).toEqual(['Bulk Leave', 'Bulk Leave']);
    expect(listed.data.map((row) => row.staffName).sort()).toEqual([
      'Leave StaffA',
      'Leave StaffC',
    ]);

    // Tenant B staff cannot be allocated a Tenant A balance.
    await expect(
      leaveBalancesService.bulkCreate(orgAId, { ...bulkInput, staffIds: [staffAId, staffBId] }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: LEAVE_ERROR_CODES.INVALID_STAFF }),
    });

    // Tenant B cannot use Tenant A's leave type.
    await expect(
      leaveBalancesService.bulkCreate(orgBId, { ...bulkInput, staffIds: [staffBId] }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Tenant B cannot see Tenant A balances.
    const tenantBList = await leaveBalancesService.list(orgBId, {
      page: 1,
      pageSize: 10,
      leaveTypeId: bulkType.id,
    });
    expect(tenantBList.data).toHaveLength(0);

    await expect(
      leaveBalancesService.bulkCreate(orgAId, {
        ...bulkInput,
        periodStart: '2026-12-31',
        periodEnd: '2026-01-01',
        staffIds: [staffAId],
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: LEAVE_ERROR_CODES.INVALID_DATE_RANGE }),
    });
  });

  it('rejects bulk allocation for offboarded staff', async () => {
    const offboarded = await prisma.staff.create({
      data: {
        organizationId: orgAId,
        employeeCode: `leave-offboarded-${Date.now()}`,
        firstName: 'Gone',
        lastName: 'Staff',
        employmentStatus: EmploymentStatus.OFFBOARDED,
      },
    });

    await expect(
      leaveBalancesService.bulkCreate(orgAId, {
        leaveTypeId: leaveTypeAId,
        staffIds: [offboarded.id],
        periodStart: '2026-01-01',
        periodEnd: '2026-12-31',
        allocatedAmount: 5,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: LEAVE_ERROR_CODES.STAFF_NOT_ELIGIBLE }),
    });
  });

  it('migrates legacy School Admin leave approver to Principal without duplicating levels', async () => {
    const schoolAdminRole = await prisma.role.findFirstOrThrow({
      where: { organizationId: orgAId, code: ORGANIZATION_ROLE_CODES.SCHOOL_ADMIN },
    });
    await ensureDefaultOperationalApprovalWorkflows(prisma, orgAId);

    const leaveWorkflow = await prisma.approvalWorkflow.findFirstOrThrow({
      where: { organizationId: orgAId, code: DEFAULT_LEAVE_APPROVAL_WORKFLOW_CODE },
    });
    const maintenanceWorkflow = await prisma.approvalWorkflow.findFirstOrThrow({
      where: { organizationId: orgAId, code: MAINTENANCE_APPROVAL_WORKFLOW_CODE },
    });
    const maintenanceLevelBefore = await prisma.approvalLevel.findFirstOrThrow({
      where: { workflowId: maintenanceWorkflow.id, level: 1 },
    });

    await prisma.approvalLevel.update({
      where: {
        workflowId_level: { workflowId: leaveWorkflow.id, level: 1 },
      },
      data: {
        roleId: schoolAdminRole.id,
        name: 'Legacy School Admin Approval',
      },
    });

    await ensureDefaultLeaveApprovalWorkflow(prisma, orgAId);
    await ensureDefaultLeaveApprovalWorkflow(prisma, orgAId);

    const leaveLevel = await prisma.approvalLevel.findFirstOrThrow({
      where: { workflowId: leaveWorkflow.id, level: 1 },
    });
    const leaveLevels = await prisma.approvalLevel.findMany({
      where: { workflowId: leaveWorkflow.id },
    });
    const maintenanceLevelAfter = await prisma.approvalLevel.findFirstOrThrow({
      where: { workflowId: maintenanceWorkflow.id, level: 1 },
    });

    expect(leaveLevel.roleId).toBe(principalRoleId);
    expect(leaveLevels).toHaveLength(1);
    expect(maintenanceLevelAfter.roleId).toBe(maintenanceLevelBefore.roleId);
    expect(maintenanceLevelAfter.roleId).toBe(schoolAdminRole.id);
  });

  it('rejects leave approval from School Admin even with stale permissions', async () => {
    const schoolAdminRole = await prisma.role.findFirstOrThrow({
      where: { organizationId: orgAId, code: ORGANIZATION_ROLE_CODES.SCHOOL_ADMIN },
    });
    const schoolAdminUser = await prisma.user.create({
      data: { organizationId: orgAId, email: `leave-school-admin-${Date.now()}@example.com` },
    });
    await prisma.userRole.create({
      data: { userId: schoolAdminUser.id, roleId: schoolAdminRole.id },
    });

    const request = await leaveRequestsService.create(
      orgAId,
      {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-1',
        email: 'staff@example.com',
      },
      {
        staffId: staffAId,
        leaveTypeId: leaveTypeAId,
        startDate: '2026-08-01',
        endDate: '2026-08-01',
        reason: 'Principal-only approval test',
      },
      true,
    );

    await expect(
      leaveRequestsService.approve(orgAId, request.id, {
        userId: schoolAdminUser.id,
        organizationId: orgAId,
        sessionId: 'session-admin',
        email: 'school-admin@example.com',
        activeRoleId: schoolAdminRole.id,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks cross-tenant leave request reads and approvals', async () => {
    const request = await leaveRequestsService.create(
      orgAId,
      {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-1',
        email: 'admin@example.com',
      },
      {
        staffId: staffAId,
        leaveTypeId: leaveTypeAId,
        startDate: '2026-06-01',
        endDate: '2026-06-01',
        reason: 'Tenant test',
      },
      true,
    );

    await expect(leaveRequestsService.findById(orgBId, request.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    await expect(
      leaveRequestsService.approve(orgBId, request.id, {
        userId: approverUserId,
        organizationId: orgBId,
        sessionId: 'session-2',
        email: 'approver@example.com',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows self-service leave submission without manage_balances permission', async () => {
    const request = await leaveRequestsService.create(
      orgAId,
      {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-self',
        email: 'staff@example.com',
      },
      {
        staffId: staffAId,
        leaveTypeId: leaveTypeAId,
        startDate: '2026-10-01',
        endDate: '2026-10-01',
        reason: 'Self submission',
      },
      false,
    );

    expect(request.staffId).toBe(staffAId);
  });

  it('blocks leave submission for another staff without manage_balances permission', async () => {
    await expect(
      leaveRequestsService.create(
        orgAId,
        {
          userId: userAId,
          organizationId: orgAId,
          sessionId: 'session-other',
          email: 'staff@example.com',
        },
        {
          staffId: staffCId,
          leaveTypeId: leaveTypeAId,
          startDate: '2026-10-02',
          endDate: '2026-10-02',
          reason: 'Should be forbidden',
        },
        false,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows leave submission for another staff with manage_balances permission', async () => {
    await leaveBalancesService.bulkCreate(orgAId, {
      leaveTypeId: leaveTypeAId,
      staffIds: [staffCId],
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      allocatedAmount: 12,
    });

    const request = await leaveRequestsService.create(
      orgAId,
      {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-admin',
        email: 'admin@example.com',
      },
      {
        staffId: staffCId,
        leaveTypeId: leaveTypeAId,
        startDate: '2026-10-03',
        endDate: '2026-10-03',
        reason: 'Admin submission',
      },
      true,
    );

    expect(request.staffId).toBe(staffCId);
  });

  it('denies leave approve permission when leave.approve is missing', async () => {
    jest
      .spyOn(permissionsService, 'getEffectivePermissions')
      .mockResolvedValueOnce(['leave.view']);

    const request = {
      user: {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-1',
        email: 'user@example.com',
        activeRoleId: principalRoleId,
      },
    };

    jest.spyOn(Reflector.prototype, 'getAllAndOverride').mockReturnValue(['leave.approve']);

    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => () => undefined,
      getClass: () => class TestController {},
    } as unknown as ExecutionContext;

    await expect(permissionsGuard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies balance allocation when leave.manage_balances is missing', async () => {
    jest
      .spyOn(permissionsService, 'getEffectivePermissions')
      .mockResolvedValueOnce(['leave.view', 'leave.create']);
    jest
      .spyOn(Reflector.prototype, 'getAllAndOverride')
      .mockReturnValue(['leave.manage_balances']);

    const request = {
      user: {
        userId: userAId,
        organizationId: orgAId,
        sessionId: 'session-1',
        email: 'user@example.com',
        activeRoleId: principalRoleId,
      },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => () => undefined,
      getClass: () => class TestController {},
    } as unknown as ExecutionContext;

    await expect(permissionsGuard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
