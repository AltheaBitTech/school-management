'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ExamSettingsForm } from '@/components/exams/ExamSettingsForm';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import { getExam, updateExam, type ExamDetail, type ExamSettingsInput } from '@/lib/exams/exams-client';
import { resetSubmitting } from '@/lib/forms/submit-state';
import { getCurrentOrganization } from '@/lib/organizations/organizations-client';

export default function EditExamPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { showSuccess } = useAppSnackbar();
  const canManage = useCan('exam.manage');
  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [timezone, setTimezone] = useState('UTC');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isForbidden, setIsForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([getExam(id), getCurrentOrganization().catch(() => ({ timezone: 'UTC' }))])
      .then(([loaded, organization]) => {
        setExam(loaded);
        setTimezone(organization.timezone);
      })
      .catch((error) => {
        if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
        else setErrorMessage(error instanceof Error ? error.message : 'Failed to load the exam');
      })
      .finally(() => setIsLoading(false));
  }, [id]);

  async function handleSubmit(input: ExamSettingsInput): Promise<void> {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await updateExam(id, input);
      showSuccess('Exam updated');
      router.push(`/exams/${id}`);
    } catch (error) {
      resetSubmitting(setIsSubmitting);
      setErrorMessage(error instanceof Error ? error.message : 'Failed to update the exam');
    }
  }

  if (!canManage || isForbidden) return <ForbiddenState message="You do not have permission to edit exams." />;
  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress aria-label="Loading exam" />
      </Box>
    );
  }
  if (!exam) return <Alert severity="error">{errorMessage ?? 'Exam not found'}</Alert>;
  if (exam.status !== 'DRAFT') {
    return <Alert severity="info">Only draft exams can be edited. Move this exam back to draft from its page first.</Alert>;
  }

  return (
    <ExamSettingsForm
      title="Edit exam"
      description={exam.title}
      submitLabel="Save changes"
      submittingLabel="Saving…"
      cancelHref={`/exams/${id}`}
      timezone={timezone}
      initial={exam}
      errorMessage={errorMessage}
      isSubmitting={isSubmitting}
      onSubmit={(input) => void handleSubmit(input)}
    />
  );
}
