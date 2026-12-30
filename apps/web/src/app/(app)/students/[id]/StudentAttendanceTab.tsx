'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { DateField } from '@/components/ui/DateField';
import Typography from '@mui/material/Typography';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AppTable } from '@/components/ui/AppTable';
import { ApiError } from '@/lib/api/client';
import { localDateToday } from '@/lib/forms/validators';
import {
  formatStudentAttendanceStatus,
  getStudentAttendanceHistory,
  type StudentAttendanceHistory,
  type StudentAttendanceStatus,
} from '@/lib/student-attendance/student-attendance-client';

const STATUS_COLORS: Record<StudentAttendanceStatus, 'success' | 'error' | 'warning' | 'info'> = {
  PRESENT: 'success',
  ABSENT: 'error',
  HALF_DAY: 'warning',
  ON_LEAVE: 'info',
};

function quickRanges(today: string): Array<{ label: string; from: string }> {
  const daysBack = (days: number) => {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - (days - 1));
    return date.toISOString().slice(0, 10);
  };
  return [
    { label: 'Last 30 days', from: daysBack(30) },
    { label: 'Last 90 days', from: daysBack(90) },
    { label: 'This year', from: `${today.slice(0, 4)}-01-01` },
  ];
}

interface StudentAttendanceTabProps {
  studentId: string;
}

export function StudentAttendanceTab({ studentId }: StudentAttendanceTabProps) {
  const searchParams = useSearchParams();
  const [from, setFrom] = useState(searchParams.get('from') ?? '');
  const [to, setTo] = useState(searchParams.get('to') ?? '');
  const [history, setHistory] = useState<StudentAttendanceHistory | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    if (from && to && from > to) {
      setHistory(null);
      setIsLoading(false);
      return undefined;
    }

    getStudentAttendanceHistory(studentId, { from: from || undefined, to: to || undefined })
      .then((result) => {
        if (cancelled) return;
        setHistory(result);
        // Show the server's default range in the pickers the first time.
        if (!from) setFrom(result.from);
        if (!to) setTo(result.to);
      })
      .catch((error) => {
        if (cancelled) return;
        setHistory(null);
        setErrorMessage(
          error instanceof ApiError && error.statusCode === 403
            ? 'You do not have permission to view this student’s attendance.'
            : error instanceof Error
              ? error.message
              : 'Attendance could not be loaded.',
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId, from, to]);

  const today = localDateToday();
  const summary = history?.summary;
  const rangeInvalid = Boolean(from && to && from > to);
  // Every calendar day in the range, newest first, so unmarked days are visible too.
  const days = useMemo(() => {
    if (!history || rangeInvalid) return [];
    const byDate = new Map(history.records.map((record) => [record.date, record]));
    const list: Array<{ date: string; record: (typeof history.records)[number] | null }> = [];
    const cursor = new Date(`${history.to}T00:00:00Z`);
    const start = new Date(`${history.from}T00:00:00Z`);
    while (cursor >= start && list.length < 400) {
      const key = cursor.toISOString().slice(0, 10);
      list.push({ date: key, record: byDate.get(key) ?? null });
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return list;
  }, [history, rangeInvalid]);

  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between">
            <Typography variant="h6">Attendance</Typography>
            <Stack direction="row" spacing={1.5}>
              <DateField
                label="From"
                type="date"
                size="small"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                InputLabelProps={{ shrink: true }}
              />
              <DateField
                label="To"
                type="date"
                size="small"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                InputLabelProps={{ shrink: true }}
                error={rangeInvalid}
                helperText={rangeInvalid ? 'To date cannot be earlier than From date.' : undefined}
              />
            </Stack>
          </Stack>

          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap role="group" aria-label="Quick date ranges">
            {quickRanges(today).map((range) => {
              const selected = from === range.from && to === today;
              return (
                <Button
                  key={range.label}
                  size="small"
                  variant={selected ? 'contained' : 'outlined'}
                  aria-pressed={selected}
                  onClick={() => {
                    setFrom(range.from);
                    setTo(today);
                  }}
                >
                  {range.label}
                </Button>
              );
            })}
          </Stack>

          {rangeInvalid ? <Alert severity="warning">To date cannot be earlier than From date.</Alert> : null}
          {isLoading ? <CircularProgress size={22} aria-label="Loading attendance" /> : null}
          {errorMessage ? <Alert severity="warning">{errorMessage}</Alert> : null}

          {!isLoading && summary ? (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Chip
                color="primary"
                label={`Attendance ${summary.percentage === null ? '—' : `${summary.percentage}%`}`}
              />
              <Chip variant="outlined" label={`Present ${summary.present}`} />
              <Chip variant="outlined" label={`Absent ${summary.absent}`} />
              <Chip variant="outlined" label={`Half day ${summary.halfDay}`} />
              <Chip variant="outlined" label={`On leave ${summary.onLeave}`} />
              <Chip variant="outlined" label={`Marked days ${summary.total}`} />
            </Stack>
          ) : null}
          {!isLoading && history ? (
            <Typography variant="caption" color="text.secondary">
              Every day from {history.from} to {history.to} is listed. Days without a record show as Not marked. Sundays and holidays may be unmarked.
            </Typography>
          ) : null}

          {!isLoading && history && days.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No attendance was marked for this student in this period.
            </Typography>
          ) : null}

          {!isLoading && history && days.length > 0 ? (
            <AppTable aria-label="Attendance records" minWidth={480}>
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Section</TableCell>
                  <TableCell>Remarks</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {days.map(({ date, record }) => (
                  <TableRow key={date}>
                    <TableCell>{date}</TableCell>
                    <TableCell>
                      {record ? (
                        <Chip
                          size="small"
                          color={STATUS_COLORS[record.status]}
                          label={formatStudentAttendanceStatus(record.status)}
                        />
                      ) : (
                        <Chip size="small" variant="outlined" label="Not marked" />
                      )}
                    </TableCell>
                    <TableCell>{record?.sectionLabel ?? '—'}</TableCell>
                    <TableCell>{record?.remarks?.trim() || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AppTable>
          ) : null}

        </Stack>
      </CardContent>
    </Card>
  );
}
