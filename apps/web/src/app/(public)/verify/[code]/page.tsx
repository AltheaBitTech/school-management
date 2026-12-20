'use client';

import VerifiedOutlined from '@mui/icons-material/VerifiedOutlined';
import GppBadOutlined from '@mui/icons-material/GppBadOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getApiV1BaseUrl } from '@/lib/api/config';

interface VerificationResult {
  status: 'VALID' | 'SUPERSEDED';
  issuer: string;
  documentType: string;
  referenceNumber: string | null;
  subjectName: string | null;
  issuedOn: string;
  supersededOn: string | null;
}

const TYPE_LABELS: Record<string, string> = {
  BONAFIDE_CERTIFICATE: 'Bonafide certificate',
  CHARACTER_CERTIFICATE: 'Character certificate',
  EXPERIENCE_LETTER: 'Experience certificate',
  SALARY_CERTIFICATE: 'Salary certificate',
  VISITOR_PASS: 'Visitor pass',
  STUDENT_ID_CARD: 'Student ID card',
  STAFF_ID_CARD: 'Staff ID card',
};

export default function VerifyDocumentPage() {
  const params = useParams<{ code: string }>();
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`${getApiV1BaseUrl()}/public/documents/verify/${encodeURIComponent(params.code)}`)
      .then(async (response) => {
        if (cancelled) return;
        if (response.status === 404) {
          setErrorMessage('No document matches this code. Check the code printed on the document.');
          return;
        }
        if (response.status === 429) {
          setErrorMessage('Too many verification attempts. Wait a minute and try again.');
          return;
        }
        if (!response.ok) {
          setErrorMessage('The document could not be verified right now. Try again shortly.');
          return;
        }
        const payload = (await response.json()) as { data: VerificationResult };
        setResult(payload.data);
      })
      .catch(() => {
        if (!cancelled) setErrorMessage('The document could not be verified right now. Try again shortly.');
      });
    return () => {
      cancelled = true;
    };
  }, [params.code]);

  const rows: Array<[string, string]> = result
    ? [
        ['Issued by', result.issuer],
        ['Document', TYPE_LABELS[result.documentType] ?? 'Document'],
        ['Issued to', result.subjectName ?? '—'],
        ['Reference', result.referenceNumber ?? '—'],
        ['Issued on', result.issuedOn],
      ]
    : [];

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, bgcolor: 'background.default' }}>
      <Card sx={{ width: '100%', maxWidth: 520 }}>
        <CardContent>
          <Typography variant="overline" color="text.secondary">
            Document verification
          </Typography>
          {!result && !errorMessage ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress aria-label="Verifying document" />
            </Box>
          ) : null}
          {errorMessage ? <Alert severity="warning">{errorMessage}</Alert> : null}
          {result ? (
            <Stack spacing={2} sx={{ mt: 1 }}>
              <Stack direction="row" spacing={1.5} alignItems="center">
                {result.status === 'VALID' ? (
                  <VerifiedOutlined color="success" fontSize="large" />
                ) : (
                  <GppBadOutlined color="warning" fontSize="large" />
                )}
                <Box>
                  <Typography variant="h6">
                    {result.status === 'VALID' ? 'This document is genuine' : 'This copy has been replaced'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {result.status === 'VALID'
                      ? 'The details below match the record held by the issuing institution.'
                      : `A newer copy was issued on ${result.supersededOn ?? 'a later date'}. Ask the holder for the latest copy.`}
                  </Typography>
                </Box>
              </Stack>
              <Stack spacing={1}>
                {rows.map(([label, value]) => (
                  <Stack key={label} direction="row" justifyContent="space-between" spacing={2}>
                    <Typography variant="body2" color="text.secondary">
                      {label}
                    </Typography>
                    <Typography variant="body2" fontWeight={600} textAlign="right">
                      {value}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            </Stack>
          ) : null}
        </CardContent>
      </Card>
    </Box>
  );
}
