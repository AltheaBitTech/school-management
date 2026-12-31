'use client';

import AccountBalanceWalletOutlined from '@mui/icons-material/AccountBalanceWalletOutlined';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { DateField } from '@/components/ui/DateField';
import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import {
  AppTable,
  EmptyState,
  LoadingState,
  TablePaginationBar,
} from '@/components/ui/AppTable';
import { FormSection } from '@/components/ui/FormSection';
import { ListPageShell } from '@/components/ui/ListPageShell';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import {
  bulkCreateLeaveBalances,
  listLeaveBalances,
  listLeaveTypes,
  type LeaveBalance,
  type LeaveType,
} from '@/lib/leave/leave-client';
import { listStaff, type StaffMember } from '@/lib/staff/staff-client';

const PAGE_SIZE = 25;
const STAFF_PAGE_SIZE = 100;

interface StaffOption {
  id: string;
  label: string;
}

interface FormErrors {
  leaveTypeId?: string;
  staff?: string;
  periodStart?: string;
  periodEnd?: string;
  allocatedAmount?: string;
  openingBalance?: string;
}

function toStaffOption(staff: StaffMember): StaffOption {
  const name = staff.displayName?.trim() || `${staff.firstName} ${staff.lastName}`.trim();
  return { id: staff.id, label: `${name} (${staff.employeeCode})` };
}

/** Loads every non-offboarded staff member; the staff API caps pages at 100. */
async function loadAllAssignableStaff(): Promise<StaffOption[]> {
  const options: StaffOption[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const response = await listStaff({
      page,
      pageSize: STAFF_PAGE_SIZE,
      sortBy: 'firstName',
      sortOrder: 'asc',
    });
    options.push(
      ...response.data
        .filter((staff) => staff.employmentStatus !== 'OFFBOARDED')
        .map(toStaffOption),
    );
    totalPages = response.meta.totalPages;
    page += 1;
  } while (page <= totalPages);
  return options;
}

