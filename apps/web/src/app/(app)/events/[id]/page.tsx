'use client';

import EventOutlined from '@mui/icons-material/EventOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Divider from '@mui/material/Divider';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { ResponsiveTable } from '@/components/ui/AppTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import { listStaff, type StaffMember } from '@/lib/staff/staff-client';
import { listStudents, type Student } from '@/lib/students/students-client';
import { ParticipantPicker, staffOption, studentOption, type ParticipantOption } from './ParticipantPicker';
import { listClasses, type SchoolClass } from '@/lib/classes/classes-client';
import {
  addEventParticipant,
  archiveEvent,
  cancelEvent,
  completeEvent,
  formatEventDateTime,
  formatEventStatus,
  formatEventType,
  getEvent,
  removeEventParticipant,
  scheduleEvent,
  type CampusEvent,
  type EventParticipantType,
} from '@/lib/events/events-client';
import { getCurrentOrganization } from '@/lib/organizations/organizations-client';

export default function EventDetailPage() {
  const canUpdate = useCan('event.update');
  const canCancel = useCan('event.cancel');
  const canComplete = useCan('event.complete');
  const canArchive = useCan('event.archive');
  const canManageParticipants = useCan('event.manage_participants');
  const params = useParams<{ id: string }>();
  const eventId = params.id;
  const [event, setEvent] = useState<CampusEvent | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [participantType, setParticipantType] = useState<EventParticipantType>('STAFF');
  const [participant, setParticipant] = useState<ParticipantOption | null>(null);
  const participantOptions = useMemo(
    () => (participantType === 'STAFF' ? staff.map(staffOption) : students.map(studentOption)),
    [participantType, staff, students],
  );
  const excludedIds = useMemo(
    () =>
      new Set(
        (event?.participants ?? [])
          .filter((item) => item.participantType === participantType)
          .map((item) => item.participantId),
      ),
    [event, participantType],
  );
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [bulkSectionId, setBulkSectionId] = useState('');
  const [bulkClassId, setBulkClassId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isActing, setIsActing] = useState(false);
  const [isForbidden, setIsForbidden] = useState(false);
  const [isNotFound, setIsNotFound] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [organizationTimezone, setOrganizationTimezone] = useState('UTC');

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setIsLoading(true);
      try {
        const [eventData, organization] = await Promise.all([
          getEvent(eventId),
          getCurrentOrganization(),
        ]);
        if (!cancelled) {
          setEvent(eventData);
          setOrganizationTimezone(organization.timezone);
        }
        const [staffResult, studentResult] = await Promise.allSettled([
          listStaff({ page: 1, pageSize: 100, employmentStatus: 'ACTIVE', sortBy: 'firstName', sortOrder: 'asc', excludeParents: true }),
          listStudents({ page: 1, pageSize: 100, status: 'ACTIVE' }),
        ]);
        if (!cancelled && staffResult.status === 'fulfilled') setStaff(staffResult.value.data);
        if (!cancelled && studentResult.status === 'fulfilled') setStudents(studentResult.value.data);
        const classList = await listClasses({ status: 'ACTIVE' }).catch(() => [] as SchoolClass[]);
        if (!cancelled) setClasses(classList);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
        else if (error instanceof ApiError && error.statusCode === 404) setIsNotFound(true);
        else setErrorMessage(error instanceof Error ? error.message : 'Failed to load event');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [eventId]);

  async function perform(action: () => Promise<CampusEvent>, message: string): Promise<void> {
    setIsActing(true); setErrorMessage(null); setSuccessMessage(null);
    try { setEvent(await action()); setSuccessMessage(message); }
    catch (error) {
      if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
      else {
        setErrorMessage(error instanceof Error ? error.message : 'Action failed');
        await getEvent(eventId).then(setEvent).catch(() => undefined);
      }
    } finally { setIsActing(false); }
  }

  async function addParticipant(): Promise<void> {
    if (!event || !participant) return;
    setIsActing(true); setErrorMessage(null); setSuccessMessage(null);
    try { await addEventParticipant(event.id, { participantType, participantId: participant.id }); setEvent(await getEvent(event.id)); setParticipant(null); setSuccessMessage('Participant added.'); }
    catch (error) { setErrorMessage(error instanceof Error ? error.message : 'Failed to add participant'); }
    finally { setIsActing(false); }
  }

  async function addSectionStudents(): Promise<void> {
    if (!event || !bulkSectionId) return;
    setIsActing(true); setErrorMessage(null); setSuccessMessage(null);
    try {
      const existing = new Set(
        event.participants.filter((p) => p.participantType === 'STUDENT').map((p) => p.participantId),
      );
      const sectionStudents: Student[] = [];
      for (let page = 1; page <= 20; page += 1) {
        const result = await listStudents({ page, pageSize: 100, status: 'ACTIVE', sectionId: bulkSectionId });
        sectionStudents.push(...result.data);
        if (result.data.length < 100) break;
      }
      const pending = sectionStudents.filter((student) => !existing.has(student.id));
      let added = 0;
      for (const student of pending) {
        await addEventParticipant(event.id, { participantType: 'STUDENT', participantId: student.id });
        added += 1;
      }
      setEvent(await getEvent(event.id));
      setSuccessMessage(
        sectionStudents.length === 0
          ? 'No active students are enrolled in that section.'
          : `Added ${added} student${added === 1 ? '' : 's'}. ${sectionStudents.length - added} already invited.`,
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to add the section');
      await getEvent(eventId).then(setEvent).catch(() => undefined);
    } finally {
      setIsActing(false);
    }
  }

  async function addStudents(label: string, load: () => Promise<Student[]>): Promise<void> {
    if (!event) return;
    setIsActing(true); setErrorMessage(null); setSuccessMessage(null);
    try {
      const existing = new Set(
        event.participants.filter((p) => p.participantType === 'STUDENT').map((p) => p.participantId),
      );
      const studentsToAdd = await load();
      const pending = studentsToAdd.filter((student) => !existing.has(student.id));
      for (const student of pending) {
        await addEventParticipant(event.id, { participantType: 'STUDENT', participantId: student.id });
      }
      setEvent(await getEvent(event.id));
      setSuccessMessage(`Added ${pending.length} student${pending.length === 1 ? '' : 's'} from ${label}. ${studentsToAdd.length - pending.length} already invited.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to add participants');
      await getEvent(eventId).then(setEvent).catch(() => undefined);
    } finally {
      setIsActing(false);
    }
  }

  async function loadActiveStudents(sectionId?: string): Promise<Student[]> {
    const collected: Student[] = [];
    for (let page = 1; page <= 20; page += 1) {
      const result = await listStudents({ page, pageSize: 100, status: 'ACTIVE', ...(sectionId ? { sectionId } : {}) });
      collected.push(...result.data);
      if (result.data.length < 100) break;
    }
    return collected;
  }

  async function addClassTeachers(): Promise<void> {
    if (!event) return;
    setIsActing(true); setErrorMessage(null); setSuccessMessage(null);
    try {
      const existing = new Set(
        event.participants.filter((p) => p.participantType === 'STAFF').map((p) => p.participantId),
      );
      const teacherIds = [...new Set(classes.flatMap((schoolClass) => schoolClass.sections.map((section) => section.classTeacherId).filter((id): id is string => Boolean(id))))];
      const pending = teacherIds.filter((id) => !existing.has(id));
      for (const staffId of pending) {
        await addEventParticipant(event.id, { participantType: 'STAFF', participantId: staffId });
      }
      setEvent(await getEvent(event.id));
      setSuccessMessage(`Added ${pending.length} class teacher${pending.length === 1 ? '' : 's'}.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to add class teachers');
      await getEvent(eventId).then(setEvent).catch(() => undefined);
    } finally {
      setIsActing(false);
    }
  }

  async function removeParticipant(id: string): Promise<void> {
    if (!event) return;
    setIsActing(true); setErrorMessage(null);
    try { await removeEventParticipant(event.id, id); setEvent(await getEvent(event.id)); setSuccessMessage('Participant removed.'); }
    catch (error) { setErrorMessage(error instanceof Error ? error.message : 'Failed to remove participant'); }
    finally { setIsActing(false); }
  }

  if (isForbidden) return <ForbiddenState />;
  if (isLoading) {
    return (
      <Stack spacing={3}>
        <PageHeader title="Event" description="Loading this event." icon={EventOutlined} />
        <CircularProgress aria-label="Loading event" />
      </Stack>
    );
  }
  if (isNotFound) return <Alert severity="error">Event not found.</Alert>;
  if (!event) return <Alert severity="error">{errorMessage ?? 'Event could not be loaded.'}</Alert>;

  const editable = event.status === 'DRAFT' || event.status === 'SCHEDULED';
  const staffCount = event.participants.filter((participant) => participant.participantType === 'STAFF').length;
  const studentCount = event.participants.filter((participant) => participant.participantType === 'STUDENT').length;

  return (
    <Stack spacing={3}>
      <PageHeader
        title={event.title}
        description={`${formatEventType(event.type)} at ${event.venue.name}`}
        icon={EventOutlined}
        actions={
        <Stack direction="row" spacing={1} flexWrap="wrap">
          {canUpdate && editable && <Button component={Link} href={`/events/${event.id}/edit`}>Edit</Button>}
          {canCancel && (event.status === 'DRAFT' || event.status === 'SCHEDULED') ? <Button color="error" disabled={isActing} onClick={() => void perform(() => cancelEvent(event.id), 'Event cancelled.')}>Cancel</Button> : null}
          {canUpdate && event.status === 'DRAFT' && <Button variant="outlined" disabled={isActing} onClick={() => void perform(() => scheduleEvent(event.id), 'Event scheduled.')}>Schedule</Button>}
          {canComplete && event.status === 'SCHEDULED' && <Button variant="contained" disabled={isActing} onClick={() => void perform(() => completeEvent(event.id), 'Event completed.')}>Complete</Button>}
          {canArchive && event.status === 'COMPLETED' && <Button variant="contained" disabled={isActing} onClick={() => void perform(() => archiveEvent(event.id), 'Event archived.')}>Archive</Button>}
        </Stack>
        }
      />
      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
      {successMessage && <Alert severity="success">{successMessage}</Alert>}
      <StatusChip status={event.status} label={formatEventStatus(event.status)} />
      <Stack spacing={1}><Typography><strong>When:</strong> {formatEventDateTime(event.startAt, organizationTimezone)} - {formatEventDateTime(event.endAt, organizationTimezone)}</Typography><Typography><strong>Venue:</strong> {event.venue.name}{event.venue.location ? `, ${event.venue.location}` : ''}</Typography><Typography><strong>Description:</strong> {event.description || 'No description.'}</Typography></Stack>
      <Divider />
      <Stack spacing={2}>
        <Typography variant="h6">
          Participants ({event.participants.length})
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {studentCount} students, {staffCount} staff
        </Typography>
        {canManageParticipants && editable && <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}><TextField select label="Type" value={participantType} onChange={(input) => { setParticipantType(input.target.value as EventParticipantType); setParticipant(null); }} sx={{ minWidth: 140 }}><MenuItem value="STAFF">Staff</MenuItem><MenuItem value="STUDENT">Student</MenuItem></TextField><ParticipantPicker key={participantType} type={participantType} initialOptions={participantOptions} excludedIds={excludedIds} value={participant} onChange={setParticipant} /><Button variant="outlined" disabled={!participant || isActing} onClick={() => void addParticipant()}>Add</Button></Stack>}
        {canManageParticipants && editable && classes.length > 0 ? (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mt: 1.5 }}>
            <TextField
              select
              label="Add a whole section"
              value={bulkSectionId}
              onChange={(input) => setBulkSectionId(input.target.value)}
              sx={{ minWidth: 260 }}
              helperText="Invites every active student in the section who is not already a participant."
            >
              <MenuItem value="">Select section</MenuItem>
              {classes.flatMap((schoolClass) =>
                schoolClass.sections
                  .filter((section) => section.status === 'ACTIVE')
                  .map((section) => (
                    <MenuItem key={section.id} value={section.id}>
                      {schoolClass.name} - {section.name} ({section.studentCount})
                    </MenuItem>
                  )),
              )}
            </TextField>
            <Button variant="outlined" disabled={!bulkSectionId || isActing} onClick={() => void addSectionStudents()} sx={{ alignSelf: { sm: 'flex-start' } }}>
              Add section
            </Button>
          </Stack>
        ) : null}
        {canManageParticipants && editable && classes.length > 0 ? (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
            <TextField select label="Add a whole class" value={bulkClassId} onChange={(input) => setBulkClassId(input.target.value)} sx={{ minWidth: 220 }}>
              <MenuItem value="">Select class</MenuItem>
              {classes.map((schoolClass) => (
                <MenuItem key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</MenuItem>
              ))}
            </TextField>
            <Button
              variant="outlined"
              disabled={!bulkClassId || isActing}
              onClick={() => {
                const schoolClass = classes.find((item) => item.id === bulkClassId);
                const sectionIds = new Set((schoolClass?.sections ?? []).map((section) => section.id));
                void addStudents(schoolClass?.name ?? 'the class', async () => {
                  const all = await loadActiveStudents();
                  return all.filter((student) => student.sectionId && sectionIds.has(student.sectionId));
                });
              }}
            >
              Add class
            </Button>
            <Button variant="outlined" disabled={isActing} onClick={() => void addStudents('all classes', () => loadActiveStudents())}>
              Add all students
            </Button>
            <Button variant="outlined" disabled={isActing} onClick={() => void addClassTeachers()}>
              Add class teachers
            </Button>
          </Stack>
        ) : null}
        {event.participants.length === 0 ? (
          <Typography color="text.secondary">No participants assigned.</Typography>
        ) : (
          <ResponsiveTable size="small" aria-label="Event participants">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>ID</TableCell>
                <TableCell>Class / department</TableCell>
                {canManageParticipants && editable ? <TableCell align="right">Actions</TableCell> : null}
              </TableRow>
            </TableHead>
            <TableBody>
              {event.participants.map((participant) => (
                <TableRow key={participant.id}>
                  <TableCell>{participant.displayName || 'Unavailable'}</TableCell>
                  <TableCell>{participant.participantType === 'STAFF' ? 'Staff' : 'Student'}</TableCell>
                  <TableCell>{participant.participantCode || '—'}</TableCell>
                  <TableCell>{participant.detail || '—'}</TableCell>
                  {canManageParticipants && editable ? (
                    <TableCell align="right">
                      <Button size="small" color="error" disabled={isActing} onClick={() => void removeParticipant(participant.id)}>
                        Remove
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </ResponsiveTable>
        )}
      </Stack>
      <Button component={Link} href="/events" sx={{ alignSelf: 'flex-start' }}>Back to events</Button>
    </Stack>
  );
}
