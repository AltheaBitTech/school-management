import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LeaveBalancesPage from '@/app/(app)/leave/balances/page';
import { ApiError } from '@/lib/api/client';

const permissions = { current: ['leave.view', 'leave.manage_balances'] };
const showSuccess = vi.fn();

vi.mock('@/components/providers/AuthSessionProvider', () => {
  const session = () => ({
    isReady: true,
    user: {
      id: 'admin-1',
      permissions: permissions.current,
      role: { code: 'SCHOOL_ADMIN', name: 'School Admin' },
    },
  });
  return { useAuthSession: session, useOptionalAuthSession: session };
});

vi.mock('@/components/providers/AppSnackbarProvider', () => ({
  useAppSnackbar: () => ({ showSuccess, showError: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/lib/leave/leave-client', () => ({
  listLeaveBalances: vi.fn(),
  listLeaveTypes: vi.fn(),
  bulkCreateLeaveBalances: vi.fn(),
}));

vi.mock('@/lib/staff/staff-client', () => ({
  listStaff: vi.fn(),
}));

import {
  bulkCreateLeaveBalances,
  listLeaveBalances,
  listLeaveTypes,
} from '@/lib/leave/leave-client';
import { listStaff } from '@/lib/staff/staff-client';

const meta = (total: number) => ({
  page: 1,
  pageSize: 25,
  total,
  totalPages: total === 0 ? 0 : 1,
});

describe('LeaveBalancesPage', () => {
  beforeEach(() => {
    permissions.current = ['leave.view', 'leave.manage_balances'];
    showSuccess.mockReset();
    vi.mocked(listLeaveBalances).mockReset();
    vi.mocked(bulkCreateLeaveBalances).mockReset();
    vi.mocked(listLeaveTypes).mockResolvedValue({
      data: [
        {
          id: 'type-1',
          organizationId: 'org-1',
          name: 'Casual Leave',
          code: 'casual',
          tracksBalance: true,
          allowsHalfDay: false,
          requiresReason: false,
          requiresAttachment: false,
          active: true,
          createdAt: '',
          updatedAt: '',
        },
      ],
      meta: meta(1),
    });
    vi.mocked(listStaff).mockResolvedValue({
      data: [
        {
          id: 'staff-1',
          organizationId: 'org-1',
          employeeCode: 'EMP-001',
          firstName: 'Anita',
          lastName: 'Desai',
          employmentStatus: 'ACTIVE',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'staff-2',
          organizationId: 'org-1',
          employeeCode: 'EMP-002',
          firstName: 'Gone',
          lastName: 'Away',
          employmentStatus: 'OFFBOARDED',
          createdAt: '',
          updatedAt: '',
        },
      ],
      meta: meta(2),
    });
  });

  it('renders allocated balances with names instead of ids', async () => {
    vi.mocked(listLeaveBalances).mockResolvedValue({
      data: [
        {
          id: 'bal-1',
          organizationId: 'org-1',
          staffId: 'staff-1',
          staffName: 'Anita Desai',
          employeeCode: 'EMP-001',
          leaveTypeId: 'type-1',
          leaveTypeName: 'Casual Leave',
          periodStart: '2026-01-01',
          periodEnd: '2026-12-31',
          openingBalance: 0,
          allocatedAmount: 12,
          usedAmount: 2,
          pendingAmount: 0,
          adjustmentAmount: 0,
          availableAmount: 10,
          createdAt: '',
          updatedAt: '',
        },
      ],
      meta: meta(1),
    });

    render(<LeaveBalancesPage />);

    await waitFor(() => {
      expect(screen.getByText('Anita Desai (EMP-001)')).toBeInTheDocument();
    });
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.queryByText('staff-1')).not.toBeInTheDocument();
  });

  it('shows an empty state explaining why balances matter', async () => {
    vi.mocked(listLeaveBalances).mockResolvedValue({ data: [], meta: meta(0) });
    render(<LeaveBalancesPage />);

    await waitFor(() => {
      expect(screen.getByText(/No leave balances allocated yet/i)).toBeInTheDocument();
    });
  });

  it('shows a forbidden state on 403 responses', async () => {
    vi.mocked(listLeaveBalances).mockRejectedValue(new ApiError('Forbidden', 403));
    render(<LeaveBalancesPage />);

    await waitFor(() => {
      expect(screen.getByText('Access denied')).toBeInTheDocument();
    });
  });

  it('hides the allocation form without leave.manage_balances', async () => {
    permissions.current = ['leave.view'];
    vi.mocked(listLeaveBalances).mockResolvedValue({ data: [], meta: meta(0) });
    render(<LeaveBalancesPage />);

    await waitFor(() => {
      expect(screen.getByText(/No leave balances allocated yet/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Allocate leave' })).not.toBeInTheDocument();
  });

  it('validates required fields before allocating', async () => {
    vi.mocked(listLeaveBalances).mockResolvedValue({ data: [], meta: meta(0) });
    render(<LeaveBalancesPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Allocate leave' }));

    expect(await screen.findByText('Select a leave type')).toBeInTheDocument();
    expect(
      screen.getByText('Select at least one staff member, or choose all staff'),
    ).toBeInTheDocument();
    expect(screen.getByText('Allocated days is required')).toBeInTheDocument();
    expect(bulkCreateLeaveBalances).not.toHaveBeenCalled();
  });

  it('allocates to all active staff, excluding offboarded staff', async () => {
    vi.mocked(listLeaveBalances).mockResolvedValue({ data: [], meta: meta(0) });
    vi.mocked(bulkCreateLeaveBalances).mockResolvedValue({ created: 1, skipped: 0 });
    render(<LeaveBalancesPage />);

    // Leave type select
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Leave type \*/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Casual Leave' }));

    fireEvent.click(await screen.findByLabelText('All active staff (1)'));
    fireEvent.change(screen.getByLabelText(/Allocated days/), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Allocate leave' }));

    await waitFor(() => {
      expect(bulkCreateLeaveBalances).toHaveBeenCalledWith(
        expect.objectContaining({
          leaveTypeId: 'type-1',
          staffIds: ['staff-1'],
          allocatedAmount: 12,
        }),
      );
    });
    expect(showSuccess).toHaveBeenCalledWith('Allocated to 1 staff');
  });
});
