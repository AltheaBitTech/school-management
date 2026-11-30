'use client';

import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuthSession } from '@/components/providers/AuthSessionProvider';

export function ExamSessionAuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { isReady, isAuthenticated } = useAuthSession();

  useEffect(() => {
    if (isReady && !isAuthenticated) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [isReady, isAuthenticated, pathname, router]);

  if (!isReady || !isAuthenticated) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress aria-label="Checking your session" />
      </Box>
    );
  }
  return <>{children}</>;
}
