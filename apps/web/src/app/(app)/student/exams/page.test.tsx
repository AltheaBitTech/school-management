import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import StudentExamsPage from '@/app/(app)/student/exams/page';
import { ApiError } from '@/lib/api/client';

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock('@/lib/exams/student-exams-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/exams/student-exams-client')>()),
  listMyExams: vi.fn(),
}));

import { listMyExams } from '@/lib/exams/student-exams-client';

describe('StudentExamsPage', () => {
  it('links open exams to the exam session and released results to the result page', async () => {
    vi.mocked(listMyExams).mockResolvedValue([
      {
        id: 'live', title: 'Physics quiz', subject: 'Physics', instructions: null, phase: 'LIVE',
        startAt: '2027-01-01T10:00:00.000Z', endAt: '2027-01-01T11:00:00.000Z', durationMinutes: 30, totalMarks: 10,
        passMarks: null, questionCount: 5, requireFullscreen: true, requireWebcam: false, violationLimit: 3,
        canStart: true, resultAvailable: false, attempt: null,
      },
      {
        id: 'done', title: 'Maths test', subject: null, instructions: null, phase: 'ENDED',
        startAt: '2026-12-01T10:00:00.000Z', endAt: '2026-12-01T11:00:00.000Z', durationMinutes: 30, totalMarks: 20,
        passMarks: 8, questionCount: 10, requireFullscreen: true, requireWebcam: false, violationLimit: null,
        canStart: false, resultAvailable: true,
        attempt: { id: 'a', status: 'SUBMITTED', startedAt: '2026-12-01T10:00:00.000Z', deadlineAt: '2026-12-01T10:30:00.000Z', submittedAt: '2026-12-01T10:20:00.000Z', terminatedReason: null },
      },
    ]);
    render(<StudentExamsPage />);
    await waitFor(() => expect(screen.getByText('Physics quiz')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Start exam' })).toHaveAttribute('href', '/exam-session/live');
    expect(screen.getByRole('link', { name: 'View result' })).toHaveAttribute('href', '/student/exams/done/result');
  });

  it('shows an empty state and a permission-denied state', async () => {
    vi.mocked(listMyExams).mockResolvedValue([]);
    const { unmount } = render(<StudentExamsPage />);
    await waitFor(() => expect(screen.getByText(/No exams are assigned/)).toBeInTheDocument());
    unmount();

    vi.mocked(listMyExams).mockRejectedValue(new ApiError('Forbidden', 403));
    render(<StudentExamsPage />);
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument());
  });
});
