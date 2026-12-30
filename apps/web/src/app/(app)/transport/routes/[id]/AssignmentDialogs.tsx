'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState, type FormEvent, type ReactNode } from 'react';
import { DateField } from '@/components/ui/DateField';
import { localDateToday, validateOptionalDate } from '@/lib/forms/validators';
import {
  endTransport,
  moveStopStudents,
  transferTransport,
  type TransportAssignment,
  type TransportRoute,
  type TransportStop,
  type TransportVehicle,
} from '@/lib/transport/transport-client';

interface DialogShellProps {
  title: string;
  description: string;
  submitLabel: string;
  canSubmit: boolean;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}

function DialogShell({ title, description, submitLabel, canSubmit, onSubmit, onClose, children }: DialogShellProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!canSubmit) return;
    setIsSaving(true);
    setError(null);
    try {
      await onSubmit();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The change could not be saved.');
      setIsSaving(false);
    }
  }

  return (
    <Dialog open onClose={isSaving ? undefined : onClose} fullWidth maxWidth="xs">
      <form onSubmit={handleSubmit}>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <DialogContentText>{description}</DialogContentText>
            {error ? <Alert severity="error">{error}</Alert> : null}
            {children}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={!canSubmit || isSaving}>
            {isSaving ? 'Saving…' : submitLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

const validDate = (value: string) => Boolean(value) && !validateOptionalDate(value);

function defaultDate(assignment: TransportAssignment): string {
  const today = localDateToday();
  return assignment.effectiveFrom > today ? assignment.effectiveFrom : today;
}

interface Callbacks {
  onClose: () => void;
  onDone: (message: string) => void;
}

export function TransferDialog({
  assignment,
  routes,
  vehicles,
  onClose,
  onDone,
}: Callbacks & { assignment: TransportAssignment; routes: TransportRoute[]; vehicles: TransportVehicle[] }) {
  const [routeId, setRouteId] = useState(assignment.routeId);
  const [stopId, setStopId] = useState(assignment.stopId);
  const [vehicleId, setVehicleId] = useState(assignment.vehicleId ?? '');
  const [date, setDate] = useState(defaultDate(assignment));
  const stops = routes.find((route) => route.id === routeId)?.stops ?? [];
  const changed = stopId !== assignment.stopId || vehicleId !== (assignment.vehicleId ?? '');

  return (
    <DialogShell
      title={`Change transport for ${assignment.studentName}`}
      description="The current assignment ends the day before and stays in the history."
      submitLabel="Save change"
      canSubmit={Boolean(stopId) && changed && validDate(date)}
      onClose={onClose}
      onSubmit={async () => {
        await transferTransport(assignment.id, {
          routeId,
          stopId,
          vehicleId: vehicleId || null,
          effectiveFrom: date,
        });
        onDone(`Transport updated for ${assignment.studentName}.`);
      }}
    >
      <TextField
        select
        label="Route"
        value={routeId}
        onChange={(event) => {
          setRouteId(event.target.value);
          setStopId(event.target.value === assignment.routeId ? assignment.stopId : '');
        }}
        required
      >
        {routes
          .filter((route) => route.active || route.id === assignment.routeId)
          .map((route) => (
            <MenuItem key={route.id} value={route.id}>
              {route.name}
            </MenuItem>
          ))}
      </TextField>
      <TextField
        select
        label="Stop"
        value={stopId}
        onChange={(event) => setStopId(event.target.value)}
        required
        helperText={stops.length === 0 ? 'This route has no stops yet.' : undefined}
      >
        {stops.map((stop) => (
          <MenuItem key={stop.id} value={stop.id}>
            {stop.name}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        label="Vehicle"
        value={vehicleId}
        onChange={(event) => setVehicleId(event.target.value)}
        slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
      >
        <MenuItem value="">None</MenuItem>
        {vehicles
          .filter((vehicle) => vehicle.active || vehicle.id === assignment.vehicleId)
          .map((vehicle) => (
            <MenuItem key={vehicle.id} value={vehicle.id}>
              {vehicle.registrationNumber}
            </MenuItem>
          ))}
      </TextField>
      <DateField
        label="Effective from"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        inputProps={{ min: assignment.effectiveFrom, ...(assignment.effectiveTo ? { max: assignment.effectiveTo } : {}) }}
        helperText={changed ? undefined : 'Choose a different route, stop or vehicle.'}
        required
      />
    </DialogShell>
  );
}

export function EndDialog({ assignment, onClose, onDone }: Callbacks & { assignment: TransportAssignment }) {
  const [date, setDate] = useState(defaultDate(assignment));
  return (
    <DialogShell
      title={`End transport for ${assignment.studentName}?`}
      description="The assignment stays in the history."
      submitLabel="End transport"
      canSubmit={validDate(date)}
      onClose={onClose}
      onSubmit={async () => {
        await endTransport(assignment.id, date);
        onDone(`Transport for ${assignment.studentName} ends on ${date}.`);
      }}
    >
      <DateField
        label="Last day"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        inputProps={{ min: assignment.effectiveFrom }}
        required
      />
    </DialogShell>
  );
}

export function MoveStopDialog({
  stop,
  otherStops,
  riderCount,
  onClose,
  onDone,
}: Callbacks & { stop: TransportStop; otherStops: TransportStop[]; riderCount: number }) {
  const [targetId, setTargetId] = useState('');
  const [date, setDate] = useState(localDateToday());
  const riders = `${riderCount} student${riderCount === 1 ? '' : 's'}`;
  return (
    <DialogShell
      title={`Move students from ${stop.name}`}
      description={
        otherStops.length > 0
          ? `${riders} use this stop. Move them to another stop on this route before removing it.`
          : `${riders} use this stop. Add and save another stop first, or move them to another route.`
      }
      submitLabel="Move students"
      canSubmit={Boolean(targetId) && validDate(date)}
      onClose={onClose}
      onSubmit={async () => {
        const { moved } = await moveStopStudents(stop.id, { stopId: targetId, effectiveFrom: date });
        onDone(`Moved ${moved} student${moved === 1 ? '' : 's'}. Save the stops to finish removing ${stop.name}.`);
      }}
    >
      <TextField select label="New stop" value={targetId} onChange={(event) => setTargetId(event.target.value)} required>
        {otherStops.map((other) => (
          <MenuItem key={other.id} value={other.id}>
            {other.name}
          </MenuItem>
        ))}
      </TextField>
      <DateField
        label="Effective from"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        inputProps={{ max: localDateToday() }}
        helperText="Today or earlier, so the stop can be removed now."
        required
      />
    </DialogShell>
  );
}
