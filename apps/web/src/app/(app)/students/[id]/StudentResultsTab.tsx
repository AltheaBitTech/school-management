'use client';

import Alert from '@mui/material/Alert';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppTable } from '@/components/ui/AppTable';
import { apiClient, ApiError } from '@/lib/api/client';

interface StudentExamResultRow {
  attemptId: string;
  examId: string;
  title: string;
  subject: string | null;
  status: string;
  score: number | null;
  totalMarks: number;
  passMarks: number | null;
  passed: boolean | null;
  submittedAt: string | null;
}

export function StudentResultsTab({ studentId }: { studentId: string }) {
  const [rows, setRows] = useState<StudentExamResultRow[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<{ data: StudentExamResultRow[] }>(`/exams/students/${studentId}/results`, { auth: true })
      .then((response) => {
        if (!cancelled) setRows(response.data);
      })
      .catch((error) => {
        if (cancelled) return;
        setRows([]);
        setErrorMessage(
          error instanceof ApiError && error.statusCode === 403
            ? 'You do not have permission to view exam results.'
            : error instanceof Error
              ? error.message
              : 'Results could not be loaded.',
        );
      });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="h6">Results</Typography>
          <Typography variant="body2" color="text.secondary">
            Scores appear here after an exam has ended and its results are released.
          </Typography>
          {rows === null ? <CircularProgress size={22} aria-label="Loading results" /> : null}
          {errorMessage ? <Alert severity="warning">{errorMessage}</Alert> : null}
          {rows && rows.length === 0 && !errorMessage ? (
            <Typography variant="body2" color="text.secondary">
              No released exam results for this student yet.
            </Typography>
          ) : null}
          {rows && rows.length > 0 ? (
            <AppTable aria-label="Exam results" minWidth={520}>
              <TableHead>
                <TableRow>
                  <TableCell>Exam</TableCell>
                  <TableCell>Subject</TableCell>
                  <TableCell>Score</TableCell>
                  <TableCell>Result</TableCell>
                  <TableCell>Submitted</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.attemptId}>
                    <TableCell>
                      <Link href={`/exams/${row.examId}`}>{row.title}</Link>
                    </TableCell>
                    <TableCell>{row.subject ?? '—'}</TableCell>
                    <TableCell>{row.score === null ? '—' : `${row.score} / ${row.totalMarks}`}</TableCell>
                    <TableCell>
                      {row.passed === null ? (
                        '—'
                      ) : (
                        <Chip size="small" color={row.passed ? 'success' : 'error'} label={row.passed ? 'Pass' : 'Fail'} />
                      )}
                    </TableCell>
                    <TableCell>{row.submittedAt ? new Date(row.submittedAt).toLocaleString() : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AppTable>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}
