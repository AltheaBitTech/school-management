'use client';

import GppMaybeOutlined from '@mui/icons-material/GppMaybeOutlined';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import ArrowBackOutlined from '@mui/icons-material/ArrowBackOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { DetailFactRow, DetailPageShell } from '@/components/ui/DetailPageShell';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import { formatEventDateTime } from '@/lib/events/events-client';
import {
  formatMarks,
  formatProctorEvent,
  formatRosterState,
  getExamAttempt,
  reviewExamAttempt,
  terminateExamAttempt,
  type ExamAttemptDetail,
  type ExamReviewOutcome,
  type ProctorEventType,
} from '@/lib/exams/exams-client';
import { getCurrentOrganization } from '@/lib/organizations/organizations-client';

function formatTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, { timeStyle: 'medium', timeZone: timezone }).format(new Date(value));
}

export default function ExamAttemptPage() {
  const { id: examId, attemptId } = useParams<{ id: string; attemptId: string }>();
  const { showSuccess } = useAppSnackbar();
  const canMonitor = useCan('exam.monitor');
  const [attempt, setAttempt] = useState<ExamAttemptDetail | null>(null);
  const [timezone, setTimezone] = useState('UTC');
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ExamReviewOutcome | ''>('');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const loaded = await getExamAttempt(examId, attemptId);
      setAttempt(loaded);
      setErrorMessage(null);
      return loaded;
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
      else setErrorMessage(error instanceof Error ? error.message : 'Failed to load the attempt');
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [examId, attemptId]);

  useEffect(() => {
    void load().then((loaded) => {
      if (loaded) {
        setOutcome(loaded.reviewOutcome ?? '');
        setNote(loaded.reviewNote ?? '');
      }
    });
    void getCurrentOrganization()
      .then((organization) => setTimezone(organization.timezone))
      .catch(() => undefined);
  }, [load]);

  useEffect(() => {
    if (attempt?.status !== 'IN_PROGRESS') return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [attempt?.status, load]);

  async function handleTerminate(): Promise<void> {
    if (!reason.trim()) {
      setReasonError('Give a reason. It is shown in the attempt record.');
      return;
    }
    setIsSaving(true);
    try {
      setAttempt(await terminateExamAttempt(examId, attemptId, reason.trim()));
      showSuccess('Attempt ended');
      setTerminateOpen(false);
    } catch (error) {
      setReasonError(error instanceof Error ? error.message : 'Failed to end the attempt');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleReview(): Promise<void> {
    if (!outcome) return;
    setIsSaving(true);
    try {
      setAttempt(await reviewExamAttempt(examId, attemptId, { outcome, note: note.trim() || undefined }));
      showSuccess('Review saved');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to save the review');
    } finally {
      setIsSaving(false);
    }
  }

  if (!canMonitor || isForbidden) return <ForbiddenState message="You do not have permission to monitor exams." />;
  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress aria-label="Loading attempt" />
      </Box>
    );
  }
  if (!attempt) return <Alert severity="error">{errorMessage ?? 'Attempt not found'}</Alert>;

  const inProgress = attempt.status === 'IN_PROGRESS';
  const counts = Object.entries(attempt.eventCounts) as [ProctorEventType, number][];

  return (
    <DetailPageShell
      title={attempt.student.name}
      description={`${attempt.examTitle} · ${attempt.student.studentCode}${attempt.student.groupLabel ? ` · ${attempt.student.groupLabel}` : ''}`}
      icon={GppMaybeOutlined}
      actions={
        <Stack direction="row" spacing={1}>
          <Button component={Link} href={`/exams/${examId}?tab=monitor`} startIcon={<ArrowBackOutlined />}>
            Back to monitor
          </Button>
          {inProgress ? (
            <Button color="error" variant="contained" onClick={() => setTerminateOpen(true)}>
              End attempt
            </Button>
          ) : null}
        </Stack>
      }
      meta={
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <StatusChip status={attempt.status} label={formatRosterState(attempt.status)} />
            {inProgress ? <Chip size="small" variant="outlined" color={attempt.online ? 'success' : 'default'} label={attempt.online ? 'Online' : 'Offline'} /> : null}
          </Stack>
          <DetailFactRow label="Score">
            {attempt.score === null ? 'Not graded yet' : `${formatMarks(attempt.score)} / ${formatMarks(attempt.totalMarks)}`}
          </DetailFactRow>
          <DetailFactRow label="Answered">
            {attempt.answeredCount} of {attempt.questionCount}
            {attempt.correctCount !== null ? ` · ${attempt.correctCount} correct` : ''}
          </DetailFactRow>
          <DetailFactRow label="Violations">
            {attempt.violationCount}
            {attempt.violationLimit ? ` (limit ${attempt.violationLimit})` : ''}
          </DetailFactRow>
          <DetailFactRow label="Started">{formatEventDateTime(attempt.startedAt, timezone)}</DetailFactRow>
          <DetailFactRow label={attempt.submittedAt ? 'Finished' : 'Deadline'}>
            {formatEventDateTime(attempt.submittedAt ?? attempt.deadlineAt, timezone)}
          </DetailFactRow>
          {attempt.lastSeenAt ? <DetailFactRow label="Last seen">{formatEventDateTime(attempt.lastSeenAt, timezone)}</DetailFactRow> : null}
          {attempt.ipAddress ? <DetailFactRow label="IP address">{attempt.ipAddress}</DetailFactRow> : null}
          {attempt.userAgent ? (
            <DetailFactRow label="Browser">
              <Typography variant="caption">{attempt.userAgent}</Typography>
            </DetailFactRow>
          ) : null}
        </Stack>
      }
    >
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      {attempt.terminatedReason ? (
        <Alert severity="warning">
          Ended early: {attempt.terminatedReason}
          {attempt.terminatedBy ? ` (by ${attempt.terminatedBy})` : ''}
        </Alert>
      ) : null}

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
        <Typography variant="subtitle1" sx={{ mb: 1 }}>
          Proctoring summary
        </Typography>
        {counts.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No events recorded. The student stayed on the exam the whole time.
          </Typography>
        ) : (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {counts.map(([type, count]) => (
              <Chip key={type} label={`${formatProctorEvent(type)} × ${count}`} size="small" />
            ))}
          </Stack>
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
        <Typography variant="subtitle1" sx={{ mb: 1 }}>
          Timeline
        </Typography>
        {attempt.events.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            Nothing to show.
          </Typography>
        ) : (
          <Stack spacing={0}>
            {attempt.events.map((event) => (
              <Stack key={event.id} direction="row" spacing={1.5} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }} alignItems="center">
                <Typography variant="body2" color="text.secondary" sx={{ minWidth: 84, fontVariantNumeric: 'tabular-nums' }}>
                  {formatTime(event.occurredAt, timezone)}
                </Typography>
                {event.isViolation ? <GppMaybeOutlined fontSize="small" color="warning" /> : <InfoOutlined fontSize="small" color="disabled" />}
                <Typography variant="body2" sx={{ flex: 1 }}>
                  {formatProctorEvent(event.type)}
                  {event.isViolation ? '' : ' (not counted)'}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
        <Typography variant="subtitle1">Misconduct review</Typography>
        {inProgress ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            You can record a decision once the attempt finishes.
          </Typography>
        ) : (
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            {attempt.reviewedAt ? (
              <Typography variant="body2" color="text.secondary">
                Last reviewed by {attempt.reviewedBy ?? 'staff'} on {formatEventDateTime(attempt.reviewedAt, timezone)}.
              </Typography>
            ) : null}
            <RadioGroup value={outcome} onChange={(event) => setOutcome(event.target.value as ExamReviewOutcome)}>
              <FormControlLabel value="CLEARED" control={<Radio />} label="Cleared — no misconduct" />
              <FormControlLabel value="MISCONDUCT" control={<Radio />} label="Misconduct — withhold the student's result" />
            </RadioGroup>
            <TextField label="Note" value={note} onChange={(event) => setNote(event.target.value)} multiline minRows={2} fullWidth />
            <Box>
              <Button variant="contained" disabled={!outcome || isSaving} onClick={() => void handleReview()}>
                {isSaving ? 'Saving…' : 'Save review'}
              </Button>
            </Box>
          </Stack>
        )}
      </Paper>

      <Dialog open={terminateOpen} onClose={isSaving ? undefined : () => setTerminateOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>End this attempt?</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            The student is stopped immediately and graded on the answers saved so far. This cannot be undone.
          </DialogContentText>
          <TextField
            label="Reason *"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            onBlur={() => setReasonError(reason.trim() ? null : 'Give a reason. It is shown in the attempt record.')}
            error={Boolean(reasonError)}
            helperText={reasonError ?? 'For example: seen using a phone'}
            fullWidth
            autoFocus
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTerminateOpen(false)} disabled={isSaving}>
            Keep going
          </Button>
          <Button color="error" variant="contained" onClick={() => void handleTerminate()} disabled={isSaving}>
            {isSaving ? 'Ending…' : 'End attempt'}
          </Button>
        </DialogActions>
      </Dialog>
    </DetailPageShell>
  );
}