function currentYearRange(): { start: string; end: string } {
  const year = new Date().getFullYear();
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

function validateAmount(value: string, label: string, required: boolean): string | undefined {
  if (!value.trim()) {
    return required ? `${label} is required` : undefined;
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    return `${label} must be zero or greater`;
  }
  if (Math.round(amount * 2) !== amount * 2) {
    return `${label} must be a whole or half day, for example 12 or 12.5`;
  }
  return undefined;
}

function formatDays(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export default function LeaveBalancesPage() {
  const { showSuccess } = useAppSnackbar();
  const canManageBalances = useCan('leave.manage_balances');

  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [isStaffLoading, setIsStaffLoading] = useState(true);

  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [filterLeaveTypeId, setFilterLeaveTypeId] = useState('');
  const [filterStaff, setFilterStaff] = useState<StaffOption | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);

  const defaults = useMemo(currentYearRange, []);
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [allStaff, setAllStaff] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffOption[]>([]);
  const [periodStart, setPeriodStart] = useState(defaults.start);
  const [periodEnd, setPeriodEnd] = useState(defaults.end);
  const [allocatedAmount, setAllocatedAmount] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const balanceLeaveTypes = useMemo(
    () => leaveTypes.filter((type) => type.active && type.tracksBalance),
    [leaveTypes],
  );

  const loadBalances = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const response = await listLeaveBalances({
        page,
        pageSize: PAGE_SIZE,
        leaveTypeId: filterLeaveTypeId || undefined,
        staffId: filterStaff?.id,
      });
      setBalances(response.data);
      setTotalPages(response.meta.totalPages);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 403) {
        setIsForbidden(true);
      } else {
        setErrorMessage(error instanceof Error ? error.message : 'Failed to load leave balances');
      }
    } finally {
      setIsLoading(false);
    }
  }, [page, filterLeaveTypeId, filterStaff]);

  useEffect(() => {
    void loadBalances();
  }, [loadBalances]);

  useEffect(() => {
    void listLeaveTypes({ page: 1, pageSize: 100 })
      .then((response) => setLeaveTypes(response.data))
      .catch(() => setLeaveTypes([]));
    void loadAllAssignableStaff()
      .then(setStaffOptions)
      .catch(() => setStaffOptions([]))
      .finally(() => setIsStaffLoading(false));
  }, []);

  function validateForm(): FormErrors {
    const errors: FormErrors = {};
    if (!leaveTypeId) errors.leaveTypeId = 'Select a leave type';
    if (!allStaff && selectedStaff.length === 0) {
      errors.staff = 'Select at least one staff member, or choose all staff';
    }
    if (!periodStart) errors.periodStart = 'Period start is required';
    if (!periodEnd) errors.periodEnd = 'Period end is required';
    if (periodStart && periodEnd && periodEnd < periodStart) {
      errors.periodEnd = 'Period end cannot be before period start';
    }
    errors.allocatedAmount = validateAmount(allocatedAmount, 'Allocated days', true);
    errors.openingBalance = validateAmount(openingBalance, 'Opening balance', false);
    return Object.fromEntries(
      Object.entries(errors).filter(([, message]) => Boolean(message)),
    ) as FormErrors;
  }

  function validateField(field: keyof FormErrors): void {
    const errors = validateForm();
    setFormErrors((previous) => ({ ...previous, [field]: errors[field] }));
  }

  async function handleAllocate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const errors = validateForm();
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    const staffIds = (allStaff ? staffOptions : selectedStaff).map((option) => option.id);
    if (staffIds.length === 0) {
      setFormError('There are no active staff members to allocate a balance to.');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const result = await bulkCreateLeaveBalances({
        leaveTypeId,
        staffIds,
        periodStart,
        periodEnd,
        allocatedAmount: Number(allocatedAmount),
        ...(openingBalance.trim() ? { openingBalance: Number(openingBalance) } : {}),
      });
      showSuccess(
        result.skipped > 0
          ? `Allocated to ${result.created} staff; ${result.skipped} already had a balance for this period`
          : `Allocated to ${result.created} staff`,
      );
      setSelectedStaff([]);
      setAllStaff(false);
      setAllocatedAmount('');
      setOpeningBalance('');
      setFormErrors({});
      if (page === 1) {
        await loadBalances();
      } else {
        setPage(1);
      }
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 403) {
        setFormError('You do not have permission to allocate leave balances.');
      } else {
        setFormError(error instanceof Error ? error.message : 'Failed to allocate leave balances');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isForbidden) {
    return <ForbiddenState />;
  }

  return (
    <ListPageShell
      title="Leave balances"
      description="Allocate leave days to staff. Leave types that track balance can only be requested and approved when a balance covers the leave dates."
      icon={AccountBalanceWalletOutlined}
      actions={
        <Button component={Link} href="/leave" variant="text">
          Back to leave requests
        </Button>
      }
      filters={
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            label="Leave type"
            value={filterLeaveTypeId}
            onChange={(event) => {
              setFilterLeaveTypeId(event.target.value);
              setPage(1);
            }}
            sx={{ minWidth: 220 }}
          >
            <MenuItem value="">All leave types</MenuItem>
            {leaveTypes.map((type) => (
              <MenuItem key={type.id} value={type.id}>
                {type.name}
              </MenuItem>
            ))}
          </TextField>
          <Autocomplete<StaffOption>
            options={staffOptions}
            value={filterStaff}
            loading={isStaffLoading}
            onChange={(_, value) => {
              setFilterStaff(value);
              setPage(1);
            }}
            isOptionEqualToValue={(option, value) => option.id === value.id}
            getOptionLabel={(option) => option.label}
            sx={{ minWidth: 280 }}
            renderInput={(params) => <TextField {...params} label="Staff" />}
          />
        </Stack>
      }
    >
      {canManageBalances ? (
        <Box component="form" onSubmit={handleAllocate} noValidate>
          <FormSection
            title="Allocate leave"
            description="Give staff a number of leave days for a period. Staff who already have a balance for the same leave type and period are skipped."
            maxWidth={720}
          >
            {balanceLeaveTypes.length === 0 && leaveTypes.length > 0 ? (
              <Alert severity="info">
                No active leave types track a balance. Create one under{' '}
                <Link href="/leave/types">Leave types</Link>.
              </Alert>
            ) : null}
            <TextField
              select
              label="Leave type *"
              value={leaveTypeId}
              onChange={(event) => setLeaveTypeId(event.target.value)}
              onBlur={() => validateField('leaveTypeId')}
              error={Boolean(formErrors.leaveTypeId)}
              helperText={formErrors.leaveTypeId ?? 'Only leave types that track a balance are listed'}
            >
              {balanceLeaveTypes.map((type) => (
                <MenuItem key={type.id} value={type.id}>
                  {type.name}
                </MenuItem>
              ))}
            </TextField>

            <FormControlLabel
              control={
                <Checkbox
                  checked={allStaff}
                  onChange={(event) => {
                    setAllStaff(event.target.checked);
                    setFormErrors((previous) => ({ ...previous, staff: undefined }));
                  }}
                />
              }
              label={
                isStaffLoading
                  ? 'All active staff'
                  : `All active staff (${staffOptions.length})`
              }
            />

            {!allStaff ? (
              <Autocomplete<StaffOption, true>
                multiple
                options={staffOptions}
                value={selectedStaff}
                loading={isStaffLoading}
                onChange={(_, value) => setSelectedStaff(value)}
                onBlur={() => validateField('staff')}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                getOptionLabel={(option) => option.label}
                renderTags={(value, getTagProps) =>
                  value.map((option, index) => {
                    const { key, ...tagProps } = getTagProps({ index });
                    return <Chip key={key} size="small" label={option.label} {...tagProps} />;
                  })
                }
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Staff *"
                    error={Boolean(formErrors.staff)}
                    helperText={formErrors.staff ?? 'Search by name or employee code'}
                  />
                )}
              />
            ) : null}

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <DateField
                type="date"
                label="Period start *"
                value={periodStart}
                onChange={(event) => setPeriodStart(event.target.value)}
                onBlur={() => validateField('periodStart')}
                error={Boolean(formErrors.periodStart)}
                helperText={formErrors.periodStart ?? ' '}
                slotProps={{ inputLabel: { shrink: true } }}
                fullWidth
              />
              <DateField
                type="date"
                label="Period end *"
                value={periodEnd}
                onChange={(event) => setPeriodEnd(event.target.value)}
                onBlur={() => validateField('periodEnd')}
                error={Boolean(formErrors.periodEnd)}
                helperText={formErrors.periodEnd ?? ' '}
                slotProps={{ inputLabel: { shrink: true } }}
                fullWidth
              />
            </Stack>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                type="number"
                label="Allocated days *"
                value={allocatedAmount}
                onChange={(event) => setAllocatedAmount(event.target.value)}
                onBlur={() => validateField('allocatedAmount')}
                error={Boolean(formErrors.allocatedAmount)}
                helperText={formErrors.allocatedAmount ?? 'Whole or half days, for example 12 or 12.5'}
                slotProps={{ htmlInput: { min: 0, step: 0.5 } }}
                fullWidth
              />
              <TextField
                type="number"
                label="Opening balance"
                value={openingBalance}
                onChange={(event) => setOpeningBalance(event.target.value)}
                onBlur={() => validateField('openingBalance')}
                error={Boolean(formErrors.openingBalance)}
                helperText={formErrors.openingBalance ?? 'Days carried forward (optional)'}
                slotProps={{ htmlInput: { min: 0, step: 0.5 } }}
                fullWidth
              />
            </Stack>

            {formError ? <Alert severity="error">{formError}</Alert> : null}

            <Box>
              <Button type="submit" variant="contained" disabled={isSubmitting}>
                {isSubmitting ? 'Allocating…' : 'Allocate leave'}
              </Button>
            </Box>
          </FormSection>
        </Box>
      ) : null}

      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

      {isLoading ? <LoadingState label="Loading leave balances" columnCount={6} /> : null}

      {!isLoading && !errorMessage && balances.length === 0 ? (
        <EmptyState
          icon={AccountBalanceWalletOutlined}
          message={
            filterLeaveTypeId || filterStaff
              ? 'No leave balances match the selected filters.'
              : 'No leave balances allocated yet. Staff cannot take leave that tracks a balance until one is allocated.'
          }
        />
      ) : null}

      {!isLoading && balances.length > 0 ? (
        <>
          <AppTable minWidth={760} aria-label="Leave balances">
            <TableHead>
              <TableRow>
                <TableCell>Staff</TableCell>
                <TableCell>Leave type</TableCell>
                <TableCell>Period</TableCell>
                <TableCell align="right">Allocated</TableCell>
                <TableCell align="right">Used</TableCell>
                <TableCell align="right">Available</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {balances.map((balance) => (
                <TableRow key={balance.id} hover>
                  <TableCell>
                    {balance.staffName ?? 'Unknown staff'}
                    {balance.employeeCode ? ` (${balance.employeeCode})` : ''}
                  </TableCell>
                  <TableCell>{balance.leaveTypeName ?? 'Unknown leave type'}</TableCell>
                  <TableCell>
                    {balance.periodStart} – {balance.periodEnd}
                  </TableCell>
                  <TableCell align="right">
                    {formatDays(balance.openingBalance + balance.allocatedAmount + balance.adjustmentAmount)}
                  </TableCell>
                  <TableCell align="right">{formatDays(balance.usedAmount)}</TableCell>
                  <TableCell align="right">{formatDays(balance.availableAmount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AppTable>
          <TablePaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      ) : null}
    </ListPageShell>
  );
}
