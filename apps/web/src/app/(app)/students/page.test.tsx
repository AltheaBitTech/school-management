import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import StudentsPage from '@/app/(app)/students/page';
import { ApiError } from '@/lib/api/client';
import { renderWithAppProviders } from '@/test/render-app';

const push = vi.fn();
const replace = vi.fn();
let currentSearch = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => '/students',
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

vi.mock('@/lib/classes/classes-client', () => ({
  listClasses: vi.fn().mockResolvedValue([
    {
      id: 'class-10',
      name: '10',
      status: 'ACTIVE',
      sections: [
        { id: 'sec-a', classId: 'class-10', name: 'A', status: 'ACTIVE' },
        { id: 'sec-b', classId: 'class-10', name: 'B', status: 'ACTIVE' },
      ],
    },
  ]),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/lib/students/students-client', () => ({
  listStudents: vi.fn(),
  getStudentDisplayName: (student: { firstName: string; lastName: string }) =>
    `${student.firstName} ${student.lastName}`,
  formatStudentStatus: (status: string) => (status === 'ACTIVE' ? 'Active' : 'Inactive'),
  formatStudentClassLabel: (student: { className?: string | null }) => student.className ?? '—',
  formatStudentDate: () => 'Sep 17, 2026',
  getStudentInitials: () => 'RK',
  downloadStudentImportSampleCsv: vi.fn(),
  downloadStudentImportGuidePdf: vi.fn(),
  previewStudentsCsv: vi.fn(),
  importStudentsCsv: vi.fn(),
  STUDENT_STATUSES: ['ACTIVE', 'INACTIVE'],
}));

import { listStudents } from '@/lib/students/students-client';
import {
  resetFeatureFlagsCacheForTests,
  setFeatureFlagsFromSession,
} from '@/lib/features/feature-flags';

