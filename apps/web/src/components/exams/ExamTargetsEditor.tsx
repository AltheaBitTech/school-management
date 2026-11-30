'use client';

import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import { listClasses, type SchoolClass } from '@/lib/classes/classes-client';
import type { ExamDetail } from '@/lib/exams/exams-client';
import { getStudentDisplayName, listStudents } from '@/lib/students/students-client';
import { useTerminology } from '@/lib/terminology/use-terminology';

interface PickedStudent {
  id: string;
  label: string;
}

interface ExamTargetsEditorProps {
  exam: ExamDetail;
  editable: boolean;
  isSaving: boolean;
  onSave: (input: { classIds: string[]; sectionIds: string[]; studentIds: string[] }) => void;
}

export function ExamTargetsEditor({ exam, editable, isSaving, onSave }: ExamTargetsEditorProps) {
  const terms = useTerminology();
  const [classes, setClasses] = useState<SchoolClass[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [classIds, setClassIds] = useState<Set<string>>(new Set());
  const [sectionIds, setSectionIds] = useState<Set<string>>(new Set());
  const [students, setStudents] = useState<PickedStudent[]>([]);
  const [search, setSearch] = useState('');
  const [suggestions, setSuggestions] = useState<PickedStudent[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    void listClasses({ status: 'ACTIVE' })
      .then(setClasses)
      .catch((error) => setLoadError(error instanceof Error ? error.message : 'Failed to load classes'));
  }, []);

  useEffect(() => {
    setClassIds(new Set(exam.targets.flatMap((target) => (target.classId ? [target.classId] : []))));
    setSectionIds(new Set(exam.targets.flatMap((target) => (target.sectionId ? [target.sectionId] : []))));
    setStudents(exam.targets.flatMap((target) => (target.studentId ? [{ id: target.studentId, label: target.label }] : [])));
  }, [exam.targets]);

  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(() => {
      void listStudents({ search: term, status: 'ACTIVE', pageSize: 20 })
        .then((response) => {
          if (!cancelled) {
            setSuggestions(response.data.map((student) => ({ id: student.id, label: `${getStudentDisplayName(student)} (${student.studentCode})` })));
          }
        })
        .catch(() => !cancelled && setSuggestions([]))
        .finally(() => !cancelled && setIsSearching(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search]);

  const dirty = useMemo(() => {
    const original = {
      classes: exam.targets.filter((target) => target.classId).map((target) => target.classId).sort().join(),
      sections: exam.targets.filter((target) => target.sectionId).map((target) => target.sectionId).sort().join(),
      students: exam.targets.filter((target) => target.studentId).map((target) => target.studentId).sort().join(),
    };
    return (
      original.classes !== [...classIds].sort().join() ||
      original.sections !== [...sectionIds].sort().join() ||
      original.students !== students.map((student) => student.id).sort().join()
    );
  }, [classIds, sectionIds, students, exam.targets]);

  const toggle = (setter: typeof setClassIds, id: string, checked: boolean) =>
    setter((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Stack spacing={2.5}>
      <Alert severity={exam.eligibleStudentCount ? 'info' : 'warning'}>
        {exam.eligibleStudentCount
          ? `${exam.eligibleStudentCount} active student${exam.eligibleStudentCount === 1 ? '' : 's'} can take this exam.`
          : 'No students are assigned yet.'}{' '}
        Students who join a selected {terms.unit.toLowerCase()} or {terms.group.toLowerCase()} later are included automatically.
      </Alert>
      {!editable ? <Alert severity="info">Assigned students can no longer change because the exam has ended.</Alert> : null}
      {loadError ? <Alert severity="error">{loadError}</Alert> : null}

      <Box>
        <Typography variant="subtitle1" sx={{ mb: 1 }}>
          {terms.unitPlural} and {terms.groupPlural.toLowerCase()}
        </Typography>
        {classes === null && !loadError ? <Skeleton variant="rounded" height={120} /> : null}
        {classes?.length === 0 ? (
          <Typography color="text.secondary">No active {terms.unitPlural.toLowerCase()} yet. Pick individual students below.</Typography>
        ) : null}
        <Stack spacing={1.5}>
          {classes?.map((schoolClass) => {
            const wholeClass = classIds.has(schoolClass.id);
            return (
              <Paper key={schoolClass.id} variant="outlined" sx={{ p: 1.5 }}>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={wholeClass}
                      disabled={!editable}
                      onChange={(event) => toggle(setClassIds, schoolClass.id, event.target.checked)}
                    />
                  }
                  label={
                    <Typography fontWeight={600}>
                      {schoolClass.name} — whole {terms.unit.toLowerCase()} ({schoolClass.studentCount})
                    </Typography>
                  }
                />
                {schoolClass.sections.length ? (
                  <Stack direction="row" flexWrap="wrap" useFlexGap sx={{ pl: 4 }}>
                    {schoolClass.sections
                      .filter((section) => section.status === 'ACTIVE')
                      .map((section) => (
                        <FormControlLabel
                          key={section.id}
                          control={
                            <Checkbox
                              size="small"
                              checked={wholeClass || sectionIds.has(section.id)}
                              disabled={!editable || wholeClass}
                              onChange={(event) => toggle(setSectionIds, section.id, event.target.checked)}
                            />
                          }
                          label={`${terms.group} ${section.name} (${section.studentCount})`}
                        />
                      ))}
                  </Stack>
                ) : null}
              </Paper>
            );
          })}
        </Stack>
      </Box>

      <Box>
        <Typography variant="subtitle1" sx={{ mb: 0.5 }}>
          Individual students
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Build an ad-hoc batch — for example a re-test group or students from several {terms.groupPlural.toLowerCase()}.
        </Typography>
        <Autocomplete<PickedStudent, true>
          multiple
          disabled={!editable}
          options={suggestions}
          value={students}
          loading={isSearching}
          filterOptions={(options) => options}
          isOptionEqualToValue={(option, value) => option.id === value.id}
          getOptionLabel={(option) => option.label}
          onChange={(_, value) => setStudents(value)}
          onInputChange={(_, value, reason) => reason === 'input' && setSearch(value)}
          noOptionsText={search.trim().length < 2 ? 'Type at least 2 letters of a name or code' : 'No matching students'}
          renderTags={(value, getTagProps) =>
            value.map((option, index) => {
              const { key, ...props } = getTagProps({ index });
              return <Chip key={key} size="small" label={option.label} {...props} />;
            })
          }
          renderInput={(params) => <TextField {...params} label="Search students" />}
        />
      </Box>

      {editable ? (
        <Box>
          <Button
            variant="contained"
            disabled={!dirty || isSaving}
            onClick={() =>
              onSave({
                classIds: [...classIds],
                // A section inside a whole-class pick is redundant.
                sectionIds: [...sectionIds].filter(
                  (sectionId) => !classes?.some((item) => classIds.has(item.id) && item.sections.some((section) => section.id === sectionId)),
                ),
                studentIds: students.map((student) => student.id),
              })
            }
          >
            {isSaving ? 'Saving…' : 'Save assigned students'}
          </Button>
        </Box>
      ) : null}
    </Stack>
  );
}
