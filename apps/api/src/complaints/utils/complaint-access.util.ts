import { Prisma, UserStatus } from '@prisma/client';

/** A single role must grant both, because a session only carries one role's permissions. */
export function complaintHandlerRoleWhere(organizationId: string): Prisma.RoleWhereInput {
  return {
    organizationId,
    AND: ['complaint.view', 'complaint.update'].map((code) => ({
      rolePermissions: { some: { permission: { code } } },
    })),
  };
}

/** Users who can sign in and work on complaints assigned to them. */
export function complaintHandlerUserWhere(organizationId: string): Prisma.UserWhereInput {
  return {
    organizationId,
    status: UserStatus.ACTIVE,
    userRoles: { some: { role: complaintHandlerRoleWhere(organizationId) } },
  };
}

export type ComplaintReadScope =
  | { mode: 'organization' }
  | { mode: 'creator'; userId: string }
  | { mode: 'assignee'; staffId: string | null };

export function complaintScopeWhere(scope?: ComplaintReadScope): {
  createdByUserId?: string;
  assignedToStaffId?: string;
  id?: { in: string[] };
} {
  if (!scope || scope.mode === 'organization') {
    return {};
  }

  if (scope.mode === 'creator') {
    return { createdByUserId: scope.userId };
  }

  if (!scope.staffId) {
    return { id: { in: [] } };
  }

  return { assignedToStaffId: scope.staffId };
}

export function complaintMatchesScope(
  complaint: { createdByUserId: string; assignedToStaffId: string | null },
  scope?: ComplaintReadScope,
): boolean {
  if (!scope || scope.mode === 'organization') {
    return true;
  }

  if (scope.mode === 'creator') {
    return complaint.createdByUserId === scope.userId;
  }

  return Boolean(scope.staffId) && complaint.assignedToStaffId === scope.staffId;
}
