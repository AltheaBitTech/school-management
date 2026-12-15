import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import StudentFeesPage from '@/app/(app)/fees/student-fees/page';
import { ApiError } from '@/lib/api/client';
import { renderWithAppProviders } from '@/test/render-app';

let currentSearch = '';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/lib/fees/fees-client', () => ({
  listStudentFees: vi.fn(),
  listFeeAssignableStudents: vi.fn(),
  listFeeStructures: vi.fn(),
  assignStudentFee: vi.fn(),
  formatCurrency: (value: number) => `₹${value.toFixed(2)}`,
  formatFeeDate: (value: string) => value,
  formatStudentFeeStatus: (status: string) => status,
  getStudentDisplayNameFromFee: (student: { firstName: string; lastName: string }) =>
    `${student.firstName} ${student.lastName}`,
  STUDENT_FEE_STATUSES: ['PENDING', 'PARTIALLY_PAID', 'PAID'],
}));

vi.mock('@/lib/students/students-client', () => ({
  getStudentDisplayName: (student: { firstName: string; lastName: string }) =>
    `${student.firstName} ${student.lastName}`,
}));

import { listFeeAssignableStudents, listFeeStructures, listStudentFees } from '@/lib/fees/fees-client';

describe('StudentFeesPage', () => {
  beforeEach(() => {
    currentSearch = '';
    vi.mocked(listStudentFees).mockReset();
    vi.mocked(listFeeAssignableStudents).mockReset();
    vi.mocked(listFeeStructures).mockReset();
  });

  it('shows a loading state while student fees are being fetched', () => {
    vi.mocked(listStudentFees).mockReturnValue(new Promise(() => undefined));
    vi.mocked(listFeeAssignableStudents).mockReturnValue(new Promise(() => undefined));
    vi.mocked(listFeeStructures).mockReturnValue(new Promise(() => undefined));

    renderWithAppProviders(<StudentFeesPage />);
    expect(screen.getByLabelText('Loading student fees')).toBeInTheDocument();
  });

  it('renders student fee rows', async () => {
    vi.mocked(listStudentFees).mockResolvedValue({
      data: [
        {
          id: 'student-fee-1',
          studentId: 'student-1',
          feeStructureId: 'structure-1',
          assignedAmount: 50000,
          paidAmount: 0,
          outstandingAmount: 50000,
          dueDate: '2026-06-15',
          status: 'PENDING',
          createdAt: '2026-09-16T10:00:00.000Z',
          updatedAt: '2026-09-16T10:00:00.000Z',
          student: {
            id: 'student-1',
            studentCode: 'ADM-001',
            firstName: 'Ravi',
            lastName: 'Kumar',
          },
          feeStructure: {
            id: 'structure-1',
            name: 'Annual Tuition 2026',
          },
        },
      ],
      meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(listFeeAssignableStudents).mockResolvedValue({
      data: [
        {
          id: 'student-1',
          studentCode: 'ADM-001',
          firstName: 'Ravi',
          lastName: 'Kumar',
        },
      ],
      meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(listFeeStructures).mockResolvedValue({
      data: [
        {
          id: 'structure-1',
          name: 'Annual Tuition 2026',
          amount: 50000,
          periodStart: '2026-04-01',
          periodEnd: '2027-03-31',
          status: 'ACTIVE',
          createdAt: '2026-09-16T10:00:00.000Z',
          updatedAt: '2026-09-16T10:00:00.000Z',
        },
      ],
      meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });

    renderWithAppProviders(<StudentFeesPage />);

    await waitFor(() => {
      expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
      expect(screen.getByText('Annual Tuition 2026')).toBeInTheDocument();
      expect(screen.getAllByText('₹50000.00').length).toBeGreaterThan(0);
    });
  });

  it('still shows fees when the student picker is forbidden', async () => {
    vi.mocked(listStudentFees).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    });
    vi.mocked(listFeeAssignableStudents).mockRejectedValue(new ApiError('Forbidden', 403));
    vi.mocked(listFeeStructures).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    });

    renderWithAppProviders(<StudentFeesPage />);

    expect(await screen.findByText('No student fees found for the selected filter.')).toBeInTheDocument();
    expect(screen.queryByText('Access denied')).not.toBeInTheDocument();
  });

  it('shows a forbidden state on 403 responses', async () => {
    vi.mocked(listStudentFees).mockRejectedValue(new ApiError('Forbidden', 403));
    vi.mocked(listFeeAssignableStudents).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    });
    vi.mocked(listFeeStructures).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    });

    renderWithAppProviders(<StudentFeesPage />);

    await waitFor(() => {
      expect(screen.getByText('Access denied')).toBeInTheDocument();
    });
  });

  it('filters by the student in the URL', async () => {
    currentSearch = 'studentId=student-1';
    const empty = { data: [], meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 } };
    vi.mocked(listStudentFees).mockResolvedValue(empty);
    vi.mocked(listFeeAssignableStudents).mockResolvedValue(empty);
    vi.mocked(listFeeStructures).mockResolvedValue(empty);

    renderWithAppProviders(<StudentFeesPage />);

    expect(await screen.findByText('Showing fees for one student.')).toBeInTheDocument();
    expect(listStudentFees).toHaveBeenCalledWith(expect.objectContaining({ studentId: 'student-1' }));
  });
});
