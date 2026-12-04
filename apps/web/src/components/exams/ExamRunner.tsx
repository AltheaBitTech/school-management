'use client';

import CheckOutlined from '@mui/icons-material/CheckOutlined';
import FlagOutlined from '@mui/icons-material/FlagOutlined';
import FullscreenOutlined from '@mui/icons-material/FullscreenOutlined';
import GppMaybeOutlined from '@mui/icons-material/GppMaybeOutlined';
import TimerOutlined from '@mui/icons-material/TimerOutlined';
import VideocamOutlined from '@mui/icons-material/VideocamOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ApiError } from '@/lib/api/client';
import { formatDuration, formatMarks, formatProctorEvent, type ExamAttemptStatus, type ProctorEventType } from '@/lib/exams/exams-client';
import { requestCamera, startFaceMonitor, stopStream, type FaceMonitorHandle } from '@/lib/exams/face-monitor';
import { autoSubmitRetryDelayMs, FaceSignalTracker, formatCountdown, ProctorEventBuffer, remainingMs } from '@/lib/exams/proctoring';
import {
  getMyExam,
  readExamSessionToken,
  reportProctorEvents,
  saveExamAnswer,
  sendExamHeartbeat,
  startExam,
  storeExamSessionToken,
  submitExam,
  type AttemptState,
  type ExamPaper,
  type StudentExam,
} from '@/lib/exams/student-exams-client';
import { isFullscreenSupported, useExamProctor } from '@/lib/exams/use-exam-proctor';

type Stage =
  | { kind: 'loading' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'gate'; exam: StudentExam }
  | { kind: 'running' }
  | { kind: 'finished'; status: ExamAttemptStatus; message: string }
  | { kind: 'replaced' };

const HEARTBEAT_MS = 20_000;
const FLUSH_MS = 3_000;
const SILENT_EVENTS: ProctorEventType[] = ['CONTEXT_MENU', 'KEYBOARD_SHORTCUT'];

const FINISH_MESSAGES: Record<ExamAttemptStatus, string> = {
  IN_PROGRESS: '',
  SUBMITTED: 'Your answers have been submitted.',
  AUTO_SUBMITTED: 'Time is up. Your saved answers were submitted automatically.',
  TERMINATED: 'Your attempt was ended.',
};

