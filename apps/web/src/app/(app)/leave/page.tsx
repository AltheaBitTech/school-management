'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import AddOutlined from '@mui/icons-material/AddOutlined';
import EventBusyOutlined from '@mui/icons-material/EventBusyOutlined';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { AppTable, EmptyState, LoadingState } from '@/components/ui/AppTable';
import { ListPageShell } from '@/components/ui/ListPageShell';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useAuthSession } from '@/components/providers/AuthSessionProvider';
import { useCan } from '@/lib/auth/use-can';
import { canApproveOrRejectLeave } from '@/lib/leave/leave-approval-access';
import {
  approveLeaveRequest,
  describeLeaveBalanceError,
  formatLeaveStatus,
  getStaffDisplayNameFromLeave,
  listLeaveRequests,
  rejectLeaveRequest,
  type LeaveRequest,
  type LeaveRequestStatus,
} from '@/lib/leave/leave-client';

export default function LeavePage() {
  const { user } = useAuthSession();
  const canCreate = useCan('leave.create');
  const canConfigure = useCan('leave.configure_types');
  const canManageBalances = useCan('leave.manage_balances');
  const canApprove = canApproveOrRejectLeave(user?.permissions, user?.role?.code);
  const canReject = canApprove;
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<LeaveRequestStatus | ''>('PENDING_APPROVAL');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [actingOnId, setActingOnId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadRequests(): Promise<void> {
      setIsLoading(true);
      setErrorMessage(null);
      setIsForbidden(false);

      try {
        const response = await listLeaveRequests({
          page: 1,
          pageSize: 25,
          status: statusFilter || undefined,
        });
        if (!cancelled) {
          setRequests(response.data);
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.statusCode === 403) {
          setIsForbidden(true);
        } else {
          setErrorMessage(error instanceof Error ? error.message : 'Failed to load leave requests');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadRequests();

    return () => {
      cancelled = true;
    };
  }, [statusFilter]);

  async function handleApprove(requestId: string): Promise<void> {
    setActingOnId(requestId);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await approveLeaveRequest(requestId);
      setSuccessMessage('Leave request approved.');
      const response = await listLeaveRequests({
        page: 1,
        pageSize: 25,
        status: statusFilter || undefined,
      });
      setRequests(response.data);
    } catch (error) {
      setErrorMessage(describeLeaveBalanceError(error, 'admin', 'Failed to approve leave request'));
    } finally {
      setActingOnId(null);
    }
  }

  async function handleReject(requestId: string): Promise<void> {
    setActingOnId(requestId);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      await rejectLeaveRequest(requestId);
      setSuccessMessage('Leave request rejected.');
      const response = await listLeaveRequests({
        page: 1,
        pageSize: 25,
        status: statusFilter || undefined,
      });
      setRequests(response.data);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to reject leave request');
    } finally {
      setActingOnId(null);
    }
  }

  if (isForbidden) {
    return <ForbiddenState />;
  }

  return (
    <ListPageShell
      title="Leave requests"
      description="Review pending leave and track request decisions."
      icon={EventBusyOutlined}
      actions={
        <>
          {canManageBalances ? (
            <Button component={Link} href="/leave/balances" variant="outlined">
              Balances
            </Button>
          ) : null}
          {canConfigure ? (
            <Button component={Link} href="/leave/types" variant="outlined">
              Leave types
            </Button>
          ) : null}
          {canCreate ? (
            <Button component={Link} href="/leave/new" variant="contained" startIcon={<AddOutlined />}>
              New request
            </Button>
          ) : null}
        </>
      }
      filters={
      <TextField
        select
        label="Status"
        value={statusFilter}
        onChange={(event) => setStatusFilter(event.target.value as LeaveRequestStatus | '')}
        sx={{ maxWidth: 260 }}
        slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
      >
        <MenuItem value="">All statuses</MenuItem>
        <MenuItem value="PENDING_APPROVAL">Pending approval</MenuItem>
        <MenuItem value="APPROVED">Approved</MenuItem>
        <MenuItem value="REJECTED">Rejected</MenuItem>
      </TextField>
      }
    >
      {isLoading ? <LoadingState label="Loading leave requests" columnCount={6} /> : null}

      {errorMessage && !isLoading ? <Alert severity="error">{errorMessage}</Alert> : null}
      {successMessage ? <Alert severity="success">{successMessage}</Alert> : null}

      {!isLoading && requests.length === 0 ? (
        <EmptyState
          icon={EventBusyOutlined}
          message="No leave requests found for the selected filter."
          action={
            canCreate ? (
              <Button component={Link} href="/leave/new" variant="contained" startIcon={<AddOutlined />}>
                New request
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {!isLoading && requests.length > 0 && isMobile ? (
        <Stack spacing={1.5}>
          {requests.map((request) => (
            <Card key={request.id} variant="outlined">
              <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                <Stack direction="row" justifyContent="space-between" spacing={1} alignItems="flex-start">
                  <Stack spacing={0.25}>
                    <Typography sx={{ fontWeight: 650 }}>{getStaffDisplayNameFromLeave(request.staff)}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {request.leaveType?.name ?? 'Leave'} · {request.startDate}
                      {request.endDate !== request.startDate ? ` → ${request.endDate}` : ''} · {request.duration} day{request.duration === 1 ? '' : 's'}
                    </Typography>
                  </Stack>
                  <StatusChip status={request.status} label={formatLeaveStatus(request.status)} />
                </Stack>
                {request.status === 'PENDING_APPROVAL' && (canApprove || canReject) ? (
                  <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                    {canApprove ? (
                      <Button size="small" variant="contained" disabled={actingOnId === request.id} onClick={() => void handleApprove(request.id)}>
                        Approve
                      </Button>
                    ) : null}
                    {canReject ? (
                      <Button size="small" color="warning" disabled={actingOnId === request.id} onClick={() => void handleReject(request.id)}>
                        Reject
                      </Button>
                    ) : null}
                  </Stack>
                ) : request.status === 'PENDING_APPROVAL' ? (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    Awaiting Principal
                  </Typography>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </Stack>
      ) : null}

      {!isLoading && requests.length > 0 && !isMobile ? (
        <AppTable aria-label="Leave requests">
          <TableHead>
            <TableRow>
              <TableCell>Staff</TableCell>
              <TableCell>Leave type</TableCell>
              <TableCell>Dates</TableCell>
              <TableCell>Duration</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {requests.map((request) => (
              <TableRow key={request.id} hover>
                <TableCell>{getStaffDisplayNameFromLeave(request.staff)}</TableCell>
                <TableCell>{request.leaveType?.name ?? '—'}</TableCell>
                <TableCell>
                  {request.startDate}
                  {request.endDate !== request.startDate ? ` → ${request.endDate}` : ''}
                </TableCell>
                <TableCell>{request.duration}</TableCell>
                <TableCell>
                  <StatusChip status={request.status} label={formatLeaveStatus(request.status)} />
                </TableCell>
                <TableCell align="right">
                  {request.status === 'PENDING_APPROVAL' && (canApprove || canReject) ? (
                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                      {canApprove ? (
                        <Button
                          size="small"
                          variant="contained"
                          disabled={actingOnId === request.id}
                          onClick={() => void handleApprove(request.id)}
                        >
                          Approve
                        </Button>
                      ) : null}
                      {canReject ? (
                        <Button
                          size="small"
                          color="warning"
                          disabled={actingOnId === request.id}
                          onClick={() => void handleReject(request.id)}
                        >
                          Reject
                        </Button>
                      ) : null}
                    </Stack>
                  ) : request.status === 'PENDING_APPROVAL' ? (
                    'Awaiting Principal'
                  ) : (
                    '—'
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AppTable>
      ) : null}
    </ListPageShell>
  );
}
