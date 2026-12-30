'use client';

import AnnouncementOutlined from '@mui/icons-material/AnnouncementOutlined';
import DirectionsBusOutlined from '@mui/icons-material/DirectionsBusOutlined';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import SchoolOutlined from '@mui/icons-material/SchoolOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ApiError, apiClient } from '@/lib/api/client';
import { StudentPortalPageShell, StudentPortalSection } from '@/components/ui/StudentPortalPageShell';
import { useTerminology } from '@/lib/terminology/use-terminology';

interface ParentChild {
  linkId: string;
  student: {
    id: string;
    studentCode: string;
    name: string;
    className?: string | null;
    studentClass?: string | null;
    section?: string | null;
    status: string;
  };
}

interface ChildTransport {
  routeName: string;
  stopName: string;
  pickupTime: string | null;
  dropTime?: string | null;
  vehicleRegistration: string | null;
  driverName: string | null;
}

function Facts({ items }: { items: Array<[string, string | null | undefined]> }) {
  return (
    <Box
      component="dl"
      sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' }, gap: 1.5 }}
    >
      {items
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <Box key={label} sx={{ minWidth: 0 }}>
            <Typography component="dt" variant="caption" color="text.secondary">
              {label}
            </Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 600, overflowWrap: 'anywhere' }}>
              {value}
            </Typography>
          </Box>
        ))}
    </Box>
  );
}

function TransportDetails({ assignment }: { assignment: ChildTransport | null | 'unavailable' | undefined }) {
  const note =
    assignment === undefined
      ? 'Loading transport…'
      : assignment === 'unavailable'
        ? 'Transport details are unavailable.'
        : assignment === null
          ? 'No transport assignment.'
          : null;
  return (
    <Stack spacing={1.25}>
      <Stack direction="row" spacing={1} alignItems="center">
        <DirectionsBusOutlined color="primary" fontSize="small" />
        <Typography variant="subtitle2">Transport</Typography>
      </Stack>
      {assignment && assignment !== 'unavailable' ? (
        <Facts
          items={[
            ['Route', assignment.routeName],
            ['Stop', assignment.stopName],
            ['Pickup', assignment.pickupTime],
            ['Drop-off', assignment.dropTime],
            ['Bus', assignment.vehicleRegistration],
            ['Driver', assignment.driverName],
          ]}
        />
      ) : (
        <Typography variant="body2" color="text.secondary">
          {note}
        </Typography>
      )}
    </Stack>
  );
}

export default function ParentPortalPage() {
  const t = useTerminology();
  const [children, setChildren] = useState<ParentChild[]>([]);
  const [transportByStudent, setTransportByStudent] = useState<Record<string, ChildTransport | null | 'unavailable'>>(
    {},
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    void apiClient
      .get<{ data: ParentChild[] }>('/parent-self/children', { auth: true })
      .then(async (response) => {
        setChildren(response.data);
        const entries = await Promise.all(
          response.data.map(async (child) => {
            try {
              const transport = await apiClient.get<{ data: ChildTransport | null }>(
                `/parent-self/children/${child.student.id}/transport`,
                { auth: true },
              );
              return [child.student.id, transport.data] as const;
            } catch {
              return [child.student.id, 'unavailable'] as const;
            }
          }),
        );
        setTransportByStudent(Object.fromEntries(entries));
      })
      .catch((error) =>
        setErrorMessage(error instanceof ApiError ? error.message : 'Failed to load children'),
      )
      .finally(() => setIsLoading(false));
  }, []);

  return (
    <StudentPortalPageShell
      title="My children"
      description="Notices sent to parents appear in Notices when a student is linked to this account."
    >
      <Button
        component={Link}
        href="/notices"
        variant="contained"
        startIcon={<AnnouncementOutlined />}
        sx={{ alignSelf: 'flex-start' }}
      >
        Open notices
      </Button>
      {isLoading ? (
        <Stack spacing={1.5} aria-label="Loading parent portal">
          <Skeleton variant="rounded" height={88} />
          <Skeleton variant="rounded" height={88} />
        </Stack>
      ) : null}
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      {!isLoading && children.length === 0 ? (
        <Alert severity="info">No students are linked yet. Ask the office to link your account.</Alert>
      ) : null}
      {children.map((child) => (
        <StudentPortalSection key={child.linkId} title={child.student.name}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} alignItems="flex-start">
              <SchoolOutlined color="primary" sx={{ mt: 0.5 }} />
              <Box sx={{ flex: 1 }}>
                <Facts
                  items={[
                    ['Student code', child.student.studentCode],
                    [
                      t.unit,
                      [child.student.studentClass, child.student.section].filter(Boolean).join(' · ') ||
                        child.student.className ||
                        'Not set',
                    ],
                  ]}
                />
              </Box>
            </Stack>
            <Divider />
            <TransportDetails assignment={transportByStudent[child.student.id]} />
          </Stack>
        </StudentPortalSection>
      ))}
    </StudentPortalPageShell>
  );
}
