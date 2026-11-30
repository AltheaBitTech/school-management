'use client';

import QuizOutlined from '@mui/icons-material/QuizOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { EmptyState } from '@/components/ui/AppTable';
import { StatusChip } from '@/components/ui/StatusChip';
import { StudentPortalPageShell, StudentPortalSection } from '@/components/ui/StudentPortalPageShell';
import { ApiError } from '@/lib/api/client';
import { formatEventDateTime } from '@/lib/events/events-client';
import { formatDuration, formatMarks } from '@/lib/exams/exams-client';
import { describeStudentExam, listMyExams, type StudentExam } from '@/lib/exams/student-exams-client';

export default function StudentExamsPage() {
  const [exams, setExams] = useState<StudentExam[] | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void listMyExams()
      .then(setExams)
      .catch((error) => {
        if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
        else setErrorMessage(error instanceof Error ? error.message : 'Failed to load your exams');
        setExams([]);
      });
  }, []);

  if (isForbidden) return <ForbiddenState />;

  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <StudentPortalPageShell title="My exams" description="Online exams assigned to you. Open an exam when it starts.">
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      {exams === null ? (
        <Stack spacing={2}>
          <Skeleton variant="rounded" height={120} />
          <Skeleton variant="rounded" height={120} />
        </Stack>
      ) : null}
      {exams?.length === 0 && !errorMessage ? <EmptyState icon={QuizOutlined} message="No exams are assigned to you right now." /> : null}
      {exams?.map((exam) => {
        const state = describeStudentExam(exam);
        return (
          <StudentPortalSection key={exam.id}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between" alignItems={{ sm: 'center' }}>
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography variant="subtitle1" fontWeight={600}>
                    {exam.title}
                  </Typography>
                  <StatusChip status={state.status} label={state.label} />
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  {exam.subject ? `${exam.subject} · ` : ''}
                  {exam.questionCount} questions · {formatMarks(exam.totalMarks)} marks · {formatDuration(exam.durationMinutes)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {formatEventDateTime(exam.startAt, timezone)} – {formatEventDateTime(exam.endAt, timezone)}
                </Typography>
              </Box>
              <Box sx={{ flexShrink: 0 }}>
                {exam.canStart ? (
                  <Button variant="contained" component={Link} href={`/exam-session/${exam.id}`}>
                    {exam.attempt ? 'Resume exam' : 'Start exam'}
                  </Button>
                ) : exam.resultAvailable ? (
                  <Button variant="outlined" component={Link} href={`/student/exams/${exam.id}/result`}>
                    View result
                  </Button>
                ) : null}
              </Box>
            </Stack>
          </StudentPortalSection>
        );
      })}
    </StudentPortalPageShell>
  );
}