describe('StudentsPage', () => {
  beforeEach(() => {
    vi.mocked(listStudents).mockReset();
    replace.mockReset();
    currentSearch = '';
  });

  it('shows a loading state while students are being fetched', () => {
    vi.mocked(listStudents).mockReturnValue(new Promise(() => undefined));
    renderWithAppProviders(<StudentsPage />);
    expect(screen.getByLabelText('Loading students')).toBeInTheDocument();
  });

  it('renders student rows', async () => {
    vi.mocked(listStudents).mockResolvedValue({
      data: [
        {
          id: 'student-1',
          studentCode: 'adm-001',
          firstName: 'Ravi',
          lastName: 'Kumar',
          className: '10-A',
          status: 'ACTIVE',
          createdAt: '2026-09-17T10:00:00.000Z',
          updatedAt: '2026-09-17T10:00:00.000Z',
        },
      ],
      meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });

    renderWithAppProviders(<StudentsPage />);

    await waitFor(() => {
      expect(screen.getByText('adm-001')).toBeInTheDocument();
      expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
      expect(screen.getByText('10-A')).toBeInTheDocument();
      expect(screen.getByText('Active')).toBeInTheDocument();
    });
  });

  it('shows an empty state when no students are returned', async () => {
    vi.mocked(listStudents).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    });

    renderWithAppProviders(<StudentsPage />);

    await waitFor(() => {
      expect(screen.getByText(/No students found/i)).toBeInTheDocument();
    });
  });

  it('shows an error state when the API fails', async () => {
    vi.mocked(listStudents).mockRejectedValue(new Error('Network error'));

    renderWithAppProviders(<StudentsPage />);

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument();
    });
  });

  it('shows a forbidden state on 403 responses', async () => {
    vi.mocked(listStudents).mockRejectedValue(new ApiError('Forbidden', 403));

    renderWithAppProviders(<StudentsPage />);

    await waitFor(() => {
      expect(screen.getByText('Access denied')).toBeInTheDocument();
    });
  });

  it('passes search text to the students API', async () => {
    vi.mocked(listStudents).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 },
    });

    renderWithAppProviders(<StudentsPage />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Search students' }), {
      target: { value: 'ravi' },
    });

    await waitFor(() => {
      expect(listStudents).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'ravi' }),
      );
    });
  });

  it('offers quick options for each student row', async () => {
    setFeatureFlagsFromSession({ attendanceEnabled: true });
    vi.mocked(listStudents).mockResolvedValue({
      data: [
        {
          id: 'student-1',
          studentCode: 'adm-001',
          firstName: 'Ravi',
          lastName: 'Kumar',
          className: '10-A',
          status: 'ACTIVE',
          createdAt: '2026-09-17T10:00:00.000Z',
          updatedAt: '2026-09-17T10:00:00.000Z',
        },
      ],
      meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });

    renderWithAppProviders(<StudentsPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Options for Ravi Kumar' }));

    const expected: Array<[string, string]> = [
      ['Student details', '/students/student-1'],
      ['Fees', '/students/student-1?tab=fees'],
      ['Attendance', '/students/student-1?tab=attendance'],
      ['Results', '/students/student-1?tab=results'],
      ['Linked parents', '/students/student-1?tab=parents'],
      ['Student ID card', '/documents/generate?studentId=student-1&type=STUDENT_ID_CARD'],
    ];
    for (const [name, href] of expected) {
      expect(screen.getByRole('menuitem', { name })).toHaveAttribute('href', href);
    }
    resetFeatureFlagsCacheForTests();
  });

  it('opens the student when a row is clicked', async () => {
    vi.mocked(listStudents).mockResolvedValue({
      data: [
        {
          id: 'student-1',
          studentCode: 'adm-001',
          firstName: 'Ravi',
          lastName: 'Kumar',
          status: 'ACTIVE',
          createdAt: '2026-09-17T10:00:00.000Z',
          updatedAt: '2026-09-17T10:00:00.000Z',
        },
      ],
      meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });

    renderWithAppProviders(<StudentsPage />);

    fireEvent.click(await screen.findByText('adm-001'));
    expect(push).toHaveBeenCalledWith('/students/student-1');
  });

  const ravi = {
    id: 'student-1',
    studentCode: 'adm-001',
    firstName: 'Ravi',
    lastName: 'Kumar',
    className: '10',
    section: 'A',
    status: 'ACTIVE' as const,
    createdAt: '2026-09-17T10:00:00.000Z',
    updatedAt: '2026-09-17T10:00:00.000Z',
  };

  it('applies class, section and status filters from the URL', async () => {
    currentSearch = 'classId=class-10&sectionId=sec-a&status=ACTIVE';
    vi.mocked(listStudents).mockResolvedValue({
      data: [ravi],
      meta: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
    });

    renderWithAppProviders(<StudentsPage />);

    await waitFor(() => {
      expect(listStudents).toHaveBeenCalledWith(
        expect.objectContaining({ classId: 'class-10', sectionId: 'sec-a', status: 'ACTIVE', page: 1 }),
      );
    });
    expect(await screen.findByText('1 student in 10 – A')).toBeInTheDocument();
  });

  it('fills in the class when the URL only names a section', async () => {
    currentSearch = 'sectionId=sec-b';
    vi.mocked(listStudents).mockResolvedValue({
      data: [ravi],
      meta: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
    });

    renderWithAppProviders(<StudentsPage />);

    await waitFor(() => {
      expect(listStudents).toHaveBeenLastCalledWith(
        expect.objectContaining({ classId: 'class-10', sectionId: 'sec-b' }),
      );
    });
  });

  it('ignores an unknown status in the URL', async () => {
    currentSearch = 'status=DELETED';
    vi.mocked(listStudents).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 50, total: 0, totalPages: 0 },
    });

    renderWithAppProviders(<StudentsPage />);

    await waitFor(() => {
      expect(listStudents).toHaveBeenCalledWith(expect.objectContaining({ status: undefined }));
    });
  });

  it('writes filter changes back to the URL', async () => {
    currentSearch = 'classId=class-10&sectionId=sec-a';
    vi.mocked(listStudents).mockResolvedValue({
      data: [],
      meta: { page: 1, pageSize: 50, total: 0, totalPages: 0 },
    });

    renderWithAppProviders(<StudentsPage />);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Inactive' }));

    expect(replace).toHaveBeenCalledWith('/students?classId=class-10&sectionId=sec-a&status=INACTIVE', {
      scroll: false,
    });
  });

  it('pages through large result sets', async () => {
    vi.mocked(listStudents).mockResolvedValue({
      data: [ravi],
      meta: { page: 1, pageSize: 50, total: 120, totalPages: 3 },
    });

    renderWithAppProviders(<StudentsPage />);

    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(listStudents).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
    });
  });

  it('hides the pager when everything fits on one page', async () => {
    vi.mocked(listStudents).mockResolvedValue({
      data: [ravi],
      meta: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
    });

    renderWithAppProviders(<StudentsPage />);

    await screen.findByText('adm-001');
    expect(screen.queryByText(/Page 1 of/)).not.toBeInTheDocument();
  });
});