export function ExamRunner({ examId }: { examId: string }) {
  const { showError } = useAppSnackbar();
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  const [paper, setPaper] = useState<ExamPaper | null>(null);
  const [attempt, setAttempt] = useState<AttemptState | null>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [unsaved, setUnsaved] = useState<Set<string>>(new Set());
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const monitorRef = useRef<FaceMonitorHandle | null>(null);
  const bufferRef = useRef(new ProctorEventBuffer());
  const faceRef = useRef(new FaceSignalTracker());
  const clockOffsetRef = useRef(0);
  const pendingRef = useRef(new Map<string, string[]>());
  const finishedRef = useRef(false);
  /** Failed automatic submits so far, and when the next one may run (backoff). */
  const autoSubmitFailuresRef = useRef(0);
  const nextAutoSubmitAtRef = useRef(0);

  const running = stage.kind === 'running' && paper !== null && attempt !== null;
  const sessionToken = paper?.sessionToken ?? '';
  const attemptId = attempt?.id ?? '';

  const cleanup = useCallback(() => {
    monitorRef.current?.stop();
    monitorRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const finish = useCallback(
    (status: ExamAttemptStatus, reason?: string | null) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      storeExamSessionToken(examId, null);
      cleanup();
      const message = status === 'TERMINATED' && reason ? `${FINISH_MESSAGES.TERMINATED} Reason: ${reason}` : FINISH_MESSAGES[status];
      setStage({ kind: 'finished', status, message });
    },
    [cleanup, examId],
  );

  /** Applies server state; returns false once the attempt is over. */
  const applyState = useCallback(
    (state: AttemptState): boolean => {
      setAttempt(state);
      clockOffsetRef.current = new Date(state.serverNow).getTime() - Date.now();
      if (state.status !== 'IN_PROGRESS') {
        finish(state.status, state.terminatedReason);
        return false;
      }
      return true;
    },
    [finish],
  );

  /** Handles the errors that end the session. Returns true if the error was one of them. */
  const handleSessionError = useCallback(
    (error: unknown): boolean => {
      if (!(error instanceof ApiError)) return false;
      if (error.code === 'EXAM_SESSION_REPLACED') {
        finishedRef.current = true;
        storeExamSessionToken(examId, null);
        cleanup();
        setStage({ kind: 'replaced' });
        return true;
      }
      if (error.code === 'EXAM_ATTEMPT_CLOSED') {
        finish(/time is up/i.test(error.message) ? 'AUTO_SUBMITTED' : /ended/i.test(error.message) ? 'TERMINATED' : 'SUBMITTED');
        return true;
      }
      return false;
    },
    [cleanup, examId, finish],
  );

  // Load the exam summary for the start screen.
  useEffect(() => {
    void getMyExam(examId)
      .then((exam) => {
        if (exam.canStart) {
          setStage({ kind: 'gate', exam });
        } else if (exam.attempt && exam.attempt.status !== 'IN_PROGRESS') {
          setStage({ kind: 'finished', status: exam.attempt.status, message: FINISH_MESSAGES[exam.attempt.status] });
        } else {
          setStage({
            kind: 'unavailable',
            message: exam.phase === 'UPCOMING' ? 'This exam has not opened yet. Come back at the start time.' : 'This exam is closed.',
          });
        }
      })
      .catch((error) =>
        setStage({
          kind: 'unavailable',
          message: error instanceof ApiError && error.statusCode === 404 ? 'This exam is not assigned to you.' : error instanceof Error ? error.message : 'Failed to load the exam',
        }),
      );
  }, [examId]);

  async function enableCamera(): Promise<void> {
    setCameraError(null);
    try {
      const stream = await requestCamera();
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraReady(true);
    } catch {
      setCameraError('Allow camera access in your browser settings, then try again. This exam needs a working camera.');
    }
  }

  async function begin(exam: StudentExam): Promise<void> {
    setIsStarting(true);
    try {
      if (exam.requireFullscreen && isFullscreenSupported()) {
        await document.documentElement.requestFullscreen().catch(() => undefined);
        setIsFullscreen(Boolean(document.fullscreenElement));
      }
      const started = await startExam(examId, readExamSessionToken(examId));
      storeExamSessionToken(examId, started.sessionToken);
      setPaper(started);
      setAnswers(started.answers);
      if (!applyState(started.attempt)) return;
      setStage({ kind: 'running' });
    } catch (error) {
      if (!handleSessionError(error)) showError(error instanceof Error ? error.message : 'Could not start the exam');
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    } finally {
      setIsStarting(false);
    }
  }

  const recordEvent = useCallback(
    (type: ProctorEventType, details?: Record<string, string | number | boolean>) => {
      if (finishedRef.current) return;
      if (bufferRef.current.push(type, details) && !SILENT_EVENTS.includes(type)) {
        showError(`Recorded: ${formatProctorEvent(type)}`);
      }
    },
    [showError],
  );

  useExamProctor({
    enabled: running,
    requireFullscreen: Boolean(paper?.exam.requireFullscreen),
    onEvent: recordEvent,
    onFullscreenChange: setIsFullscreen,
  });

  // Face checks on the stream the student enabled on the start screen.
  useEffect(() => {
    if (!running || !paper?.exam.requireWebcam || monitorRef.current) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) {
      recordEvent('CAMERA_UNAVAILABLE');
      return;
    }
    let cancelled = false;
    void startFaceMonitor(video, stream, {
      onFaces: (count) => {
        const signal = faceRef.current.update(count);
        if (signal) recordEvent(signal);
      },
      onCameraLost: () => recordEvent('CAMERA_UNAVAILABLE'),
    }).then((handle) => {
      if (cancelled) handle.stop();
      else monitorRef.current = handle;
    });
    return () => {
      cancelled = true;
    };
  }, [paper?.exam.requireWebcam, recordEvent, running]);

  // Send proctoring events.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const events = bufferRef.current.drain();
      if (events.length === 0) return;
      reportProctorEvents(attemptId, sessionToken, events)
        .then(applyState)
        .catch((error) => {
          if (!handleSessionError(error)) bufferRef.current.restore(events);
        });
    }, FLUSH_MS);
    return () => clearInterval(timer);
  }, [applyState, attemptId, handleSessionError, running, sessionToken]);

  const persistAnswer = useCallback(
    async (questionId: string, selected: string[]) => {
      pendingRef.current.set(questionId, selected);
      try {
        await saveExamAnswer(attemptId, questionId, sessionToken, selected);
        if (pendingRef.current.get(questionId) === selected) pendingRef.current.delete(questionId);
        setUnsaved((currentSet) => {
          const next = new Set(currentSet);
          if (!pendingRef.current.has(questionId)) next.delete(questionId);
          return next;
        });
      } catch (error) {
        if (handleSessionError(error)) return;
        setUnsaved((currentSet) => new Set(currentSet).add(questionId));
      }
    },
    [attemptId, handleSessionError, sessionToken],
  );

  // Heartbeat keeps the invigilator's "online" status fresh and retries unsaved answers.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      sendExamHeartbeat(attemptId, sessionToken)
        .then((state) => {
          if (!applyState(state)) return;
          for (const [questionId, selected] of pendingRef.current) void persistAnswer(questionId, selected);
        })
        .catch(handleSessionError);
    }, HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [applyState, attemptId, handleSessionError, persistAnswer, running, sessionToken]);

  /** `auto` is the timer-expiry submit: it retries with backoff instead of showing an error. */
  const submit = useCallback(async (auto = false) => {
    setIsSubmitting(true);
    try {
      const events = bufferRef.current.drain();
      if (events.length) await reportProctorEvents(attemptId, sessionToken, events).catch(() => undefined);
      await Promise.all([...pendingRef.current].map(([questionId, selected]) => persistAnswer(questionId, selected)));
      applyState(await submitExam(attemptId, sessionToken));
    } catch (error) {
      if (handleSessionError(error)) return;
      if (auto) {
        autoSubmitFailuresRef.current += 1;
        nextAutoSubmitAtRef.current = Date.now() + autoSubmitRetryDelayMs(autoSubmitFailuresRef.current);
      } else {
        showError(error instanceof Error ? error.message : 'Could not submit. Check your connection and try again.');
      }
    } finally {
      setIsSubmitting(false);
      setConfirmSubmit(false);
    }
  }, [applyState, attemptId, handleSessionError, persistAnswer, sessionToken, showError]);

  // Countdown; submits automatically when time runs out.
  const remaining = attempt ? remainingMs(attempt.deadlineAt, clockOffsetRef.current, now) : 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (running && remaining <= 0 && !isSubmitting && now >= nextAutoSubmitAtRef.current) void submit(true);
  }, [isSubmitting, now, remaining, running, submit]);

  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  const questions = useMemo(() => paper?.questions ?? [], [paper]);
  const question = questions[current];
  const answeredCount = useMemo(() => questions.filter((item) => (answers[item.id] ?? []).length > 0).length, [answers, questions]);

  function choose(optionId: string, checked: boolean): void {
    if (!question) return;
    const previous = answers[question.id] ?? [];
    const next =
      question.type === 'MULTIPLE_CHOICE'
        ? checked
          ? [...previous, optionId]
          : previous.filter((id) => id !== optionId)
        : [optionId];
    setAnswers((currentAnswers) => ({ ...currentAnswers, [question.id]: next }));
    void persistAnswer(question.id, next);
  }

  function clearAnswer(): void {
    if (!question) return;
    setAnswers((currentAnswers) => ({ ...currentAnswers, [question.id]: [] }));
    void persistAnswer(question.id, []);
  }

  const webcamRequired = stage.kind === 'gate' ? stage.exam.requireWebcam : Boolean(paper?.exam.requireWebcam);
  const showVideo = webcamRequired && (stage.kind === 'gate' || stage.kind === 'running');

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      {showVideo ? (
        <Box
          component="video"
          ref={videoRef}
          muted
          playsInline
          aria-label="Your camera"
          sx={
            stage.kind === 'running'
              ? { position: 'fixed', right: 16, bottom: 16, width: 128, height: 96, borderRadius: '12px', zIndex: 20, objectFit: 'cover', border: 2, borderColor: 'divider', bgcolor: 'common.black', transform: 'scaleX(-1)' }
              : { display: cameraReady ? 'block' : 'none', width: 240, height: 180, borderRadius: '12px', objectFit: 'cover', bgcolor: 'common.black', transform: 'scaleX(-1)', mx: 'auto' }
          }
        />
      ) : null}

      {stage.kind === 'loading' ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', pt: 12 }}>
          <CircularProgress aria-label="Loading exam" />
        </Box>
      ) : null}

      {stage.kind === 'unavailable' || stage.kind === 'finished' || stage.kind === 'replaced' ? (
        <Stack spacing={2.5} sx={{ maxWidth: 560, mx: 'auto', pt: { xs: 6, sm: 12 }, px: 2, textAlign: 'center' }}>
          <Typography variant="h5" component="h1" fontWeight={700}>
            {stage.kind === 'finished' ? 'Exam finished' : stage.kind === 'replaced' ? 'Exam opened somewhere else' : 'Exam unavailable'}
          </Typography>
          <Typography color="text.secondary">
            {stage.kind === 'replaced'
              ? 'This exam was opened in another tab or on another device, so this window was locked. Continue where you opened it last. Your invigilator can see this happened.'
              : stage.message}
          </Typography>
          <Button variant="contained" component={Link} href="/student/exams" sx={{ alignSelf: 'center' }}>
            Back to my exams
          </Button>
        </Stack>
      ) : null}

      {stage.kind === 'gate' ? (
        <Stack spacing={2.5} sx={{ maxWidth: 680, mx: 'auto', py: { xs: 3, sm: 6 }, px: 2 }}>
          <Box>
            <Typography variant="h5" component="h1" fontWeight={700}>
              {stage.exam.title}
            </Typography>
            <Typography color="text.secondary">
              {stage.exam.questionCount} questions · {formatMarks(stage.exam.totalMarks)} marks · {formatDuration(stage.exam.durationMinutes)}
            </Typography>
          </Box>
          {stage.exam.attempt?.status === 'IN_PROGRESS' ? (
            <Alert severity="info">You already started this exam. Your saved answers are kept and the timer kept running.</Alert>
          ) : null}
          {stage.exam.instructions ? (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                Instructions
              </Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                {stage.exam.instructions}
              </Typography>
            </Paper>
          ) : null}
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              Exam rules
            </Typography>
            <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2.5 }}>
              <Typography component="li" variant="body2">
                The timer starts when you begin and does not pause. Answers save automatically.
              </Typography>
              <Typography component="li" variant="body2">
                Switching tabs or windows, copying, pasting and opening the exam elsewhere are recorded and shown to your invigilator.
              </Typography>
              {stage.exam.requireFullscreen ? (
                <Typography component="li" variant="body2">
                  The exam runs in full screen. Leaving full screen is recorded.
                </Typography>
              ) : null}
              {stage.exam.requireWebcam ? (
                <Typography component="li" variant="body2">
                  Your camera stays on and checks that only you are in view. Video is processed on this device and is not uploaded.
                </Typography>
              ) : null}
              {stage.exam.violationLimit ? (
                <Typography component="li" variant="body2" fontWeight={600}>
                  Your attempt ends automatically after {stage.exam.violationLimit} recorded violations.
                </Typography>
              ) : null}
            </Stack>
          </Paper>
          {stage.exam.requireWebcam ? (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={1.5} alignItems="center">
                <Typography variant="subtitle2">Camera check</Typography>
                {cameraError ? <Alert severity="error" sx={{ width: '100%' }}>{cameraError}</Alert> : null}
                {cameraReady ? (
                  <Typography variant="body2" color="success.main">
                    Camera is on. Make sure your face is clearly visible.
                  </Typography>
                ) : (
                  <Button variant="outlined" startIcon={<VideocamOutlined />} onClick={() => void enableCamera()}>
                    Turn on camera
                  </Button>
                )}
              </Stack>
            </Paper>
          ) : null}
          <FormControlLabel
            control={<Checkbox checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />}
            label="I have read the rules and will not get help during the exam."
          />
          <Button
            variant="contained"
            size="large"
            disabled={!agreed || isStarting || (stage.exam.requireWebcam && !cameraReady)}
            onClick={() => void begin(stage.exam)}
          >
            {isStarting ? 'Starting…' : stage.exam.attempt ? 'Resume exam' : 'Begin exam'}
          </Button>
          <Button component={Link} href="/student/exams" sx={{ alignSelf: 'center' }}>
            Not now
          </Button>
        </Stack>
      ) : null}

      {running && question ? (
        <Box sx={{ userSelect: 'none', WebkitUserSelect: 'none' }}>
          <Paper
            square
            elevation={0}
            sx={{ position: 'sticky', top: 0, zIndex: 10, borderBottom: 1, borderColor: 'divider', px: { xs: 1.5, sm: 3 }, py: 1.25 }}
          >
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography fontWeight={700} noWrap sx={{ flex: 1, minWidth: 140 }}>
                {paper.exam.title}
              </Typography>
              <Chip size="small" label={`${answeredCount}/${questions.length} answered`} />
              <Chip
                size="small"
                icon={<GppMaybeOutlined />}
                color={attempt.violationCount ? 'warning' : 'default'}
                label={`Warnings ${attempt.violationCount}${attempt.violationLimit ? `/${attempt.violationLimit}` : ''}`}
              />
              <Chip
                icon={<TimerOutlined />}
                color={remaining < 5 * 60_000 ? 'error' : 'primary'}
                label={remaining > 0 ? formatCountdown(remaining) : 'Time is up · submitting…'}
                sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}
                aria-live="polite"
                aria-label={remaining > 0 ? `Time left ${formatCountdown(remaining)}` : 'Time is up. Submitting your answers.'}
              />
              <Button variant="contained" onClick={() => setConfirmSubmit(true)} disabled={isSubmitting}>
                Submit
              </Button>
            </Stack>
          </Paper>

          <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ maxWidth: 1100, mx: 'auto', p: { xs: 1.5, sm: 3 } }}>
            <Paper variant="outlined" sx={{ flex: 1, p: { xs: 2, sm: 3 } }}>
              <Stack direction="row" justifyContent="space-between" spacing={1}>
                <Typography variant="caption" color="text.secondary">
                  Question {question.number} of {questions.length} · {formatMarks(question.marks)} mark{question.marks === 1 ? '' : 's'}
                  {question.negativeMarks ? ` · −${formatMarks(question.negativeMarks)} if wrong` : ''}
                  {question.type === 'MULTIPLE_CHOICE' ? ' · select all that apply' : ''}
                </Typography>
                {unsaved.has(question.id) ? (
                  <Typography variant="caption" color="warning.main">
                    Not saved yet — retrying
                  </Typography>
                ) : null}
              </Stack>
              <Typography variant="h6" component="h2" sx={{ whiteSpace: 'pre-wrap', my: 2, fontWeight: 500 }}>
                {question.text}
              </Typography>
              <Stack spacing={1} role={question.type === 'MULTIPLE_CHOICE' ? 'group' : 'radiogroup'} aria-label="Answer options">
                {question.options.map((option) => {
                  const selected = (answers[question.id] ?? []).includes(option.id);
                  return (
                    <Paper
                      key={option.id}
                      variant="outlined"
                      sx={{ px: 1, borderColor: selected ? 'primary.main' : 'divider', borderWidth: selected ? 2 : 1 }}
                    >
                      <FormControlLabel
                        sx={{ width: '100%', m: 0, py: 0.5 }}
                        control={
                          question.type === 'MULTIPLE_CHOICE' ? (
                            <Checkbox checked={selected} onChange={(event) => choose(option.id, event.target.checked)} />
                          ) : (
                            <Radio checked={selected} onChange={() => choose(option.id, true)} />
                          )
                        }
                        label={option.text}
                      />
                    </Paper>
                  );
                })}
              </Stack>
              <Stack direction="row" spacing={1} sx={{ mt: 2.5 }} flexWrap="wrap" useFlexGap>
                <Button disabled={current === 0} onClick={() => setCurrent((index) => index - 1)}>
                  Previous
                </Button>
                <Button
                  variant="contained"
                  disabled={current === questions.length - 1}
                  onClick={() => setCurrent((index) => index + 1)}
                >
                  Next
                </Button>
                <Box sx={{ flex: 1 }} />
                <Button
                  startIcon={<FlagOutlined />}
                  color={flagged.has(question.id) ? 'warning' : 'inherit'}
                  onClick={() =>
                    setFlagged((currentSet) => {
                      const next = new Set(currentSet);
                      if (next.has(question.id)) next.delete(question.id);
                      else next.add(question.id);
                      return next;
                    })
                  }
                >
                  {flagged.has(question.id) ? 'Marked for review' : 'Mark for review'}
                </Button>
                <Button color="inherit" disabled={!(answers[question.id] ?? []).length} onClick={clearAnswer}>
                  Clear answer
                </Button>
              </Stack>
            </Paper>

            <Paper variant="outlined" sx={{ p: 2, width: { md: 260 }, alignSelf: 'flex-start' }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Questions
              </Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(40px, 1fr))', gap: 0.75 }}>
                {questions.map((item, index) => {
                  const answered = (answers[item.id] ?? []).length > 0;
                  return (
                    <Button
                      key={item.id}
                      size="small"
                      variant={answered ? 'contained' : 'outlined'}
                      color={flagged.has(item.id) ? 'warning' : 'primary'}
                      onClick={() => setCurrent(index)}
                      aria-label={`Question ${item.number}${answered ? ', answered' : ''}${flagged.has(item.id) ? ', marked for review' : ''}`}
                      aria-current={index === current ? 'step' : undefined}
                      sx={{ minWidth: 0, px: 0, outline: index === current ? '2px solid' : 'none', outlineColor: 'text.primary', outlineOffset: 1 }}
                    >
                      {item.number}
                    </Button>
                  );
                })}
              </Box>
              <Stack spacing={0.5} sx={{ mt: 1.5 }}>
                <Typography variant="caption" color="text.secondary">
                  Filled: answered · Orange: marked for review
                </Typography>
                {unsaved.size ? (
                  <Typography variant="caption" color="warning.main">
                    {unsaved.size} answer{unsaved.size === 1 ? '' : 's'} waiting to save
                  </Typography>
                ) : (
                  <Typography variant="caption" color="success.main" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <CheckOutlined sx={{ fontSize: 14 }} /> All answers saved
                  </Typography>
                )}
              </Stack>
            </Paper>
          </Stack>

          {paper.exam.requireFullscreen && isFullscreenSupported() && !isFullscreen ? (
            <Box
              role="dialog"
              aria-modal="true"
              aria-label="Return to full screen"
              sx={{ position: 'fixed', inset: 0, zIndex: 30, bgcolor: 'background.default', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 3 }}
            >
              <Stack spacing={2} sx={{ maxWidth: 440, textAlign: 'center' }}>
                <Typography variant="h6" component="p">
                  You left full screen
                </Typography>
                <Typography color="text.secondary">This was recorded. The timer is still running — go back to continue.</Typography>
                <Button
                  variant="contained"
                  startIcon={<FullscreenOutlined />}
                  onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}
                >
                  Return to full screen
                </Button>
              </Stack>
            </Box>
          ) : null}

          <ConfirmDialog
            open={confirmSubmit}
            title="Submit your exam?"
            description={
              answeredCount < questions.length
                ? `You have ${questions.length - answeredCount} unanswered question${questions.length - answeredCount === 1 ? '' : 's'}. You cannot change answers after submitting.`
                : 'You cannot change answers after submitting.'
            }
            confirmLabel="Submit"
            isConfirming={isSubmitting}
            onConfirm={() => void submit(false)}
            onCancel={() => setConfirmSubmit(false)}
          />
        </Box>
      ) : null}
    </Box>
  );
}
