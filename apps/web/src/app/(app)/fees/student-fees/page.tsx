'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { DateField } from '@/components/ui/DateField';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import ArrowBackOutlined from '@mui/icons-material/ArrowBackOutlined';
import PaymentsOutlined from '@mui/icons-material/PaymentsOutlined';
import { FormEvent, Suspense, useCallback, useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { AppTable, EmptyState, LoadingState, TableIconLink } from '@/components/ui/AppTable';
import { FormActions, FormSection } from '@/components/ui/FormSection';
import { ListPageShell } from '@/components/ui/ListPageShell';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import {
  assignStudentFee,
  assignStudentFeeBulk,
  formatCurrency,
  formatFeeDate,
  formatStudentFeeStatus,
  getStudentDisplayNameFromFee,
  listFeeStructures,
  listFeeAssignableStudents,
  listStudentFees,
  STUDENT_FEE_STATUSES,
  type FeeAssignableStudent,
  type FeeStructure,
  type StudentFee,
  type StudentFeeStatus,
} from '@/lib/fees/fees-client';
import { getStudentDisplayName } from '@/lib/students/students-client';
import { listClasses, type SchoolClass } from '@/lib/classes/classes-client';

export default function StudentFeesPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading student fees" columnCount={6} />}>
      <StudentFeesPageContent />
    </Suspense>
  );
}

