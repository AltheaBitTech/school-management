'use client';

import QuizOutlined from '@mui/icons-material/QuizOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { DateField } from '@/components/ui/DateField';
import Typography from '@mui/material/Typography';
import { FormEvent, useState } from 'react';
import { FormPageFooter, FormSection } from '@/components/ui/FormSection';
import { FormPageShell } from '@/components/ui/FormPageShell';
import { fromDateTimeInputValue, toDateTimeInputValue } from '@/lib/events/events-client';
import type { ExamSettingsInput, ExamSummary } from '@/lib/exams/exams-client';
import { requiredText } from '@/lib/forms/field-rules';

interface ExamSettingsFormProps {
  title: string;
  description: string;
  submitLabel: string;
  submittingLabel: string;
  cancelHref: string;
  timezone: string;
  initial?: ExamSummary;
  errorMessage?: string | null;
  isSubmitting: boolean;
  onSubmit: (input: ExamSettingsInput) => void;
}

type FieldErrors = Partial<Record<'title' | 'startAt' | 'endAt' | 'durationMinutes' | 'passMarks' | 'violationLimit', string>>;

interface Values {
  title: string;
  subject: string;
  instructions: string;
  startAt: string;
  endAt: string;
  durationMinutes: string;
  passMarks: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requireFullscreen: boolean;
  requireWebcam: boolean;
  violationLimit: string;
}

function initialValues(exam: ExamSummary | undefined, timezone: string): Values {
  return {
    title: exam?.title ?? '',
    subject: exam?.subject ?? '',
    instructions: exam?.instructions ?? '',
    startAt: exam ? toDateTimeInputValue(exam.startAt, timezone) : '',
    endAt: exam ? toDateTimeInputValue(exam.endAt, timezone) : '',
    durationMinutes: exam ? String(exam.durationMinutes) : '30',
    passMarks: exam?.passMarks !== null && exam?.passMarks !== undefined ? String(exam.passMarks) : '',
    shuffleQuestions: exam?.shuffleQuestions ?? true,
    shuffleOptions: exam?.shuffleOptions ?? true,
    requireFullscreen: exam?.requireFullscreen ?? true,
    requireWebcam: exam?.requireWebcam ?? false,
    violationLimit: exam?.violationLimit ? String(exam.violationLimit) : '',
  };
}

export function validateExamSettings(values: Values): FieldErrors {
  const errors: FieldErrors = {};
  const titleError = requiredText(values.title, 'Title', 3);
  if (titleError) errors.title = titleError;
  if (!values.startAt) errors.startAt = 'Start time is required';
  if (!values.endAt) errors.endAt = 'End time is required';
  else if (values.startAt && values.endAt <= values.startAt) errors.endAt = 'End time must be after the start time';

  const duration = Number(values.durationMinutes);
  if (!Number.isInteger(duration) || duration < 1 || duration > 600) {
    errors.durationMinutes = 'Enter whole minutes between 1 and 600';
  } else if (values.startAt && values.endAt && values.endAt > values.startAt) {
    const windowMinutes = (Date.parse(values.endAt) - Date.parse(values.startAt)) / 60_000;
    if (duration > windowMinutes) errors.durationMinutes = `Must fit in the ${Math.floor(windowMinutes)} minutes between start and end`;
  }
  if (values.passMarks.trim()) {
    const pass = Number(values.passMarks);
    if (!Number.isFinite(pass) || pass < 0) errors.passMarks = 'Pass marks must be zero or more';
  }
  if (values.violationLimit.trim()) {
    const limit = Number(values.violationLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) errors.violationLimit = 'Enter a whole number from 1 to 100, or leave empty';
  }
  return errors;
}

