'use client';

import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CircularProgress from '@mui/material/CircularProgress';
import MenuItem from '@mui/material/MenuItem';
import Pagination from '@mui/material/Pagination';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { DateField } from '@/components/ui/DateField';
import Typography from '@mui/material/Typography';
import type { ChangeEvent } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AttendanceFeatureGate } from '@/components/features/AttendanceFeatureGate';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { PageHeader } from '@/components/ui/PageHeader';
import { ReportExportCsvButton } from '@/components/ui/ReportExportCsvButton';
import { ReportFilterPanel } from '@/components/ui/ReportFilterPanel';
import {
  ATTENDANCE_STATUS_OPTIONS,
  formatAttendanceStatus,
  type AttendanceStatus,
} from '@/lib/attendance/attendance-client';
import { listDepartments, type Department } from '@/lib/departments/departments-client';
import { isAttendanceReportForbiddenError } from '@/lib/reports/attendance-report-errors';
import { getAttendanceReport, type AttendanceReport } from '@/lib/reports/attendance-reports-client';
import { ResponsiveTable } from '@/components/ui/AppTable';

function formatPercentage(value: number | null): string {
  if (value === null) {
    return '—';
  }
  return `${value}%`;
}

function WeekAttendanceGrid({
  records,
  startDate,
  endDate,
}: {
  records: AttendanceReport['data'];
  startDate: string;
  endDate: string;
}) {
  const days: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00`);
  const last = new Date(`${endDate}T00:00:00`);
  while (cursor <= last && days.length < 7) {
    if (cursor.getDay() !== 0) {
      const month = String(cursor.getMonth() + 1).padStart(2, '0');
      const day = String(cursor.getDate()).padStart(2, '0');
      days.push(`${cursor.getFullYear()}-${month}-${day}`);
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  const rows = new Map<string, { name: string; byDate: Record<string, string> }>();
  for (const record of records) {
    const row = rows.get(record.staffId) ?? { name: record.staffName, byDate: {} };
    const code =
      record.status === 'PRESENT' ? 'P' : record.status === 'ABSENT' ? 'A' : record.status === 'ON_LEAVE' ? 'L' : '·';
    row.byDate[record.attendanceDate] = code;
    rows.set(record.staffId, row);
  }
  if (rows.size === 0 || days.length === 0) {
    return null;
  }
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        Week view
      </Typography>
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
        P present, A absent, L leave. This grid uses the records on this page.
      </Typography>
      <ResponsiveTable size="small" mobileCards={false}>
        <TableHead>
          <TableRow>
            <TableCell>Name</TableCell>
            {days.map((day) => (
              <TableCell key={day}>{labels[new Date(`${day}T00:00:00`).getDay()]}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {[...rows.entries()].map(([staffId, row]) => (
            <TableRow key={staffId}>
              <TableCell>{row.name}</TableCell>
              {days.map((day) => (
                <TableCell key={day}>{row.byDate[day] ?? '—'}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </ResponsiveTable>
    </Box>
  );
}

function AttendanceReportPageContent() {
  const searchParams = useSearchParams();
  const initialDate = searchParams.get('date') ?? '';

  const [report, setReport] = useState<AttendanceReport | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [date, setDate] = useState(initialDate);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState<AttendanceStatus | ''>('');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [departmentError, setDepartmentError] = useState<string | null>(null);

  function applyPreset(kind: 'day' | 'week' | 'month'): void {
    const today = new Date();
    const iso = (value: Date) => {
      const month = String(value.getMonth() + 1).padStart(2, '0');
      const day = String(value.getDate()).padStart(2, '0');
      return `${value.getFullYear()}-${month}-${day}`;
    };
    setPage(1);
    if (kind === 'day') {
      setDate(iso(today));
      setStartDate('');
      setEndDate('');
      return;
    }
    const start = new Date(today);
    if (kind === 'week') {
      start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    } else {
      start.setDate(1);
    }
    setDate('');
    setStartDate(iso(start));
    setEndDate(iso(today));
  }

  const queryParams = useMemo(() => {
    if (date) {
      return { date, departmentId: departmentId || undefined, status: status || undefined, page, pageSize: 25 };
    }
    return {
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      departmentId: departmentId || undefined,
      status: status || undefined,
      page,
      pageSize: 25,
    };
  }, [date, departmentId, endDate, page, startDate, status]);

  useEffect(() => {
    void listDepartments({ page: 1, pageSize: 100, status: 'ACTIVE' })
      .then((response) => setDepartments(response.data))
      .catch((error) =>
        setDepartmentError(error instanceof Error ? error.message : 'Failed to load departments'),
      );
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load(): Promise<void> {
      setIsLoading(true);
      setErrorMessage(null);
      setIsForbidden(false);
      try {
        const response = await getAttendanceReport(queryParams);
        if (!cancelled) {
          setReport(response);
        }
      } catch (error) {
        if (cancelled) return;
        if (isAttendanceReportForbiddenError(error)) {
          setIsForbidden(true);
        } else {
          setErrorMessage(
            error instanceof Error ? error.message : 'Failed to load attendance report',
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [queryParams]);

  function updateFilter(setter: (value: string) => void) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setter(event.target.value);
      setPage(1);
    };
  }

  if (isForbidden) {
    return <ForbiddenState />;
  }

  const summary = report?.summary;
  const isEmpty = !isLoading && report && report.data.length === 0;

  return (
    <Stack spacing={3}>
      <PageHeader
        icon={FactCheckOutlined}
        title="Attendance report"
        description="Staff attendance summary and records for your organization. Dates use your institution calendar (organization timezone)."
        actions={
          <ReportExportCsvButton
            exportPath="/reports/attendance/export.csv"
            queryParams={queryParams}
            filename="attendance-report.csv"
            rowCount={report?.data.length ?? 0}
            onError={setErrorMessage}
          />
        }
      />

      <ReportFilterPanel>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ width: '100%' }}>
          <Button
            size="small"
            variant={date && !startDate ? 'contained' : 'outlined'}
            onClick={() => applyPreset('day')}
          >
            Daily
          </Button>
          <Button size="small" variant="outlined" onClick={() => applyPreset('week')}>
            Weekly
          </Button>
          <Button size="small" variant="outlined" onClick={() => applyPreset('month')}>
            Monthly
          </Button>
        </Stack>
        <DateField
          label="Date (single day)"
          type="date"
          value={date}
          onChange={(event) => {
            setDate(event.target.value);
            setStartDate('');
            setEndDate('');
            setPage(1);
          }}
          InputLabelProps={{ shrink: true }}
          helperText="Leave empty to use a range or today"
        />
        <DateField
          label="From"
          type="date"
          value={startDate}
          disabled={Boolean(date)}
          onChange={updateFilter(setStartDate)}
          InputLabelProps={{ shrink: true }}
        />
        <DateField
          label="To"
          type="date"
          value={endDate}
          disabled={Boolean(date)}
          onChange={updateFilter(setEndDate)}
          InputLabelProps={{ shrink: true }}
        />
        <TextField
          select
          label="Department"
          value={departmentId}
          onChange={updateFilter(setDepartmentId)}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value="">All departments</MenuItem>
          {departments.map((department) => (
            <MenuItem key={department.id} value={department.id}>
              {department.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label="Status"
          value={status}
          onChange={updateFilter((value) => setStatus(value as AttendanceStatus | ''))}
          sx={{ minWidth: 180 }}
        >
          <MenuItem value="">All statuses</MenuItem>
          {ATTENDANCE_STATUS_OPTIONS.map((item) => (
            <MenuItem key={item} value={item}>
              {formatAttendanceStatus(item)}
            </MenuItem>
          ))}
        </TextField>
      </ReportFilterPanel>

      {departmentError && <Alert severity="warning">{departmentError}</Alert>}
      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

      {isLoading ? (
        <CircularProgress />
      ) : !report ? (
        <Alert severity="info">Attendance report is unavailable.</Alert>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary">
            Period: {summary?.fromDate}
            {summary && summary.fromDate !== summary.toDate ? ` – ${summary.toDate}` : ''}
            {summary?.timezone ? ` (${summary.timezone})` : ''}
            {summary?.scope === 'single_day'
              ? ' · Single-day % = present ÷ active staff'
              : ' · Range % = present ÷ marked staff-days'}
          </Typography>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Card sx={{ flex: 1 }}>
              <CardContent>
                <Typography color="text.secondary" variant="body2">Present</Typography>
                <Typography variant="h5">{summary?.present ?? 0}</Typography>
              </CardContent>
            </Card>
            <Card sx={{ flex: 1 }}>
              <CardContent>
                <Typography color="text.secondary" variant="body2">Absent</Typography>
                <Typography variant="h5">{summary?.absent ?? 0}</Typography>
              </CardContent>
            </Card>
            <Card sx={{ flex: 1 }}>
              <CardContent>
                <Typography color="text.secondary" variant="body2">Unmarked</Typography>
                <Typography variant="h5">
                  {summary?.unmarked === null ? '—' : summary?.unmarked ?? 0}
                </Typography>
              </CardContent>
            </Card>
            <Card sx={{ flex: 1 }}>
              <CardContent>
                <Typography color="text.secondary" variant="body2">Attendance %</Typography>
                <Typography variant="h5">{formatPercentage(summary?.attendancePercentage ?? null)}</Typography>
              </CardContent>
            </Card>
          </Stack>

          {report.breakdown.byDepartment.length > 0 ? (
            <Box>
              <Typography variant="h6" gutterBottom>By department</Typography>
              <ResponsiveTable size="small" mobileCards={false}>
                <TableHead>
                  <TableRow>
                    <TableCell>Department</TableCell>
                    <TableCell>Marked</TableCell>
                    <TableCell>Present</TableCell>
                    <TableCell>Absent</TableCell>
                    <TableCell>% present (marked)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {report.breakdown.byDepartment.map((row) => (
                    <TableRow key={row.departmentId ?? 'unassigned'}>
                      <TableCell>{row.departmentName}</TableCell>
                      <TableCell>{row.total}</TableCell>
                      <TableCell>{row.present}</TableCell>
                      <TableCell>{row.absent}</TableCell>
                      <TableCell>{formatPercentage(row.attendancePercentage)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </ResponsiveTable>
            </Box>
          ) : null}

          {!date && startDate && endDate ? (
            <WeekAttendanceGrid records={report.data} startDate={startDate} endDate={endDate} />
          ) : null}

          {isEmpty ? (
            <Alert severity="info">No staff attendance records match the selected filters.</Alert>
          ) : (
            <>
              <ResponsiveTable size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Staff</TableCell>
                    <TableCell>Department</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Check-in</TableCell>
                    <TableCell>Check-out</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {report.data.map((record) => (
                    <TableRow key={record.id}>
                      <TableCell>{record.attendanceDate}</TableCell>
                      <TableCell>
                        {record.staffName}
                        <Typography variant="caption" display="block" color="text.secondary">
                          {record.employeeCode}
                        </Typography>
                      </TableCell>
                      <TableCell>{record.departmentName ?? '—'}</TableCell>
                      <TableCell>{formatAttendanceStatus(record.status)}</TableCell>
                      <TableCell>
                        {record.checkInAt
                          ? new Date(record.checkInAt).toLocaleString(undefined, {
                              timeZone: summary?.timezone ?? 'UTC',
                            })
                          : '—'}
                      </TableCell>
                      <TableCell>
                        {record.checkOutAt
                          ? new Date(record.checkOutAt).toLocaleString(undefined, {
                              timeZone: summary?.timezone ?? 'UTC',
                            })
                          : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </ResponsiveTable>
              {report.meta.totalPages > 1 && (
                <Pagination
                  count={report.meta.totalPages}
                  page={report.meta.page}
                  onChange={(_, nextPage) => setPage(nextPage)}
                />
              )}
            </>
          )}
        </>
      )}
    </Stack>
  );
}

export default function AttendanceReportPage() {
  return (
    <AttendanceFeatureGate>
      <AttendanceReportPageContent />
    </AttendanceFeatureGate>
  );
}
