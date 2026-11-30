'use client';

import AddOutlined from '@mui/icons-material/AddOutlined';
import ArrowDownwardOutlined from '@mui/icons-material/ArrowDownwardOutlined';
import ArrowUpwardOutlined from '@mui/icons-material/ArrowUpwardOutlined';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import QuizOutlined from '@mui/icons-material/QuizOutlined';
import RadioButtonUncheckedOutlined from '@mui/icons-material/RadioButtonUncheckedOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ExamMonitorPanel } from '@/components/exams/ExamMonitorPanel';
import { ExamTargetsEditor } from '@/components/exams/ExamTargetsEditor';
import { QuestionEditorDialog } from '@/components/exams/QuestionEditorDialog';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DetailFactRow } from '@/components/ui/DetailPageShell';
import { EmptyState } from '@/components/ui/AppTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import { formatEventDateTime } from '@/lib/events/events-client';
import {
  addExamQuestion,
  deleteExam,
  deleteExamQuestion,
  formatDuration,
  formatExamPhase,
  formatMarks,
  formatQuestionType,
  getExam,
  reorderExamQuestions,
  runExamAction,
  setExamTargets,
  updateExamQuestion,
  type ExamDetail,
  type ExamLifecycleAction,
  type ExamQuestion,
  type ExamQuestionInput,
} from '@/lib/exams/exams-client';
import { getCurrentOrganization } from '@/lib/organizations/organizations-client';

type TabKey = 'overview' | 'questions' | 'students' | 'monitor';

interface PendingAction {
  action: ExamLifecycleAction | 'delete';
  title: string;
  description: string;
  confirmLabel: string;
  color: 'primary' | 'error' | 'warning';
}

const ACTION_SUCCESS: Record<PendingAction['action'], string> = {
  publish: 'Exam published. Assigned students can see it.',
  unpublish: 'Exam moved back to draft',
  cancel: 'Exam cancelled',
  archive: 'Exam archived',
  'release-results': 'Results released to students',
  delete: 'Draft exam deleted',
};