export function ExamSettingsForm({
  title,
  description,
  submitLabel,
  submittingLabel,
  cancelHref,
  timezone,
  initial,
  errorMessage,
  isSubmitting,
  onSubmit,
}: ExamSettingsFormProps) {
  const [values, setValues] = useState<Values>(() => initialValues(initial, timezone));
  const [errors, setErrors] = useState<FieldErrors>({});

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((current) => ({ ...current, [key]: value }));
  const checkField = (key: keyof FieldErrors) => setErrors((current) => ({ ...current, [key]: validateExamSettings(values)[key] }));

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const nextErrors = validateExamSettings(values);
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;
    onSubmit({
      title: values.title.trim(),
      subject: values.subject.trim() || null,
      instructions: values.instructions.trim() || null,
      startAt: fromDateTimeInputValue(values.startAt, timezone),
      endAt: fromDateTimeInputValue(values.endAt, timezone),
      durationMinutes: Number(values.durationMinutes),
      passMarks: values.passMarks.trim() ? Number(values.passMarks) : null,
      shuffleQuestions: values.shuffleQuestions,
      shuffleOptions: values.shuffleOptions,
      requireFullscreen: values.requireFullscreen,
      requireWebcam: values.requireWebcam,
      violationLimit: values.violationLimit.trim() ? Number(values.violationLimit) : null,
    });
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate sx={{ width: '100%' }}>
      <FormPageShell
        title={title}
        description={description}
        icon={QuizOutlined}
        footer={
          <FormPageFooter
            cancelHref={cancelHref}
            submitLabel={submitLabel}
            submittingLabel={submittingLabel}
            isSubmitting={isSubmitting}
          />
        }
      >
        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
        <FormSection title="Exam details" description="What students see before they begin." maxWidth="100%">
          <TextField
            label="Title *"
            value={values.title}
            onChange={(event) => set('title', event.target.value)}
            onBlur={() => checkField('title')}
            error={Boolean(errors.title)}
            helperText={errors.title ?? 'For example: Unit Test 2 — Physics'}
            fullWidth
          />
          <TextField label="Subject" value={values.subject} onChange={(event) => set('subject', event.target.value)} fullWidth />
          <TextField
            label="Instructions"
            value={values.instructions}
            onChange={(event) => set('instructions', event.target.value)}
            helperText="Shown on the start screen. Mention negative marking or allowed materials here."
            multiline
            minRows={3}
            fullWidth
          />
        </FormSection>

        <FormSection
          title="Schedule"
          description={`Students can start any time in the window. Each attempt ends after the duration or at the end time, whichever comes first. Times are in ${timezone}.`}
          maxWidth="100%"
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DateField
              label="Opens at *"
              type="datetime-local"
              value={values.startAt}
              onChange={(event) => set('startAt', event.target.value)}
              onBlur={() => checkField('startAt')}
              error={Boolean(errors.startAt)}
              helperText={errors.startAt ?? ' '}
              InputLabelProps={{ shrink: true }}
              fullWidth
            />
            <DateField
              label="Closes at *"
              type="datetime-local"
              value={values.endAt}
              onChange={(event) => set('endAt', event.target.value)}
              onBlur={() => checkField('endAt')}
              error={Boolean(errors.endAt)}
              helperText={errors.endAt ?? ' '}
              InputLabelProps={{ shrink: true }}
              fullWidth
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Duration (minutes) *"
              type="number"
              value={values.durationMinutes}
              onChange={(event) => set('durationMinutes', event.target.value)}
              onBlur={() => checkField('durationMinutes')}
              error={Boolean(errors.durationMinutes)}
              helperText={errors.durationMinutes ?? 'Time each student gets once they start'}
              inputProps={{ min: 1, max: 600 }}
              fullWidth
            />
            <TextField
              label="Pass marks"
              type="number"
              value={values.passMarks}
              onChange={(event) => set('passMarks', event.target.value)}
              onBlur={() => checkField('passMarks')}
              error={Boolean(errors.passMarks)}
              helperText={errors.passMarks ?? 'Optional'}
              inputProps={{ min: 0, step: 0.25 }}
              fullWidth
            />
          </Stack>
          <FormControlLabel
            control={<Switch checked={values.shuffleQuestions} onChange={(event) => set('shuffleQuestions', event.target.checked)} />}
            label="Shuffle question order for each student"
          />
          <FormControlLabel
            control={<Switch checked={values.shuffleOptions} onChange={(event) => set('shuffleOptions', event.target.checked)} />}
            label="Shuffle answer options (true/false keeps its order)"
          />
        </FormSection>

        <FormSection
          title="Proctoring"
          description="Runs in the student's browser at no cost. Every event is recorded on the monitor screen for you to review."
          maxWidth="100%"
        >
          <FormControlLabel
            control={<Switch checked={values.requireFullscreen} onChange={(event) => set('requireFullscreen', event.target.checked)} />}
            label="Require full screen (leaving it is recorded)"
          />
          <Box>
            <FormControlLabel
              control={<Switch checked={values.requireWebcam} onChange={(event) => set('requireWebcam', event.target.checked)} />}
              label="Require camera and check for the student's face"
            />
            <Typography variant="body2" color="text.secondary" sx={{ pl: 6 }}>
              Face checks run on the student&apos;s device. No video or photos are uploaded. Students without a working camera
              cannot start.
            </Typography>
          </Box>
          <TextField
            label="End attempt after this many violations"
            type="number"
            value={values.violationLimit}
            onChange={(event) => set('violationLimit', event.target.value)}
            onBlur={() => checkField('violationLimit')}
            error={Boolean(errors.violationLimit)}
            helperText={
              errors.violationLimit ??
              'Leave empty to only record violations. Tab switches, leaving full screen, copy/paste and face alerts count.'
            }
            inputProps={{ min: 1, max: 100 }}
            fullWidth
          />
        </FormSection>
      </FormPageShell>
    </Box>
  );
}
