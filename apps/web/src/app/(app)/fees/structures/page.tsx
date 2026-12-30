'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import { DateField } from '@/components/ui/DateField';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import AddOutlined from '@mui/icons-material/AddOutlined';
import ArrowBackOutlined from '@mui/icons-material/ArrowBackOutlined';
import RequestQuoteOutlined from '@mui/icons-material/RequestQuoteOutlined';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { AppTable, EmptyState, LoadingState } from '@/components/ui/AppTable';
import { ListPageShell } from '@/components/ui/ListPageShell';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import {
  formatCurrency,
  formatFeeDate,
  listFeeStructures,
  setFeeStructureActive,
  updateFeeStructure,
  type FeeStructure,
} from '@/lib/fees/fees-client';

export default function FeeStructuresPage() {
  const canCreate = useCan('fee.create');
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [editing, setEditing] = useState<FeeStructure | null>(null);
  const [editName, setEditName] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deactivating, setDeactivating] = useState<FeeStructure | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { showSuccess } = useAppSnackbar();

  useEffect(() => {
    let cancelled = false;

    async function loadStructures(): Promise<void> {
      setIsLoading(true);
      setErrorMessage(null);
      setIsForbidden(false);

      try {
        const response = await listFeeStructures({ page: 1, pageSize: 100 });
        if (!cancelled) {
          setStructures(response.data);
        }
      } catch (error) {
        if (!cancelled) {
          if (error instanceof ApiError && error.statusCode === 403) {
            setIsForbidden(true);
          } else {
            setErrorMessage(error instanceof Error ? error.message : 'Failed to load fee structures');
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadStructures();

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  function openEdit(structure: FeeStructure): void {
    setEditing(structure);
    setEditName(structure.name);
    setEditAmount(String(structure.amount));
    setEditDueDate(structure.dueDate ? structure.dueDate.slice(0, 10) : '');
    setEditError(null);
  }

  async function saveEdit(): Promise<void> {
    if (!editing) return;
    const amount = Number(editAmount);
    if (!editName.trim()) {
      setEditError('Name is required');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setEditError('Amount must be greater than zero');
      return;
    }
    setIsSaving(true);
    setEditError(null);
    try {
      await updateFeeStructure(editing.id, {
        name: editName.trim(),
        amount,
        ...(editDueDate ? { dueDate: editDueDate } : {}),
      });
      showSuccess('Fee structure updated. Existing assignments keep their original amount.');
      setEditing(null);
      setReloadKey((key) => key + 1);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Failed to update fee structure');
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleStatus(structure: FeeStructure): Promise<void> {
    setErrorMessage(null);
    try {
      await setFeeStructureActive(structure.id, structure.status !== 'ACTIVE');
      showSuccess(structure.status === 'ACTIVE' ? 'Fee structure deactivated' : 'Fee structure reactivated');
      setDeactivating(null);
      setReloadKey((key) => key + 1);
    } catch (error) {
      setDeactivating(null);
      setErrorMessage(error instanceof Error ? error.message : 'Failed to change fee structure status');
    }
  }

  if (isForbidden) {
    return <ForbiddenState />;
  }

  return (
    <ListPageShell
      title="Fee structures"
      description="Define reusable fee amounts for student assignments."
      icon={RequestQuoteOutlined}
      actions={
        <>
          <Button component={Link} href="/fees" variant="outlined" startIcon={<ArrowBackOutlined />}>
            Back to fees
          </Button>
          {canCreate ? (
            <Button component={Link} href="/fees/structures/new" variant="contained" startIcon={<AddOutlined />}>
              New structure
            </Button>
          ) : null}
        </>
      }
    >
      {isLoading ? <LoadingState label="Loading fee structures" columnCount={6} /> : null}

      {errorMessage && !isLoading ? <Alert severity="error">{errorMessage}</Alert> : null}

      {!isLoading && structures.length === 0 ? (
        <EmptyState
          icon={RequestQuoteOutlined}
          message="No fee structures found."
          action={
            canCreate ? (
              <Button component={Link} href="/fees/structures/new" variant="contained" startIcon={<AddOutlined />}>
                New structure
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {!isLoading && structures.length > 0 ? (
        <AppTable aria-label="Fee structures">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell>Installment</TableCell>
              <TableCell>Due date</TableCell>
              <TableCell>Amount</TableCell>
              <TableCell>Period</TableCell>
              <TableCell>Status</TableCell>
              {canCreate ? <TableCell align="right">Actions</TableCell> : null}
            </TableRow>
          </TableHead>
          <TableBody>
            {structures.map((structure) => (
              <TableRow key={structure.id} hover>
                <TableCell>{structure.name}</TableCell>
                <TableCell>{structure.installmentLabel || '—'}</TableCell>
                <TableCell>{structure.dueDate ? formatFeeDate(structure.dueDate) : '—'}</TableCell>
                <TableCell>{formatCurrency(structure.amount)}</TableCell>
                <TableCell>
                  {formatFeeDate(structure.periodStart)} to {formatFeeDate(structure.periodEnd)}
                </TableCell>
                <TableCell>
                  <StatusChip status={structure.status} />
                </TableCell>
                {canCreate ? (
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                      <Button size="small" onClick={() => openEdit(structure)}>
                        Edit
                      </Button>
                      {structure.status === 'ACTIVE' ? (
                        <Button size="small" color="warning" onClick={() => setDeactivating(structure)}>
                          Deactivate
                        </Button>
                      ) : (
                        <Button size="small" onClick={() => void toggleStatus(structure)}>
                          Reactivate
                        </Button>
                      )}
                    </Stack>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </AppTable>
      ) : null}

      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} fullWidth maxWidth="xs">
        <DialogTitle>Edit fee structure</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField label="Name *" value={editName} onChange={(event) => setEditName(event.target.value)} fullWidth />
            <TextField
              label="Amount *"
              value={editAmount}
              onChange={(event) => setEditAmount(event.target.value)}
              inputProps={{ inputMode: 'decimal' }}
              helperText="Existing student assignments keep the amount they were assigned with."
              fullWidth
            />
            <DateField
              label="Due date"
              type="date"
              value={editDueDate}
              onChange={(event) => setEditDueDate(event.target.value)}
              InputLabelProps={{ shrink: true }}
              fullWidth
            />
            {editError ? <Alert severity="error">{editError}</Alert> : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>Cancel</Button>
          <Button variant="contained" disabled={isSaving} onClick={() => void saveEdit()}>
            {isSaving ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deactivating)}
        title="Deactivate fee structure?"
        description={`${deactivating?.name ?? 'This structure'} can no longer be assigned to students. Existing assignments and payments stay as they are.`}
        confirmLabel="Deactivate"
        confirmColor="warning"
        onCancel={() => setDeactivating(null)}
        onConfirm={() => {
          if (deactivating) void toggleStatus(deactivating);
        }}
      />
    </ListPageShell>
  );
}
