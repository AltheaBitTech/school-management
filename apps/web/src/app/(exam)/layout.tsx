import { ExamSessionAuthGate } from '@/components/exams/ExamSessionAuthGate';
import { AuthSessionProvider } from '@/components/providers/AuthSessionProvider';
import { SessionRefreshProvider } from '@/components/providers/SessionRefreshProvider';

/** Distraction-free layout for taking an exam: no navigation, nothing to click away to. */
export default function ExamLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <AuthSessionProvider>
      <SessionRefreshProvider>
        <ExamSessionAuthGate>{children}</ExamSessionAuthGate>
      </SessionRefreshProvider>
    </AuthSessionProvider>
  );
}
