'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { DateField } from '@/components/ui/DateField';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { AppTable, EmptyState, LoadingState, TableIconLink, TablePaginationBar } from '@/components/ui/AppTable';
import { DocumentTypeChip } from '@/components/ui/DocumentTypeChip';
import { ListPageShell } from '@/components/ui/ListPageShell';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import { useCan } from '@/lib/auth/use-can';
import {
  DOCUMENT_TYPES,
  formatDocumentDateTime,
  formatDocumentType,
  getDocumentOwnerLabel,
  listDocuments,
  type DocumentType,
  type GeneratedDocument,
} from '@/lib/documents/documents-client';

export default function DocumentsPage() {
  const canGenerate = useCan('document.generate');
  const canEditWording = useCan('document.template.update');
  const [documents, setDocuments] = useState<GeneratedDocument[]>([]);
  const [documentTypeFilter, setDocumentTypeFilter] = useState<DocumentType | ''>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadDocuments(): Promise<void> {
      setIsLoading(true);
      setErrorMessage(null);
      setIsForbidden(false);

      try {
        const response = await listDocuments({
          page,
          pageSize: 25,
          documentType: documentTypeFilter || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        });
        if (!cancelled) {
          setDocuments(response.data);
          setTotalPages(response.meta.totalPages);
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.statusCode === 403) {
          setIsForbidden(true);
        } else {
          setErrorMessage(error instanceof Error ? error.message : 'Failed to load documents');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadDocuments();

    return () => {
      cancelled = true;
    };
  }, [documentTypeFilter, fromDate, toDate, page]);

  if (isForbidden) {
    return <ForbiddenState />;
  }

  return (
    <ListPageShell
      title="Documents"
      description="View generated certificates and official documents for your organization."
      icon={DescriptionOutlined}
      actions={
        <>
          {canEditWording ? (
            <Button component={Link} href="/documents/templates" variant="outlined">
              Certificate wording
            </Button>
          ) : null}
          {canGenerate ? (
            <Button component={Link} href="/documents/generate" variant="contained" startIcon={<AddOutlined />}>
              Generate document
            </Button>
          ) : null}
        </>
      }
      filters={
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} useFlexGap flexWrap="wrap">
      <TextField
        select
        label="Document type"
        value={documentTypeFilter}
        onChange={(event) => {
          setDocumentTypeFilter(event.target.value as DocumentType | '');
          setPage(1);
        }}
        sx={{ minWidth: 220, maxWidth: 320 }}
      >
        <MenuItem value="">All types</MenuItem>
        {DOCUMENT_TYPES.map((type) => (
          <MenuItem key={type} value={type}>
            {formatDocumentType(type)}
          </MenuItem>
        ))}
      </TextField>
      <DateField
        label="From"
        type="date"
        value={fromDate}
        onChange={(event) => {
          setFromDate(event.target.value);
          setPage(1);
        }}
        InputLabelProps={{ shrink: true }}
        sx={{ minWidth: 180 }}
      />
      <DateField
        label="To"
        type="date"
        value={toDate}
        onChange={(event) => {
          setToDate(event.target.value);
          setPage(1);
        }}
        InputLabelProps={{ shrink: true }}
        sx={{ minWidth: 180 }}
      />
      </Stack>
      }
    >
      {isLoading ? <LoadingState label="Loading documents" columnCount={6} /> : null}

      {errorMessage && !isLoading ? <Alert severity="error">{errorMessage}</Alert> : null}

      {!isLoading && documents.length === 0 ? (
        <EmptyState
          icon={DescriptionOutlined}
          message={
            canGenerate
              ? 'No generated documents yet. Create your first certificate or pass.'
              : 'No generated documents yet.'
          }
          action={
            canGenerate ? (
              <Button component={Link} href="/documents/generate" variant="contained" startIcon={<AddOutlined />}>
                Generate document
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {!isLoading && documents.length > 0 ? (
        <AppTable aria-label="Documents">
          <TableHead>
            <TableRow>
              <TableCell>Document type</TableCell>
              <TableCell>Subject</TableCell>
              <TableCell>Generated</TableCell>
              <TableCell>Generated by</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {documents.map((document) => (
              <TableRow key={document.id} hover>
                <TableCell>
                  <DocumentTypeChip documentType={document.documentType} />
                </TableCell>
                <TableCell>{getDocumentOwnerLabel(document)}</TableCell>
                <TableCell>{formatDocumentDateTime(document.createdAt)}</TableCell>
                <TableCell>{document.generatedBy?.email ?? '—'}</TableCell>
                <TableCell>
                  <StatusChip status={document.status} />
                </TableCell>
                <TableCell align="right">
                  <TableIconLink href={`/documents/${document.id}`} label="View document" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AppTable>
      ) : null}
      {!isLoading && !errorMessage ? (
        <TablePaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
      ) : null}
    </ListPageShell>
  );
}
