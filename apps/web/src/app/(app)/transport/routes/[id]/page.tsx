'use client';

import AddOutlined from '@mui/icons-material/AddOutlined';
import ArrowDownwardOutlined from '@mui/icons-material/ArrowDownwardOutlined';
import ArrowUpwardOutlined from '@mui/icons-material/ArrowUpwardOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import DirectionsBusOutlined from '@mui/icons-material/DirectionsBusOutlined';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useParams } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { ResponsiveTable } from '@/components/ui/AppTable';
import { DateField } from '@/components/ui/DateField';
import { FormSection } from '@/components/ui/FormSection';
import { FormPageShell } from '@/components/ui/FormPageShell';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import {
  localDateToday,
  validateOptionalDate,
  validateOptionalMaxLength,
  validateOptionalTimeHHMM,
  validateRequiredMinMaxLength,
} from '@/lib/forms/validators';
import { getStudentDisplayName, listStudents, type Student } from '@/lib/students/students-client';
import {
  assignTransport,
  isCurrentAssignment,
  listTransportAssignments,
  listTransportRoutes,
  listTransportVehicles,
  saveTransportStops,
  type TransportAssignment,
  type TransportRoute,
  type TransportStop,
  type TransportVehicle,
} from '@/lib/transport/transport-client';
import { EndDialog, MoveStopDialog, TransferDialog } from './AssignmentDialogs';

interface StopDraft {
  key: string;
  id?: string;
  name: string;
  address: string;
  pickupTime: string;
  dropTime: string;
}

type OpenDialog =
  | { kind: 'transfer'; assignment: TransportAssignment }
  | { kind: 'end'; assignment: TransportAssignment }
  | { kind: 'move'; stop: TransportStop; riderCount: number };

let draftCounter = 0;

function toDrafts(stops: TransportStop[]): StopDraft[] {
  return stops.map((stop) => ({
    key: stop.id,
    id: stop.id,
    name: stop.name,
    address: stop.address ?? '',
    pickupTime: stop.pickupTime ?? '',
    dropTime: stop.dropTime ?? '',
  }));
}

