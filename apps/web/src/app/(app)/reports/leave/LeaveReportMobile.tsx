'use client';

import ApartmentOutlined from '@mui/icons-material/ApartmentOutlined';
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined';
import CancelOutlined from '@mui/icons-material/CancelOutlined';
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined';
import EventAvailableOutlined from '@mui/icons-material/EventAvailableOutlined';
import ExpandMoreOutlined from '@mui/icons-material/ExpandMoreOutlined';
import HourglassEmptyOutlined from '@mui/icons-material/HourglassEmptyOutlined';
import PersonOffOutlined from '@mui/icons-material/PersonOffOutlined';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ElementType, ReactNode } from 'react';
import { StatusChip } from '@/components/ui/StatusChip';
import { formatLeaveStatus } from '@/lib/leave/leave-client';
import type { LeaveReport, LeaveReportDepartmentRow, LeaveReportRecord } from '@/lib/reports/leave-reports-client';

const days = (count: number) => `${count} day${count === 1 ? '' : 's'}`;

function shortDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function Detail({ icon: Icon, children }: { icon: ElementType; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ color: 'text.secondary' }}>
      <Icon sx={{ fontSize: 16 }} />
      <Typography variant="body2">{children}</Typography>
    </Stack>
  );
}

export function LeaveSummaryMobile({ summary }: { summary: LeaveReport['summary'] }) {
  const tiles = [
    { label: 'Pending', value: summary.pending, icon: HourglassEmptyOutlined, color: 'warning.main' },
    { label: 'Approved', value: summary.approved, icon: CheckCircleOutlined, color: 'success.main' },
    { label: 'Rejected', value: summary.rejected, icon: CancelOutlined, color: 'error.main' },
    { label: 'On leave', value: summary.employeesOnLeave, icon: PersonOffOutlined, color: 'primary.main' },
  ];
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
      {tiles.map(({ label, value, icon: Icon, color }) => (
        <Card key={label} variant="outlined" sx={{ p: 1.5 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography variant="caption" color="text.secondary">
                {label}
              </Typography>
              <Typography variant="h5" component="p" sx={{ fontWeight: 700 }}>
                {value ?? 0}
              </Typography>
            </Box>
            <Icon sx={{ color }} />
          </Stack>
        </Card>
      ))}
    </Box>
  );
}

export function LeaveDepartmentsMobile({ rows }: { rows: LeaveReportDepartmentRow[] }) {
  return (
    <Stack spacing={1}>
      {rows.map((row, index) => (
        <Accordion
          key={row.departmentId ?? 'unassigned'}
          defaultExpanded={index === 0}
          disableGutters
          variant="outlined"
          sx={{ borderRadius: '12px', '&:before': { display: 'none' } }}
        >
          <AccordionSummary expandIcon={<ExpandMoreOutlined />}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ flex: 1, pr: 1 }}>
              <Typography sx={{ fontWeight: 650 }}>{row.departmentName}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                {row.total} request{row.total === 1 ? '' : 's'}
              </Typography>
            </Stack>
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', textAlign: 'center', bgcolor: 'action.hover', borderRadius: '10px', py: 1 }}>
              {[
                ['Pending', row.pending, 'warning.main'],
                ['Approved', row.approved, 'success.main'],
                ['Rejected', row.rejected, 'error.main'],
                ['Days', row.leaveDays, 'text.primary'],
              ].map(([label, value, color]) => (
                <Box key={label}>
                  <Typography sx={{ fontWeight: 700, color }}>{value}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {label}
                  </Typography>
                </Box>
              ))}
            </Box>
          </AccordionDetails>
        </Accordion>
      ))}
    </Stack>
  );
}

export function LeaveRecordsMobile({ records }: { records: LeaveReportRecord[] }) {
  return (
    <Stack spacing={1.25}>
      <Typography variant="h6">Requests</Typography>
      {records.map((record) => (
        <Card key={record.id} variant="outlined" sx={{ p: 1.75 }}>
          <Stack direction="row" spacing={1.25} alignItems="flex-start" sx={{ mb: 1.25 }}>
            <Avatar sx={{ width: 36, height: 36, fontSize: 14, bgcolor: 'primary.main', color: 'primary.contrastText' }}>
              {initials(record.staffName)}
            </Avatar>
            <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} justifyContent="space-between" sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography sx={{ fontWeight: 650, lineHeight: 1.3 }}>{record.staffName}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {record.employeeCode}
                </Typography>
              </Box>
              <StatusChip status={record.status} label={formatLeaveStatus(record.status)} />
            </Stack>
          </Stack>
          <Stack spacing={0.5}>
            {record.departmentName ? <Detail icon={ApartmentOutlined}>{record.departmentName}</Detail> : null}
            <Detail icon={EventAvailableOutlined}>{record.leaveTypeName}</Detail>
            <Detail icon={CalendarTodayOutlined}>
              {shortDate(record.startDate)}
              {record.endDate !== record.startDate ? ` – ${shortDate(record.endDate)}` : ''} ({days(record.duration)})
            </Detail>
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}