export default function ExamDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showSuccess, showError } = useAppSnackbar();
  const canManage = useCan('exam.manage');
  const canPublish = useCan('exam.publish');
  const canMonitor = useCan('exam.monitor');

  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [timezone, setTimezone] = useState('UTC');
  const [tab, setTab] = useState<TabKey>((searchParams.get('tab') as TabKey) || 'overview');
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [isActing, setIsActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ExamQuestion | null>(null);
  const [isSavingQuestion, setIsSavingQuestion] = useState(false);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [deletingQuestion, setDeletingQuestion] = useState<ExamQuestion | null>(null);
  const [isSavingTargets, setIsSavingTargets] = useState(false);

  const load = useCallback(async () => {
    try {
      setExam(await getExam(id));
      setLoadError(null);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
      else setLoadError(error instanceof ApiError && error.statusCode === 404 ? 'This exam does not exist.' : error instanceof Error ? error.message : 'Failed to load the exam');
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
    void getCurrentOrganization()
      .then((organization) => setTimezone(organization.timezone))
      .catch(() => undefined);
  }, [load]);

  async function confirmAction(): Promise<void> {
    if (!pending) return;
    setIsActing(true);
    setActionError(null);
    try {
      if (pending.action === 'delete') {
        await deleteExam(id);
        showSuccess(ACTION_SUCCESS.delete);
        router.push('/exams');
        return;
      }
      setExam(await runExamAction(id, pending.action));
      showSuccess(ACTION_SUCCESS[pending.action]);
      setPending(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The action failed');
      setPending(null);
    } finally {
      setIsActing(false);
    }
  }

  async function saveQuestion(input: ExamQuestionInput): Promise<void> {
    setIsSavingQuestion(true);
    setQuestionError(null);
    try {
      setExam(editing ? await updateExamQuestion(id, editing.id, input) : await addExamQuestion(id, input));
      showSuccess(editing ? 'Question saved' : 'Question added');
      setEditorOpen(false);
    } catch (error) {
      setQuestionError(error instanceof Error ? error.message : 'Failed to save the question');
    } finally {
      setIsSavingQuestion(false);
    }
  }

  async function removeQuestion(): Promise<void> {
    if (!deletingQuestion) return;
    setIsActing(true);
    try {
      setExam(await deleteExamQuestion(id, deletingQuestion.id));
      showSuccess('Question removed');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Failed to remove the question');
    } finally {
      setIsActing(false);
      setDeletingQuestion(null);
    }
  }

  async function move(index: number, direction: -1 | 1): Promise<void> {
    if (!exam) return;
    const ids = exam.questions.map((question) => question.id);
    [ids[index], ids[index + direction]] = [ids[index + direction], ids[index]];
    try {
      setExam(await reorderExamQuestions(id, ids));
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Failed to reorder');
    }
  }

  async function saveTargets(input: { classIds: string[]; sectionIds: string[]; studentIds: string[] }): Promise<void> {
    setIsSavingTargets(true);
    try {
      setExam(await setExamTargets(id, input));
      showSuccess('Assigned students saved');
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Failed to save assigned students');
    } finally {
      setIsSavingTargets(false);
    }
  }

  if (isForbidden) return <ForbiddenState />;
  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress aria-label="Loading exam" />
      </Box>
    );
  }
  if (!exam) {
    return (
      <Stack spacing={2}>
        <Alert severity="error">{loadError ?? 'Exam not found'}</Alert>
        <Button component={Link} href="/exams" sx={{ alignSelf: 'flex-start' }}>
          Back to exams
        </Button>
      </Stack>
    );
  }

  const isDraft = exam.status === 'DRAFT';
  const canEditQuestions = canManage && isDraft;
  const targetsEditable = canManage && (isDraft || (exam.status === 'PUBLISHED' && exam.phase !== 'ENDED'));
  const showMonitor = canMonitor && !isDraft;

  const actions = (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      {isDraft && canManage ? (
        <Button component={Link} href={`/exams/${id}/edit`} startIcon={<EditOutlined />}>
          Edit settings
        </Button>
      ) : null}
      {isDraft && canPublish ? (
        <Button
          variant="contained"
          onClick={() =>
            setPending({
              action: 'publish',
              title: 'Publish exam?',
              description: `${exam.eligibleStudentCount} students will see this exam and can start it from ${formatEventDateTime(exam.startAt, timezone)}. Questions are locked once published.`,
              confirmLabel: 'Publish',
              color: 'primary',
            })
          }
        >
          Publish
        </Button>
      ) : null}
      {exam.phase === 'UPCOMING' && canPublish ? (
        <Button
          onClick={() =>
            setPending({
              action: 'unpublish',
              title: 'Move back to draft?',
              description: 'Students will no longer see the exam until you publish it again.',
              confirmLabel: 'Move to draft',
              color: 'primary',
            })
          }
        >
          Move to draft
        </Button>
      ) : null}
      {exam.phase === 'ENDED' && canPublish && !exam.resultsPublishedAt ? (
        <Button
          variant="contained"
          onClick={() =>
            setPending({
              action: 'release-results',
              title: 'Release results?',
              description:
                'Students will see their score, the correct answers and explanations. Attempts you marked as misconduct show "result withheld" instead.',
              confirmLabel: 'Release results',
              color: 'primary',
            })
          }
        >
          Release results
        </Button>
      ) : null}
      {(exam.phase === 'ENDED' || exam.status === 'CANCELLED') && canPublish ? (
        <Button
          onClick={() =>
            setPending({
              action: 'archive',
              title: 'Archive exam?',
              description: 'The exam and its results are kept but moved out of the active list.',
              confirmLabel: 'Archive',
              color: 'primary',
            })
          }
        >
          Archive
        </Button>
      ) : null}
      {(isDraft || exam.phase === 'UPCOMING' || exam.phase === 'LIVE') && canPublish ? (
        <Button
          color="error"
          onClick={() =>
            setPending({
              action: 'cancel',
              title: 'Cancel exam?',
              description:
                exam.phase === 'LIVE'
                  ? 'The exam is live. Every attempt in progress ends now and students cannot start. This cannot be undone.'
                  : 'Students will not be able to take this exam. This cannot be undone.',
              confirmLabel: 'Cancel exam',
              color: 'error',
            })
          }
        >
          Cancel exam
        </Button>
      ) : null}
      {isDraft && canManage ? (
        <Button
          color="error"
          startIcon={<DeleteOutlined />}
          onClick={() =>
            setPending({
              action: 'delete',
              title: 'Delete draft?',
              description: 'The draft and its questions are deleted permanently.',
              confirmLabel: 'Delete',
              color: 'error',
            })
          }
        >
          Delete
        </Button>
      ) : null}
    </Stack>
  );

  return (
    <Stack spacing={3}>
      <PageHeader title={exam.title} description={exam.subject ?? undefined} icon={QuizOutlined} actions={actions} />
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <StatusChip status={exam.phase} label={formatExamPhase(exam.phase)} />
        {exam.resultsPublishedAt ? <StatusChip status="PUBLISHED" label="Results released" /> : null}
        <Typography variant="body2" color="text.secondary">
          {formatEventDateTime(exam.startAt, timezone)} – {formatEventDateTime(exam.endAt, timezone)}
        </Typography>
      </Stack>
      {actionError ? <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert> : null}

      <Tabs value={tab} onChange={(_, value: TabKey) => setTab(value)} variant="scrollable" allowScrollButtonsMobile>
        <Tab value="overview" label="Overview" />
        <Tab value="questions" label={`Questions (${exam.questions.length})`} />
        <Tab value="students" label={`Assigned (${exam.eligibleStudentCount})`} />
        {showMonitor ? <Tab value="monitor" label={exam.phase === 'LIVE' ? 'Live monitor' : 'Attempts & results'} /> : null}
      </Tabs>

      {tab === 'overview' ? (
        <Stack spacing={2.5}>
          {isDraft ? (
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Typography variant="subtitle1" sx={{ mb: 1 }}>
                Ready to publish?
              </Typography>
              {[
                { done: exam.questions.length > 0, label: 'At least one question', tab: 'questions' as TabKey },
                { done: exam.eligibleStudentCount > 0, label: 'Assigned to students', tab: 'students' as TabKey },
                { done: new Date(exam.endAt) > new Date(), label: 'Closing time is in the future', tab: null },
              ].map((item) => (
                <Stack key={item.label} direction="row" spacing={1} alignItems="center" sx={{ py: 0.5 }}>
                  {item.done ? (
                    <CheckCircleOutline fontSize="small" color="success" />
                  ) : (
                    <RadioButtonUncheckedOutlined fontSize="small" color="disabled" />
                  )}
                  <Typography variant="body2">{item.label}</Typography>
                  {!item.done && item.tab ? (
                    <Button size="small" onClick={() => setTab(item.tab!)}>
                      Fix
                    </Button>
                  ) : null}
                </Stack>
              ))}
            </Paper>
          ) : null}
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
            <DetailFactRow label="Opens">{formatEventDateTime(exam.startAt, timezone)}</DetailFactRow>
            <DetailFactRow label="Closes">{formatEventDateTime(exam.endAt, timezone)}</DetailFactRow>
            <DetailFactRow label="Duration">{formatDuration(exam.durationMinutes)} per student</DetailFactRow>
            <DetailFactRow label="Marks">
              {formatMarks(exam.totalMarks)} total{exam.passMarks !== null ? ` · pass at ${formatMarks(exam.passMarks)}` : ''}
            </DetailFactRow>
            <DetailFactRow label="Order">
              {exam.shuffleQuestions ? 'Questions shuffled' : 'Questions in order'} ·{' '}
              {exam.shuffleOptions ? 'options shuffled' : 'options in order'}
            </DetailFactRow>
            <DetailFactRow label="Proctoring">
              {[
                exam.requireFullscreen ? 'Full screen required' : 'Full screen optional',
                exam.requireWebcam ? 'camera face check' : 'no camera',
                exam.violationLimit ? `ends after ${exam.violationLimit} violations` : 'violations recorded only',
              ].join(' · ')}
            </DetailFactRow>
            <DetailFactRow label="Attempts">{exam.attemptCount}</DetailFactRow>
            {exam.instructions ? (
              <DetailFactRow label="Instructions">
                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                  {exam.instructions}
                </Typography>
              </DetailFactRow>
            ) : null}
          </Paper>
        </Stack>
      ) : null}

      {tab === 'questions' ? (
        <Stack spacing={2}>
          {!isDraft ? <Alert severity="info">Questions are locked because the exam is {formatExamPhase(exam.phase).toLowerCase()}.</Alert> : null}
          {canEditQuestions ? (
            <Button
              variant="contained"
              startIcon={<AddOutlined />}
              sx={{ alignSelf: 'flex-start' }}
              onClick={() => {
                setEditing(null);
                setQuestionError(null);
                setEditorOpen(true);
              }}
            >
              Add question
            </Button>
          ) : null}
          {exam.questions.length === 0 ? <EmptyState icon={QuizOutlined} message="No questions yet." /> : null}
          {exam.questions.map((question, index) => (
            <Paper key={question.id} variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" spacing={1} alignItems="flex-start">
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="caption" color="text.secondary">
                    Q{question.position} · {formatQuestionType(question.type)} · {formatMarks(question.marks)} mark
                    {question.marks === 1 ? '' : 's'}
                    {question.negativeMarks ? ` · −${formatMarks(question.negativeMarks)} if wrong` : ''}
                  </Typography>
                  <Typography sx={{ whiteSpace: 'pre-wrap', mt: 0.5, mb: 1 }}>{question.text}</Typography>
                  <Stack spacing={0.5}>
                    {question.options.map((option) => (
                      <Stack key={option.id} direction="row" spacing={1} alignItems="center">
                        {option.isCorrect ? (
                          <CheckCircleOutline fontSize="small" color="success" aria-label="Correct answer" />
                        ) : (
                          <RadioButtonUncheckedOutlined fontSize="small" color="disabled" />
                        )}
                        <Typography variant="body2" fontWeight={option.isCorrect ? 600 : 400}>
                          {option.text}
                        </Typography>
                      </Stack>
                    ))}
                  </Stack>
                  {question.explanation ? (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                      Explanation: {question.explanation}
                    </Typography>
                  ) : null}
                </Box>
                {canEditQuestions ? (
                  <Stack direction={{ xs: 'column', sm: 'row' }}>
                    <Tooltip title="Move up">
                      <span>
                        <IconButton size="small" aria-label="Move up" disabled={index === 0} onClick={() => void move(index, -1)}>
                          <ArrowUpwardOutlined fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Move down">
                      <span>
                        <IconButton
                          size="small"
                          aria-label="Move down"
                          disabled={index === exam.questions.length - 1}
                          onClick={() => void move(index, 1)}
                        >
                          <ArrowDownwardOutlined fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Edit">
                      <IconButton
                        size="small"
                        aria-label="Edit question"
                        onClick={() => {
                          setEditing(question);
                          setQuestionError(null);
                          setEditorOpen(true);
                        }}
                      >
                        <EditOutlined fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Remove">
                      <IconButton size="small" aria-label="Remove question" onClick={() => setDeletingQuestion(question)}>
                        <DeleteOutlined fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                ) : null}
              </Stack>
            </Paper>
          ))}
        </Stack>
      ) : null}

      {tab === 'students' ? (
        <ExamTargetsEditor exam={exam} editable={targetsEditable} isSaving={isSavingTargets} onSave={(input) => void saveTargets(input)} />
      ) : null}

      {tab === 'monitor' && showMonitor ? (
        <ExamMonitorPanel examId={exam.id} phase={exam.phase} questionCount={exam.questions.length} timezone={timezone} />
      ) : null}

      <QuestionEditorDialog
        open={editorOpen}
        question={editing}
        isSaving={isSavingQuestion}
        errorMessage={questionError}
        onClose={() => setEditorOpen(false)}
        onSave={(input) => void saveQuestion(input)}
      />
      <ConfirmDialog
        open={Boolean(pending)}
        title={pending?.title ?? ''}
        description={pending?.description ?? ''}
        confirmLabel={pending?.confirmLabel}
        confirmColor={pending?.color}
        isConfirming={isActing}
        onConfirm={() => void confirmAction()}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={Boolean(deletingQuestion)}
        title="Remove question?"
        description={deletingQuestion ? `Question ${deletingQuestion.position} will be removed from this draft.` : ''}
        confirmLabel="Remove"
        confirmColor="error"
        isConfirming={isActing}
        onConfirm={() => void removeQuestion()}
        onCancel={() => setDeletingQuestion(null)}
      />
    </Stack>
  );
}
