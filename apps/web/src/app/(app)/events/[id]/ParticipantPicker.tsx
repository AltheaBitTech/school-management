'use client';

import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import type { EventParticipantType } from '@/lib/events/events-client';
import { getStaffDisplayName, listStaff, type StaffMember } from '@/lib/staff/staff-client';
import { getStudentDisplayName, listStudents, type Student } from '@/lib/students/students-client';

export interface ParticipantOption {
  id: string;
  name: string;
  detail: string;
}

const PAGE_SIZE = 50;

export function staffOption(member: StaffMember): ParticipantOption {
  return {
    id: member.id,
    name: getStaffDisplayName(member),
    detail: [member.employeeCode, member.designation].filter(Boolean).join(' · '),
  };
}

export function studentOption(student: Student): ParticipantOption {
  return {
    id: student.id,
    name: getStudentDisplayName(student),
    detail: [student.studentCode, student.className || student.studentClass].filter(Boolean).join(' · '),
  };
}

const terms = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

export function matchParticipants(options: ParticipantOption[], query: string, excluded: Set<string>) {
  const words = terms(query);
  return options.filter((option) => {
    const haystack = `${option.name} ${option.detail}`.toLowerCase();
    return !excluded.has(option.id) && words.every((word) => haystack.includes(word));
  });
}

async function searchParticipants(type: EventParticipantType, search: string): Promise<ParticipantOption[]> {
  if (type === 'STAFF') {
    const response = await listStaff({
      page: 1,
      pageSize: PAGE_SIZE,
      employmentStatus: 'ACTIVE',
      excludeParents: true,
      search,
    });
    return response.data.map(staffOption);
  }
  const response = await listStudents({ page: 1, pageSize: PAGE_SIZE, status: 'ACTIVE', search });
  return response.data.map(studentOption);
}

export function ParticipantPicker({
  type,
  initialOptions,
  excludedIds,
  value,
  onChange,
}: {
  type: EventParticipantType;
  initialOptions: ParticipantOption[];
  excludedIds: Set<string>;
  value: ParticipantOption | null;
  onChange: (value: ParticipantOption | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<ParticipantOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  // The directory search matches one field at a time, so "Asha Rao" is sent as "asha".
  const serverTerm = terms(query)[0] ?? '';

  useEffect(() => {
    if (serverTerm.length < 2) {
      setRemote([]);
      setIsSearching(false);
      return undefined;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(() => {
      searchParticipants(type, serverTerm)
        .then((found) => {
          if (!cancelled) setRemote(found);
        })
        .catch(() => {
          if (!cancelled) setRemote([]);
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [serverTerm, type]);

  const options = useMemo(() => {
    const merged = new Map(initialOptions.map((option) => [option.id, option]));
    for (const option of remote) merged.set(option.id, option);
    return [...merged.values()];
  }, [initialOptions, remote]);

  return (
    <Autocomplete<ParticipantOption>
      options={options}
      value={value}
      onChange={(_, next) => onChange(next)}
      onInputChange={(_, text, reason) => setQuery(reason === 'input' ? text : '')}
      filterOptions={(items) => matchParticipants(items, query, excludedIds)}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      getOptionLabel={(option) => option.name}
      loading={isSearching}
      loadingText="Searching…"
      noOptionsText="No matching people to add"
      autoHighlight
      openOnFocus
      renderOption={({ key, ...props }, option) => (
        <Box component="li" key={key} {...props}>
          <Box>
            <Typography variant="body2">{option.name}</Typography>
            <Typography variant="caption" color="text.secondary">
              {option.detail}
            </Typography>
          </Box>
        </Box>
      )}
      renderInput={(params) => (
        <TextField {...params} label="Participant" placeholder="Search by name or ID" />
      )}
      sx={{ minWidth: { sm: 320 } }}
    />
  );
}
