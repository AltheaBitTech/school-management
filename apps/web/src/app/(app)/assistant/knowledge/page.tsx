'use client';

import AddOutlined from '@mui/icons-material/AddOutlined';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AppTable, EmptyState, LoadingState } from '@/components/ui/AppTable';
import { ListPageShell } from '@/components/ui/ListPageShell';
import { StatusChip } from '@/components/ui/StatusChip';
import { ApiError } from '@/lib/api/client';
import {
  archiveKnowledgeDocument,
  createKnowledgeDocument,
  listKnowledgeDocuments,
  reindexKnowledgeDocument,
  type KnowledgeDocument,
  type KnowledgeDocumentStatus,
} from '@/lib/assistant/assistant-client';
import { useCan } from '@/lib/auth/use-can';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, uploadFile } from '@/lib/files/files-client';
import { listOrganizationRoles, type OrganizationRole } from '@/lib/rbac/roles-client';

const STATUS_LABELS: Record<KnowledgeDocumentStatus, string> = {
  PENDING: 'Indexing',
  INDEXED: 'Ready',
  FAILED: 'Failed',
};

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.statusCode < 500 ? error.message : fallback;
}

interface AddDocumentDialogProps {
  open: boolean;
  roles: OrganizationRole[];
  onClose: () => void;
  onAdded: (document: KnowledgeDocument) => void;
}

