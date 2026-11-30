'use client';

import GppMaybeOutlined from '@mui/icons-material/GppMaybeOutlined';
import GroupsOutlined from '@mui/icons-material/GroupsOutlined';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import TaskAltOutlined from '@mui/icons-material/TaskAltOutlined';
import WifiTetheringOutlined from '@mui/icons-material/WifiTetheringOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid2';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { AppTable, EmptyState, LoadingState, TableIconLink, TablePaginationBar } from '@/components/ui/AppTable';
import { StatTile } from '@/components/ui/StatTile';
import { StatusChip } from '@/components/ui/StatusChip';
import { formatEventDateTime } from '@/lib/events/events-client';
import {
  formatMarks,
  formatProctorEvent,
  formatRosterState,
  getExamRoster,
  type ExamPhase,
  type ExamRoster,
  type RosterFilter,
  type RosterSort,
} from '@/lib/exams/exams-client';

const POLL_MS = 10_000;
const FILTERS: { value: RosterFilter | ''; label: string }[] = [
  { value: '', label: 'Everyone' },
  { value: 'FLAGGED', label: 'With violations' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'NOT_STARTED', label: 'Not started' },
  { value: 'FINISHED', label: 'Finished' },
  { value: 'TERMINATED', label: 'Ended early' },
];

interface ExamMonitorPanelProps {
  examId: string;
  phase: ExamPhase;
  questionCount: number;
  timezone: string;
}

export function ExamMonitorPanel({ examId, phase, questionCount, timezone }: ExamMonitorPanelProps) {
  const [roster, setRoster] = useState<ExamRoster | null>(null);
  const [filter, setFilter] = useState<RosterFilter | ''>('');
  const [sort, setSort] = useState<RosterSort>(phase === 'LIVE' ? 'violations' : 'name');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await getExamRoster(examId, { filter: filter || undefined, sort, page, pageSize: 100 });
      setRoster(next);
      setErrorMessage(null);
      setUpdatedAt(new Date());
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to load the roster');
    } finally {
      setIsLoading(false);
    }
  }, [examId, filter, sort, page]);

  useEffect(() => {
    setIsLoading(true);
    void load();
    if (phase !== 'LIVE') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load, phase]);

  const summary = roster?.summary;

  return (
    <Stack spacing={2.5}>
      {phase === 'LIVE' ? (
        <Alert severity="info" icon={<WifiTetheringOutlined />}>
          Live — refreshes every 10 seconds{updatedAt ? `, last at ${updatedAt.toLocaleTimeString()}` : ''}.
        </Alert>
      ) : null}
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      {summary?.rosterTruncated ? (
        <Alert severity="warning">This exam is assigned to more students than the monitor can list. Narrow the assignment.</Alert>
      ) : null}

      {summary ? (
        <Grid container spacing={2}>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatTile label="Assigned" value={String(summary.assigned)} icon={GroupsOutlined} detail={`${summary.notStarted} not started`} />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatTile
              label="In progress"
              value={String(summary.inProgress)}
              icon={WifiTetheringOutlined}
              tone="secondary"
              detail={`${summary.online} online now`}
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatTile
              label="Finished"
              value={String(summary.finished)}
              icon={TaskAltOutlined}
              tone="success"
              detail={`${summary.terminated} ended early`}
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <StatTile label="Need review" value={String(summary.flagged)} icon={GppMaybeOutlined} tone="warning" detail="Have violations" />
          </Grid>
        </Grid>
      ) : null}

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Stack spacing={1.5}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
              <TextField
                select
                label="Show"
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value as RosterFilter | '');
                  setPage(1);
                }}
                sx={{ minWidth: 180 }}
              >
                {FILTERS.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField select label="Sort by" value={sort} onChange={(event) => setSort(event.target.value as RosterSort)} sx={{ minWidth: 160 }}>
                <MenuItem value="violations">Most violations</MenuItem>
                <MenuItem value="name">Name</MenuItem>
                <MenuItem value="score">Highest score</MenuItem>
              </TextField>
              <Box sx={{ flex: 1 }} />
              <Button startIcon={<RefreshOutlined />} onClick={() => void load()}>
                Refresh
              </Button>
            </Stack>

            {isLoading && !roster ? <LoadingState label="Loading roster" columnCount={6} /> : null}
            {roster && roster.data.length === 0 ? (
              <EmptyState icon={GroupsOutlined} message={filter ? 'No students match this filter.' : 'No students are assigned to this exam.'} />
            ) : null}
            {roster && roster.data.length > 0 ? (
              <AppTable aria-label="Exam roster" minWidth={760}>
                <TableHead>
                  <TableRow>
                    <TableCell>Student</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Answered</TableCell>
                    <TableCell>Violations</TableCell>
                    <TableCell>Score</TableCell>
                    <TableCell align="right">Details</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {roster.data.map((row) => (
                    <TableRow key={row.studentId} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {row.studentName}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {row.studentCode}
                          {row.groupLabel ? ` · ${row.groupLabel}` : ''}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                          <StatusChip status={row.state} label={formatRosterState(row.state)} />
                          {row.state === 'IN_PROGRESS' ? (
                            <Chip
                              size="small"
                              variant="outlined"
                              color={row.online ? 'success' : 'default'}
                              label={row.online ? 'Online' : 'Offline'}
                            />
                          ) : null}
                          {row.reviewOutcome ? (
                            <StatusChip status={row.reviewOutcome} label={row.reviewOutcome === 'MISCONDUCT' ? 'Misconduct' : 'Cleared'} />
                          ) : null}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        {row.state === 'NOT_STARTED' ? '—' : `${row.answeredCount} / ${questionCount}`}
                      </TableCell>
                      <TableCell>
                        <Typography
                          variant="body2"
                          fontWeight={row.violationCount ? 700 : 400}
                          color={row.violationCount ? 'warning.main' : 'text.secondary'}
                        >
                          {row.violationCount}
                          {roster.exam.violationLimit ? ` / ${roster.exam.violationLimit}` : ''}
                        </Typography>
                      </TableCell>
                      <TableCell>{row.score === null ? '—' : `${formatMarks(row.score)} / ${formatMarks(roster.exam.totalMarks)}`}</TableCell>
                      <TableCell align="right">
                        {row.attemptId ? <TableIconLink href={`/exams/${examId}/attempts/${row.attemptId}`} label="Open attempt" /> : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </AppTable>
            ) : null}
            {roster && roster.meta.totalPages > 1 ? (
              <TablePaginationBar page={page} totalPages={roster.meta.totalPages} onPageChange={setPage} />
            ) : null}
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="subtitle1" sx={{ mb: 1 }}>
              Latest violations
            </Typography>
            {roster?.recentViolations.length ? (
              <List dense disablePadding>
                {roster.recentViolations.map((event) => (
                  <ListItem key={event.id} disableGutters divider>
                    <ListItemText
                      primary={`${event.studentName}: ${formatProctorEvent(event.type)}`}
                      secondary={formatEventDateTime(event.occurredAt, timezone)}
                    />
                  </ListItem>
                ))}
              </List>
            ) : (
              <Typography variant="body2" color="text.secondary">
                Nothing recorded yet.
              </Typography>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Stack>
  );
}