function AssignmentTable({
  label,
  rows,
  onOpen,
}: {
  label: string;
  rows: TransportAssignment[];
  onOpen?: (dialog: OpenDialog) => void;
}) {
  return (
    <ResponsiveTable size="small" aria-label={label}>
      <TableHead>
        <TableRow>
          <TableCell>Student</TableCell>
          <TableCell>Stop</TableCell>
          <TableCell>Vehicle</TableCell>
          <TableCell>Period</TableCell>
          {onOpen ? <TableCell align="right">Actions</TableCell> : null}
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>
              {row.studentName}
              <Typography variant="caption" color="text.secondary" display="block">
                {row.studentCode}
              </Typography>
            </TableCell>
            <TableCell>{row.stopName}</TableCell>
            <TableCell>{row.vehicleRegistration ?? '—'}</TableCell>
            <TableCell>{row.effectiveTo ? `${row.effectiveFrom} to ${row.effectiveTo}` : `From ${row.effectiveFrom}`}</TableCell>
            {onOpen ? (
              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                <Button size="small" onClick={() => onOpen({ kind: 'transfer', assignment: row })}>
                  Change
                </Button>
                <Button size="small" color="warning" onClick={() => onOpen({ kind: 'end', assignment: row })}>
                  End
                </Button>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </ResponsiveTable>
  );
}

export default function TransportRoutePage() {
  const canManage = useCan('transport.manage');
  const canAssign = useCan('transport.assign');
  const params = useParams<{ id: string }>();
  const { showSuccess } = useAppSnackbar();
  const [routes, setRoutes] = useState<TransportRoute[]>([]);
  const [stops, setStops] = useState<StopDraft[]>([]);
  const [assignments, setAssignments] = useState<TransportAssignment[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [vehicles, setVehicles] = useState<TransportVehicle[]>([]);
  const [student, setStudent] = useState<Student | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [stopId, setStopId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(localDateToday);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingStops, setIsSavingStops] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const route = routes.find((item) => item.id === params.id);
  const savedStops = route?.stops ?? [];
  const today = localDateToday();
  const current = assignments.filter((row) => isCurrentAssignment(row, today));
  const past = assignments.filter((row) => !isCurrentAssignment(row, today));
  const ridersAt = (id?: string) => (id ? current.filter((row) => row.stopId === id).length : 0);

  const loadAssignments = useCallback(async () => {
    setAssignments(await listTransportAssignments(params.id));
  }, [params.id]);

  useEffect(() => {
    Promise.all([listTransportRoutes(), loadAssignments()])
      .then(([list]) => {
        setRoutes(list);
        const found = list.find((item) => item.id === params.id);
        if (!found) {
          setErrorMessage('Route not found.');
          return;
        }
        setStops(toDrafts(found.stops));
      })
      .catch((error) => setErrorMessage(error instanceof Error ? error.message : 'Could not load the route'))
      .finally(() => setIsLoading(false));

    listTransportVehicles().then(setVehicles).catch(() => undefined);
  }, [params.id, loadAssignments]);

  useEffect(() => {
    if (!canAssign) return undefined;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        listStudents({ page: 1, pageSize: 50, status: 'ACTIVE', search: studentSearch || undefined })
          .then((response) => {
            if (!cancelled) setStudents(response.data);
          })
          .catch(() => undefined);
      },
      studentSearch ? 350 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canAssign, studentSearch]);

  function updateStop(index: number, patch: Partial<StopDraft>) {
    setStops((list) => list.map((stop, i) => (i === index ? { ...stop, ...patch } : stop)));
  }

  function reorder(index: number, delta: number) {
    setStops((list) => {
      const next = [...list];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  }

  function removeStop(stop: StopDraft) {
    const riderCount = ridersAt(stop.id);
    const saved = savedStops.find((item) => item.id === stop.id);
    if (saved && riderCount > 0) {
      if (canAssign) setDialog({ kind: 'move', stop: saved, riderCount });
      else setErrorMessage(`Students use ${saved.name}. Ask someone who manages assignments to move them first.`);
      return;
    }
    setStops((list) => list.filter((item) => item.key !== stop.key));
  }

  async function saveStops(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (stops.length > 40) {
      setErrorMessage('A route can have at most 40 stops.');
      return;
    }
    for (const stop of stops) {
      const problem =
        validateRequiredMinMaxLength(stop.name, 'Stop name', 2, 80) ??
        validateOptionalMaxLength(stop.address, 'Address', 160) ??
        validateOptionalTimeHHMM(stop.pickupTime) ??
        validateOptionalTimeHHMM(stop.dropTime);
      if (problem) {
        setErrorMessage(problem);
        return;
      }
    }
    setIsSavingStops(true);
    setErrorMessage(null);
    try {
      const saved = await saveTransportStops(
        params.id,
        stops.map((stop) => ({
          id: stop.id,
          name: stop.name.trim(),
          address: stop.address.trim() || undefined,
          pickupTime: stop.pickupTime || undefined,
          dropTime: stop.dropTime || undefined,
        })),
      );
      setRoutes((list) => list.map((item) => (item.id === saved.id ? saved : item)));
      setStops(toDrafts(saved.stops));
      if (!saved.stops.some((stop) => stop.id === stopId)) setStopId('');
      showSuccess('Stops saved in pickup order.');
      await loadAssignments().catch(() => undefined);
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'Could not save stops');
    } finally {
      setIsSavingStops(false);
    }
  }

  async function assignStudent(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!student || !stopId || !effectiveFrom) {
      setAssignError('Choose a student, a saved stop, and a start date.');
      return;
    }
    const dateProblem = validateOptionalDate(effectiveFrom);
    if (dateProblem) {
      setAssignError(dateProblem);
      return;
    }
    setIsAssigning(true);
    setAssignError(null);
    try {
      await assignTransport({
        studentId: student.id,
        routeId: params.id,
        stopId,
        vehicleId: vehicleId || undefined,
        effectiveFrom,
      });
      showSuccess('Student assigned to this route.');
      setStudent(null);
      setStopId('');
      setVehicleId('');
      await loadAssignments().catch(() => undefined);
    } catch (error) {
      setAssignError(error instanceof ApiError ? error.message : 'Could not assign the student');
    } finally {
      setIsAssigning(false);
    }
  }

  function finishDialog(message: string) {
    if (dialog?.kind === 'move') {
      const movedFrom = dialog.stop.id;
      setStops((list) => list.filter((item) => item.id !== movedFrom));
    }
    setDialog(null);
    showSuccess(message);
    loadAssignments().catch(() => setErrorMessage('Saved, but the list could not be refreshed. Reload the page.'));
  }

  if (isLoading) {
    return (
      <FormPageShell title="Route" icon={DirectionsBusOutlined}>
        <Skeleton variant="rounded" height={240} />
      </FormPageShell>
    );
  }

  const closeDialog = () => setDialog(null);

  return (
    <Stack spacing={3}>
      <form onSubmit={saveStops}>
        <FormPageShell
          title={route?.name || 'Route'}
          description="Stops are picked up from top to bottom. Save them before assigning students."
          icon={DirectionsBusOutlined}
          maxWidth={960}
        >
          {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
          <FormSection title="Stops" description="Each stop is used for both pickup and drop-off." maxWidth="100%">
            {stops.map((stop, index) => (
              <Stack key={stop.key} direction={{ xs: 'column', md: 'row' }} spacing={1} alignItems={{ md: 'flex-start' }}>
                <TextField
                  label={`Stop ${index + 1}`}
                  value={stop.name}
                  onChange={(event) => updateStop(index, { name: event.target.value })}
                  required
                  fullWidth
                  disabled={!canManage}
                  helperText={stop.id ? `${ridersAt(stop.id)} assigned` : 'Not saved yet'}
                />
                <Stack direction="row" spacing={1}>
                  <TextField
                    label="Pickup"
                    type="time"
                    value={stop.pickupTime}
                    onChange={(event) => updateStop(index, { pickupTime: event.target.value })}
                    InputLabelProps={{ shrink: true }}
                    sx={{ minWidth: 130 }}
                    disabled={!canManage}
                  />
                  <TextField
                    label="Drop-off"
                    type="time"
                    value={stop.dropTime}
                    onChange={(event) => updateStop(index, { dropTime: event.target.value })}
                    InputLabelProps={{ shrink: true }}
                    sx={{ minWidth: 130 }}
                    disabled={!canManage}
                  />
                </Stack>
                {canManage ? (
                  <Stack direction="row" sx={{ pt: { md: 0.5 } }}>
                    <IconButton aria-label={`Move stop ${index + 1} up`} disabled={index === 0} onClick={() => reorder(index, -1)}>
                      <ArrowUpwardOutlined />
                    </IconButton>
                    <IconButton
                      aria-label={`Move stop ${index + 1} down`}
                      disabled={index === stops.length - 1}
                      onClick={() => reorder(index, 1)}
                    >
                      <ArrowDownwardOutlined />
                    </IconButton>
                    <IconButton aria-label={`Remove stop ${index + 1}`} onClick={() => removeStop(stop)}>
                      <DeleteOutline />
                    </IconButton>
                  </Stack>
                ) : null}
              </Stack>
            ))}
            {canManage ? (
              <Button
                type="button"
                startIcon={<AddOutlined />}
                onClick={() =>
                  setStops((list) => [
                    ...list,
                    { key: `new-${(draftCounter += 1)}`, name: '', address: '', pickupTime: '', dropTime: '' },
                  ])
                }
              >
                Add stop
              </Button>
            ) : null}
            {canManage ? (
              <Button type="submit" variant="contained" disabled={isSavingStops}>
                {isSavingStops ? 'Saving…' : 'Save stops'}
              </Button>
            ) : null}
          </FormSection>
        </FormPageShell>
      </form>

      {route ? (
        <FormSection title={`Students on this route (${current.length})`} maxWidth={960}>
          {current.length > 0 ? (
            <AssignmentTable label="Current assignments" rows={current} onOpen={canAssign ? setDialog : undefined} />
          ) : (
            <Typography variant="body2" color="text.secondary">
              No students are assigned to this route.
            </Typography>
          )}
          {past.length > 0 ? (
            <Box>
              <Button size="small" onClick={() => setShowHistory((open) => !open)} aria-expanded={showHistory}>
                {showHistory ? 'Hide history' : `Show history (${past.length})`}
              </Button>
            </Box>
          ) : null}
          {showHistory && past.length > 0 ? <AssignmentTable label="Past assignments" rows={past} /> : null}
        </FormSection>
      ) : null}

      {canAssign && route ? (
        <form onSubmit={assignStudent}>
          <FormSection title="Assign a student" description="Uses the stops you last saved." maxWidth={960}>
            {assignError ? <Alert severity="error">{assignError}</Alert> : null}
            <Autocomplete<Student>
              options={student && !students.some((item) => item.id === student.id) ? [student, ...students] : students}
              value={student}
              onChange={(_, next) => setStudent(next)}
              onInputChange={(_, text, reason) => setStudentSearch(reason === 'input' ? (text.trim().split(/\s+/)[0] ?? '') : '')}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              getOptionLabel={(option) => `${getStudentDisplayName(option)} · ${option.studentCode}`}
              noOptionsText="No matching students"
              renderInput={(inputParams) => <TextField {...inputParams} label="Student" required />}
            />
            <TextField select label="Stop" value={stopId} onChange={(event) => setStopId(event.target.value)} fullWidth required>
              {savedStops.map((stop) => (
                <MenuItem key={stop.id} value={stop.id}>
                  {stop.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField select label="Vehicle" value={vehicleId} onChange={(event) => setVehicleId(event.target.value)} fullWidth>
              <MenuItem value="">None</MenuItem>
              {vehicles
                .filter((vehicle) => vehicle.active)
                .map((vehicle) => (
                  <MenuItem key={vehicle.id} value={vehicle.id}>
                    {vehicle.registrationNumber}
                  </MenuItem>
                ))}
            </TextField>
            <DateField
              label="From"
              value={effectiveFrom}
              onChange={(event) => setEffectiveFrom(event.target.value)}
              required
              fullWidth
            />
            <Button type="submit" variant="contained" disabled={isAssigning || savedStops.length === 0}>
              {isAssigning ? 'Assigning…' : 'Assign student'}
            </Button>
          </FormSection>
        </form>
      ) : null}

      {dialog?.kind === 'transfer' ? (
        <TransferDialog assignment={dialog.assignment} routes={routes} vehicles={vehicles} onClose={closeDialog} onDone={finishDialog} />
      ) : null}
      {dialog?.kind === 'end' ? <EndDialog assignment={dialog.assignment} onClose={closeDialog} onDone={finishDialog} /> : null}
      {dialog?.kind === 'move' ? (
        <MoveStopDialog
          stop={dialog.stop}
          riderCount={dialog.riderCount}
          otherStops={savedStops.filter((other) => other.id !== dialog.stop.id && stops.some((item) => item.id === other.id))}
          onClose={closeDialog}
          onDone={finishDialog}
        />
      ) : null}
    </Stack>
  );
}