function AddDocumentDialog({ open, roles, onClose, onAdded }: AddDocumentDialogProps) {
  const { showError } = useAppSnackbar();
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [audience, setAudience] = useState<string[]>([]);
  const [errors, setErrors] = useState<{ title?: string; file?: string }>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle('');
      setFile(null);
      setAudience([]);
      setErrors({});
    }
  }, [open]);

  const validateTitle = (value: string) => (value.trim() ? undefined : 'Enter a title');
  const validateFile = (value: File | null) => {
    if (!value) return 'Choose a PDF file';
    if (value.type !== 'application/pdf') return 'Only PDF files can be added';
    if (value.size > MAX_UPLOAD_BYTES) return `The file must be smaller than ${MAX_UPLOAD_LABEL}`;
    return undefined;
  };

  const submit = async () => {
    const nextErrors = { title: validateTitle(title), file: validateFile(file) };
    setErrors(nextErrors);
    if (nextErrors.title || nextErrors.file || !file) return;

    setIsSaving(true);
    try {
      const uploaded = await uploadFile(file);
      const document = await createKnowledgeDocument({
        fileId: uploaded.id,
        title: title.trim(),
        audienceRoleCodes: audience,
      });
      onAdded(document);
    } catch (error) {
      showError(errorText(error, 'Could not add the document. Try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={isSaving ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>Add a document</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            The assistant answers from the text of this PDF. Scanned documents without selectable text are not supported.
          </Typography>
          <TextField
            variant="filled"
            label="Title *"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => setErrors((current) => ({ ...current, title: validateTitle(title) }))}
            error={Boolean(errors.title)}
            helperText={errors.title ?? 'Shown to users when the assistant cites this document'}
            inputProps={{ maxLength: 200 }}
          />
          <Stack spacing={0.5}>
            <Button component="label" variant="outlined" startIcon={<UploadFileOutlined />} sx={{ alignSelf: 'flex-start' }}>
              {file ? 'Change PDF' : 'Choose PDF *'}
              <input
                hidden
                type="file"
                accept="application/pdf"
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  setFile(selected);
                  setErrors((current) => ({ ...current, file: validateFile(selected) }));
                }}
              />
            </Button>
            <Typography variant="caption" color={errors.file ? 'error' : 'text.secondary'}>
              {errors.file ?? file?.name ?? `PDF, up to ${MAX_UPLOAD_LABEL}`}
            </Typography>
          </Stack>
          {roles.length > 0 ? (
            <TextField
              variant="filled"
              select
              label="Who can get answers from it"
              value={audience}
              onChange={(event) => {
                const value = event.target.value as unknown as string[] | string;
                setAudience(typeof value === 'string' ? value.split(',') : value);
              }}
              SelectProps={{
                multiple: true,
                renderValue: (selected) =>
                  (selected as string[]).length === 0
                    ? 'Everyone'
                    : roles
                        .filter((role) => (selected as string[]).includes(role.code))
                        .map((role) => role.name)
                        .join(', '),
                displayEmpty: true,
              }}
              InputLabelProps={{ shrink: true }}
              helperText="Leave empty for every role"
            >
              {roles.map((role) => (
                <MenuItem key={role.code} value={role.code}>
                  {role.name}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Every role that can use the assistant will be able to get answers from this document.
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSaving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void submit()} disabled={isSaving}>
          {isSaving ? 'Adding…' : 'Add document'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function AssistantKnowledgePage() {
  const canManage = useCan('assistant.knowledge.manage');
  const { showSuccess, showError } = useAppSnackbar();
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [roles, setRoles] = useState<OrganizationRole[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [isDisabled, setIsDisabled] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<KnowledgeDocument | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const response = await listKnowledgeDocuments();
      setDocuments(response.data);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 403) {
        if (error.code === 'FEATURE_DISABLED') setIsDisabled(true);
        else setIsForbidden(true);
      } else {
        setErrorMessage('Could not load documents. Try again.');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!canManage) return;
    // Role names for the audience picker; roles stay "everyone" if this role cannot list them.
    listOrganizationRoles()
      .then(setRoles)
      .catch(() => setRoles([]));
  }, [canManage]);

  const roleName = (code: string) => roles.find((role) => role.code === code)?.name ?? code.replace(/_/g, ' ').toLowerCase();

  const reindex = async (document: KnowledgeDocument) => {
    setBusyId(document.id);
    try {
      const updated = await reindexKnowledgeDocument(document.id);
      setDocuments((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      if (updated.status === 'INDEXED') showSuccess('Document re-indexed');
      else showError(updated.lastError ?? 'Indexing failed');
    } catch (error) {
      showError(errorText(error, 'Could not re-index the document. Try again.'));
    } finally {
      setBusyId(null);
    }
  };

  const archive = async () => {
    if (!archiveTarget) return;
    setBusyId(archiveTarget.id);
    try {
      await archiveKnowledgeDocument(archiveTarget.id);
      setDocuments((current) => current.filter((item) => item.id !== archiveTarget.id));
      showSuccess('Document removed from the assistant');
    } catch (error) {
      showError(errorText(error, 'Could not remove the document. Try again.'));
    } finally {
      setBusyId(null);
      setArchiveTarget(null);
    }
  };

  if (isForbidden) {
    return <ForbiddenState />;
  }

  const addButton = canManage ? (
    <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setDialogOpen(true)} disabled={isDisabled}>
      Add document
    </Button>
  ) : undefined;

  return (
    <ListPageShell
      title="Assistant knowledge"
      description="Policy and handbook PDFs the AI assistant answers from. Published notices are added automatically."
      icon={AutoAwesomeOutlined}
      actions={addButton}
    >
      {isDisabled ? <Alert severity="info">The AI assistant is not enabled for this deployment.</Alert> : null}
      {errorMessage ? (
        <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void load()}>Retry</Button>}>
          {errorMessage}
        </Alert>
      ) : null}
      {isLoading ? <LoadingState label="Loading documents" columnCount={5} /> : null}

      {!isLoading && !isDisabled && !errorMessage && documents.length === 0 ? (
        <EmptyState
          icon={AutoAwesomeOutlined}
          message={
            canManage
              ? 'No documents yet. Add a policy or handbook PDF so the assistant can answer questions about it.'
              : 'No documents have been added yet.'
          }
          action={addButton}
        />
      ) : null}

      {!isLoading && documents.length > 0 ? (
        <AppTable aria-label="Assistant knowledge documents">
          <TableHead>
            <TableRow>
              <TableCell>Title</TableCell>
              <TableCell>File</TableCell>
              <TableCell>Visible to</TableCell>
              <TableCell>Status</TableCell>
              {canManage ? <TableCell align="right">Actions</TableCell> : null}
            </TableRow>
          </TableHead>
          <TableBody>
            {documents.map((document) => (
              <TableRow key={document.id} hover>
                <TableCell>{document.title}</TableCell>
                <TableCell>{document.fileName}</TableCell>
                <TableCell>
                  {document.audienceRoleCodes.length === 0
                    ? 'Everyone'
                    : document.audienceRoleCodes.map(roleName).join(', ')}
                </TableCell>
                <TableCell>
                  <Stack spacing={0.5} alignItems="flex-start">
                    <StatusChip status={document.status} label={STATUS_LABELS[document.status]} />
                    {document.status === 'FAILED' && document.lastError ? (
                      <Typography variant="caption" color="error">
                        {document.lastError}
                      </Typography>
                    ) : null}
                  </Stack>
                </TableCell>
                {canManage ? (
                  <TableCell align="right">
                    <Tooltip title="Re-index">
                      <span>
                        <IconButton
                          aria-label={`Re-index ${document.title}`}
                          onClick={() => void reindex(document)}
                          disabled={busyId === document.id}
                          size="small"
                        >
                          <RefreshOutlined fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Remove from assistant">
                      <span>
                        <IconButton
                          aria-label={`Remove ${document.title}`}
                          onClick={() => setArchiveTarget(document)}
                          disabled={busyId === document.id}
                          size="small"
                        >
                          <ArchiveOutlined fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </AppTable>
      ) : null}

      <AddDocumentDialog
        open={dialogOpen}
        roles={roles}
        onClose={() => setDialogOpen(false)}
        onAdded={(document) => {
          setDialogOpen(false);
          setDocuments((current) => [document, ...current]);
          if (document.status === 'INDEXED') showSuccess('Document added to the assistant');
          else showError(document.lastError ?? 'The document was added but could not be indexed');
        }}
      />
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Remove this document?"
        description="The assistant will stop using it straight away. The uploaded file is kept."
        confirmLabel="Remove"
        confirmColor="error"
        isConfirming={Boolean(archiveTarget && busyId === archiveTarget.id)}
        onConfirm={() => void archive()}
        onCancel={() => setArchiveTarget(null)}
      />
    </ListPageShell>
  );
}
