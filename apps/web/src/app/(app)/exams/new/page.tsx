'use client';

import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ExamSettingsForm } from '@/components/exams/ExamSettingsForm';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import { createExam, type ExamSettingsInput } from '@/lib/exams/exams-client';
import { resetSubmitting } from '@/lib/forms/submit-state';
import { getCurrentOrganization } from '@/lib/organizations/organizations-client';

export default function NewExamPage() {
  const router = useRouter();
  const { showSuccess } = useAppSnackbar();
  const canManage = useCan('exam.manage');
  const [timezone, setTimezone] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isForbidden, setIsForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void getCurrentOrganization()
      .then((organization) => setTimezone(organization.timezone))
      .catch(() => setTimezone('UTC'));
  }, []);

  async function handleSubmit(input: ExamSettingsInput): Promise<void> {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const exam = await createExam(input);
      showSuccess('Exam created. Add questions next.');
      router.push(`/exams/${exam.id}?tab=questions`);
    } catch (error) {
      resetSubmitting(setIsSubmitting);
      if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
      else setErrorMessage(error instanceof Error ? error.message : 'Failed to create the exam');
    }
  }

  if (!canManage || isForbidden) return <ForbiddenState message="You do not have permission to create exams." />;
  if (!timezone) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress aria-label="Loading" />
      </Box>
    );
  }

  return (
    <ExamSettingsForm
      title="Create exam"
      description="Set the schedule and proctoring rules. You can add questions and assign students next."
      submitLabel="Create exam"
      submittingLabel="Creating…"
      cancelHref="/exams"
      timezone={timezone}
      errorMessage={errorMessage}
      isSubmitting={isSubmitting}
      onSubmit={(input) => void handleSubmit(input)}
    />
  );
}
