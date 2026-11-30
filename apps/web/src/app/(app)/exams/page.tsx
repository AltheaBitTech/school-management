'use client';

import AddOutlined from '@mui/icons-material/AddOutlined';
import QuizOutlined from '@mui/icons-material/QuizOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { AppTable, EmptyState, LoadingState, TableIconLink, TablePaginationBar } from '@/components/ui/AppTable';
import { ListPageShell } from '@/components/ui/ListPageShell';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import { formatEventDateTime } from '@/lib/events/events-client';
import {
  EXAM_STATUSES,
  formatDuration,
  formatExamPhase,
  formatMarks,
  listExams,
  type ExamStatus,
  type ExamSummary,
} from '@/lib/exams/exams-client';
import { getCurrentOrganization } from '@/lib/organizations/organizations-client';

const STATUS_LABELS: Record<ExamStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  CANCELLED: 'Cancelled',
  ARCHIVED: 'Archived',
};

export default function ExamsPage() {
  const canManage = useCan('exam.manage');
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [status, setStatus] = useState<ExamStatus | ''>('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [timezone, setTimezone] = useState('UTC');
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void getCurrentOrganization()
      .then((organization) => setTimezone(organization.timezone))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);
    listExams({ page, pageSize: 25, status: status || undefined, search: debouncedSearch || undefined })
      .then((response) => {
        if (cancelled) return;
        setExams(response.data);
        setTotalPages(response.meta.totalPages);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
        else setErrorMessage(error instanceof Error ? error.message : 'Failed to load exams');
      })
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, page, status]);

  if (isForbidden) return <ForbiddenState />;

  const newButton = canManage ? (
    <Button component={Link} href="/exams/new" variant="contained" startIcon={<AddOutlined />}>
      New exam
    </Button>
  ) : undefined;

  return (
    <ListPageShell
      title="Online exams"
      description="Objective exams with automatic marking and browser proctoring."
      icon={QuizOutlined}
      actions={newButton}
      filters={
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <TextField label="Search title or subject" value={search} onChange={(event) => setSearch(event.target.value)} sx={{ minWidth: 260 }} />
          <TextField
            select
            label="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as ExamStatus | '');
              setPage(1);
            }}
            sx={{ minWidth: 180 }}
          >
            <MenuItem value="">All statuses</MenuItem>
            {EXAM_STATUSES.map((item) => (
              <MenuItem key={item} value={item}>
                {STATUS_LABELS[item]}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      }
      footer={totalPages > 1 ? <TablePaginationBar page={page} totalPages={totalPages} onPageChange={setPage} /> : undefined}
    >
      {errorMessage && !isLoading ? <Alert severity="error">{errorMessage}</Alert> : null}
      {isLoading ? <LoadingState label="Loading exams" columnCount={6} /> : null}
      {!isLoading && !errorMessage && exams.length === 0 ? (
        <EmptyState
          icon={QuizOutlined}
          message={
            status || debouncedSearch
              ? 'No exams match these filters.'
              : canManage
                ? 'No exams yet. Create one, add questions and assign it to students.'
                : 'No exams yet.'
          }
          action={!status && !debouncedSearch ? newButton : undefined}
        />
      ) : null}
      {!isLoading && exams.length > 0 ? (
        <AppTable aria-label="Exams">
          <TableHead>
            <TableRow>
              <TableCell>Exam</TableCell>
              <TableCell>Opens</TableCell>
              <TableCell>Duration</TableCell>
              <TableCell>Questions</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Open</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {exams.map((exam) => (
              <TableRow key={exam.id} hover>
                <TableCell>
                  <Typography variant="body2" fontWeight={600} component={Link} href={`/exams/${exam.id}`} sx={{ color: 'text.primary', textDecoration: 'none' }}>
                    {exam.title}
                  </Typography>
                  {exam.subject ? (
                    <Typography variant="caption" color="text.secondary" display="block">
                      {exam.subject}
                    </Typography>
                  ) : null}
                </TableCell>
                <TableCell>{formatEventDateTime(exam.startAt, timezone)}</TableCell>
                <TableCell>{formatDuration(exam.durationMinutes)}</TableCell>
                <TableCell>
                  {exam.questionCount} · {formatMarks(exam.totalMarks)} marks
                </TableCell>
                <TableCell>
                  <StatusChip status={exam.phase} label={formatExamPhase(exam.phase)} />
                </TableCell>
                <TableCell align="right">
                  <TableIconLink href={`/exams/${exam.id}`} label="Open exam" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AppTable>
      ) : null}
    </ListPageShell>
  );
}