function StudentFeesPageContent() {
  const canAssign = useCan('fee.assign');
  const searchParams = useSearchParams();
  const studentFilter = searchParams.get('studentId') ?? '';
  const { showSuccess } = useAppSnackbar();
  const [studentFees, setStudentFees] = useState<StudentFee[]>([]);
  const [students, setStudents] = useState<FeeAssignableStudent[]>([]);
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [studentId, setStudentId] = useState(studentFilter);
  const [feeStructureId, setFeeStructureId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [bulkClassId, setBulkClassId] = useState('');
  const [bulkSectionId, setBulkSectionId] = useState('');
  const [bulkFeeStructureId, setBulkFeeStructureId] = useState('');
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StudentFeeStatus | ''>('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);

  const loadData = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setErrorMessage(null);
    setIsForbidden(false);

    try {
      const [feesResult, studentsResult, structuresResult] = await Promise.allSettled([
        listStudentFees({
          page: 1,
          pageSize: 100,
          studentId: studentFilter || undefined,
          status: statusFilter || undefined,
        }),
        listFeeAssignableStudents({ page: 1, pageSize: 100 }),
        listFeeStructures({ page: 1, pageSize: 100, status: 'ACTIVE' }),
      ]);

      if (feesResult.status === 'rejected') {
        if (feesResult.reason instanceof ApiError && feesResult.reason.statusCode === 403) {
          setIsForbidden(true);
        } else {
          setErrorMessage(
            feesResult.reason instanceof Error
              ? feesResult.reason.message
              : 'Failed to load student fees',
          );
        }
        return;
      }

      setStudentFees(feesResult.value.data);
      setStudents(studentsResult.status === 'fulfilled' ? studentsResult.value.data : []);
      setStructures(structuresResult.status === 'fulfilled' ? structuresResult.value.data : []);

      const secondaryFailure = [studentsResult, structuresResult].find(
        (result) => result.status === 'rejected',
      );
      if (secondaryFailure?.status === 'rejected') {
        setErrorMessage(
          secondaryFailure.reason instanceof Error
            ? secondaryFailure.reason.message
            : 'Some fee details could not be loaded',
        );
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to load student fees');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, studentFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!canAssign) return;
    void listClasses({ status: 'ACTIVE' }).then(setClasses).catch(() => undefined);
  }, [canAssign]);

  async function handleAssign(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!studentId || !feeStructureId) {
      setErrorMessage('Select a student and a fee structure.');
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await assignStudentFee({
        studentId,
        feeStructureId,
        dueDate: dueDate || undefined,
      });
      setStudentId(studentFilter);
      setFeeStructureId('');
      setDueDate('');
      showSuccess('Fee assigned to student');
      await loadData();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to assign student fee');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleBulkAssign(): Promise<void> {
    if (!bulkClassId || !bulkFeeStructureId) {
      setErrorMessage('Select a class and a fee structure.');
      return;
    }
    setIsBulkSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await assignStudentFeeBulk({
        feeStructureId: bulkFeeStructureId,
        ...(bulkSectionId ? { sectionId: bulkSectionId } : { classId: bulkClassId }),
      });
      showSuccess(`Assigned ${result.assigned}. Skipped ${result.skipped} who already had this fee.`);
      await loadData();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to assign the fee');
    } finally {
      setIsBulkSubmitting(false);
    }
  }

  if (isForbidden) {
    return <ForbiddenState />;
  }

  return (
    <ListPageShell
      title="Student fees"
      description="Assign fee structures to students and track outstanding balances."
      icon={PaymentsOutlined}
      actions={
        <Button component={Link} href="/fees" variant="outlined" startIcon={<ArrowBackOutlined />}>
          Back to fees
        </Button>
      }
      filters={
      <TextField
        select
        label="Status"
        value={statusFilter}
        onChange={(event) => setStatusFilter(event.target.value as StudentFeeStatus | '')}
        sx={{ maxWidth: 260 }}
        slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
      >
        <MenuItem value="">All statuses</MenuItem>
        {STUDENT_FEE_STATUSES.map((status) => (
          <MenuItem key={status} value={status}>
            {formatStudentFeeStatus(status)}
          </MenuItem>
        ))}
      </TextField>
      }
    >
      {studentFilter ? (
        <Alert
          severity="info"
          action={
            <Button component={Link} href="/fees/student-fees" color="inherit" size="small">
              Show all
            </Button>
          }
        >
          Showing fees for one student.
        </Alert>
      ) : null}
      {canAssign ? <FormSection title="Assign fee to student">
        <Stack spacing={2} component="form" onSubmit={handleAssign}>
          <TextField
            select
            label="Student"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            required
            fullWidth
          >
            <MenuItem value="">Select student</MenuItem>
            {students.map((student) => (
              <MenuItem key={student.id} value={student.id}>
                {getStudentDisplayName(student)} ({student.studentCode})
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Fee structure"
            value={feeStructureId}
            onChange={(e) => setFeeStructureId(e.target.value)}
            required
            fullWidth
          >
            <MenuItem value="">Select fee structure</MenuItem>
            {structures.map((structure) => (
              <MenuItem key={structure.id} value={structure.id}>
                {structure.name} — {formatCurrency(structure.amount)}
              </MenuItem>
            ))}
          </TextField>
          <DateField
            label="Due date"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            InputLabelProps={{ shrink: true }}
            fullWidth
          />
          <FormActions>
            <Button type="submit" variant="contained" disabled={isSubmitting}>
              {isSubmitting ? 'Assigning…' : 'Assign fee'}
            </Button>
          </FormActions>
        </Stack>
      </FormSection> : null}
      {canAssign ? (
        <FormSection title="Assign fee to a class or section">
          <Stack
            spacing={2}
            component="form"
            onSubmit={(event) => {
              event.preventDefault();
              void handleBulkAssign();
            }}
          >
            <TextField select label="Class" value={bulkClassId} onChange={(e) => { setBulkClassId(e.target.value); setBulkSectionId(''); }} fullWidth>
              <MenuItem value="">Select class</MenuItem>
              {classes.map((schoolClass) => (
                <MenuItem key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</MenuItem>
              ))}
            </TextField>
            <TextField select label="Section" value={bulkSectionId} onChange={(e) => setBulkSectionId(e.target.value)} fullWidth helperText="Leave empty to assign every section in the class.">
              <MenuItem value="">All sections</MenuItem>
              {(classes.find((schoolClass) => schoolClass.id === bulkClassId)?.sections ?? [])
                .filter((section) => section.status === 'ACTIVE')
                .map((section) => (
                  <MenuItem key={section.id} value={section.id}>{section.name}</MenuItem>
                ))}
            </TextField>
            <TextField select label="Fee structure" value={bulkFeeStructureId} onChange={(e) => setBulkFeeStructureId(e.target.value)} required fullWidth>
              <MenuItem value="">Select fee structure</MenuItem>
              {structures.map((structure) => (
                <MenuItem key={structure.id} value={structure.id}>
                  {structure.name} — {formatCurrency(structure.amount)}
                </MenuItem>
              ))}
            </TextField>
            <FormActions>
              <Button type="submit" variant="contained" disabled={isBulkSubmitting || !bulkClassId || !bulkFeeStructureId}>
                {isBulkSubmitting ? 'Assigning…' : 'Assign to class or section'}
              </Button>
            </FormActions>
          </Stack>
        </FormSection>
      ) : null}

      {isLoading ? <LoadingState label="Loading student fees" columnCount={8} /> : null}

      {errorMessage && !isLoading ? <Alert severity="error">{errorMessage}</Alert> : null}

      {!isLoading && studentFees.length === 0 ? (
        <EmptyState icon={PaymentsOutlined} message="No student fees found for the selected filter." />
      ) : null}

      {!isLoading && studentFees.length > 0 ? (
        <AppTable minWidth={960} aria-label="Student fees">
          <TableHead>
            <TableRow>
              <TableCell>Student</TableCell>
              <TableCell>Fee structure</TableCell>
              <TableCell>Assigned</TableCell>
              <TableCell>Paid</TableCell>
              <TableCell>Outstanding</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Due date</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {studentFees.map((studentFee) => (
              <TableRow key={studentFee.id} hover>
                <TableCell>{getStudentDisplayNameFromFee(studentFee.student)}</TableCell>
                <TableCell>{studentFee.feeStructure?.name ?? '—'}</TableCell>
                <TableCell>{formatCurrency(studentFee.assignedAmount)}</TableCell>
                <TableCell>{formatCurrency(studentFee.paidAmount)}</TableCell>
                <TableCell>{formatCurrency(studentFee.outstandingAmount)}</TableCell>
                <TableCell>
                  <StatusChip
                    status={studentFee.status}
                    label={formatStudentFeeStatus(studentFee.status)}
                  />
                </TableCell>
                <TableCell>
                  {studentFee.dueDate ? formatFeeDate(studentFee.dueDate) : '—'}
                </TableCell>
                <TableCell align="right">
                  <TableIconLink href={`/fees/student-fees/${studentFee.id}`} label="View fee assignment" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AppTable>
      ) : null}
    </ListPageShell>
  );
}
