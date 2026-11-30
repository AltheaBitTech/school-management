'use client';

import CancelOutlined from '@mui/icons-material/CancelOutlined';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import RadioButtonUncheckedOutlined from '@mui/icons-material/RadioButtonUncheckedOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { StatusChip } from '@/components/ui/StatusChip';
import { StudentPortalPageShell, StudentPortalSection } from '@/components/ui/StudentPortalPageShell';
import { ApiError } from '@/lib/api/client';
import { formatMarks } from '@/lib/exams/exams-client';
import { getMyExamResult, type StudentExamResult } from '@/lib/exams/student-exams-client';

export default function StudentExamResultPage() {
  const { id } = useParams<{ id: string }>();
  const [result, setResult] = useState<StudentExamResult | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void getMyExamResult(id)
      .then(setResult)
      .catch((error) => {
        if (error instanceof ApiError && error.statusCode === 403 && error.code !== 'EXAM_RESULTS_NOT_RELEASED') setIsForbidden(true);
        else setErrorMessage(error instanceof Error ? error.message : 'Failed to load your result');
      });
  }, [id]);

  const back = (
    <Button component={Link} href="/student/exams" sx={{ alignSelf: 'flex-start' }}>
      Back to my exams
    </Button>
  );

  if (isForbidden) return <ForbiddenState />;
  if (errorMessage) {
    return (
      <Stack spacing={2}>
        <Alert severity="info">{errorMessage}</Alert>
        {back}
      </Stack>
    );
  }
  if (!result) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress aria-label="Loading result" />
      </Box>
    );
  }
  if (!result.attempted) {
    return (
      <StudentPortalPageShell title={result.title}>
        <Alert severity="info">You did not take this exam.</Alert>
        {back}
      </StudentPortalPageShell>
    );
  }
  if (result.withheld) {
    return (
      <StudentPortalPageShell title={result.title}>
        <Alert severity="warning">
          Your result is withheld because misconduct was recorded during the exam.
          {result.reviewNote ? ` Note: ${result.reviewNote}` : ''} Contact your teacher if you think this is a mistake.
        </Alert>
        {back}
      </StudentPortalPageShell>
    );
  }

  return (
    <StudentPortalPageShell title={result.title} description="Your answers compared with the correct ones.">
      <StudentPortalSection>
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography variant="h4" component="p" fontWeight={700}>
            {formatMarks(result.score)} <Typography component="span" color="text.secondary">/ {formatMarks(result.totalMarks)}</Typography>
          </Typography>
          {result.passed !== null ? <StatusChip status={result.passed ? 'APPROVED' : 'REJECTED'} label={result.passed ? 'Passed' : 'Not passed'} /> : null}
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {result.correctCount} of {result.questionCount} correct
          {result.passMarks !== null ? ` · pass mark ${formatMarks(result.passMarks)}` : ''}
          {result.status === 'TERMINATED' ? ' · attempt ended early' : ''}
        </Typography>
      </StudentPortalSection>

      {result.questions.map((question) => (
        <StudentPortalSection key={question.id}>
          <Stack direction="row" justifyContent="space-between" spacing={1}>
            <Typography variant="caption" color="text.secondary">
              Question {question.position}
            </Typography>
            <Typography variant="caption" fontWeight={600} color={question.isCorrect ? 'success.main' : question.isCorrect === false ? 'error.main' : 'text.secondary'}>
              {question.isCorrect === null ? 'Not answered' : `${question.marksAwarded > 0 ? '+' : ''}${formatMarks(question.marksAwarded)} / ${formatMarks(question.marks)}`}
            </Typography>
          </Stack>
          <Typography sx={{ whiteSpace: 'pre-wrap', my: 1 }}>{question.text}</Typography>
          <Stack spacing={0.75}>
            {question.options.map((option) => {
              const chosen = question.selectedOptionIds.includes(option.id);
              const Icon = option.isCorrect ? CheckCircleOutline : chosen ? CancelOutlined : RadioButtonUncheckedOutlined;
              return (
                <Stack key={option.id} direction="row" spacing={1} alignItems="center">
                  <Icon fontSize="small" color={option.isCorrect ? 'success' : chosen ? 'error' : 'disabled'} />
                  <Typography variant="body2" fontWeight={option.isCorrect || chosen ? 600 : 400}>
                    {option.text}
                    {chosen ? ' (your answer)' : ''}
                  </Typography>
                </Stack>
              );
            })}
          </Stack>
          {question.explanation ? (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
              {question.explanation}
            </Typography>
          ) : null}
        </StudentPortalSection>
      ))}
      {back}
    </StudentPortalPageShell>
  );
}
