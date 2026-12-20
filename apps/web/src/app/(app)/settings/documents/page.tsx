'use client';

import BadgeOutlined from '@mui/icons-material/BadgeOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { FormEvent, useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { FormPageFooter, FormSection } from '@/components/ui/FormSection';
import { FormPageShell } from '@/components/ui/FormPageShell';
import { ApiError, apiClient } from '@/lib/api/client';
import { getApiV1BaseUrl } from '@/lib/api/config';
import { getAccessToken } from '@/lib/auth/session';
import { uploadFile } from '@/lib/files/files-client';
import { useTerminology } from '@/lib/terminology/use-terminology';

interface DocumentSettings {
  showPhoto: boolean;
  showCode: boolean;
  footerLine: string;
  accentColor: string;
  signatoryName: string;
  signatoryDesignation: string;
  affiliationNumber: string;
  referencePrefix: string;
  receiptTerms: string;
  sealFileId: string | null;
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const PREFIX = /^[A-Za-z0-9]{2,12}$/;

export default function DocumentSettingsPage() {
  const { showSuccess } = useAppSnackbar();
  const terminology = useTerminology();
  const [settings, setSettings] = useState<DocumentSettings | null>(null);
  const [sealPreview, setSealPreview] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ accentColor?: string; referencePrefix?: string }>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingSeal, setIsUploadingSeal] = useState(false);

  useEffect(() => {
    void apiClient
      .get<{ data: DocumentSettings }>('/organizations/current/document-settings', { auth: true })
      .then((response) => setSettings(response.data))
      .catch((error) => {
        if (error instanceof ApiError && error.statusCode === 403) setIsForbidden(true);
        else setErrorMessage(error instanceof Error ? error.message : 'Could not load document settings');
      });
  }, []);

  useEffect(() => {
    let objectUrl: string | null = null;
    if (!settings?.sealFileId) {
      setSealPreview(null);
      return undefined;
    }
    const token = getAccessToken();
    void fetch(`${getApiV1BaseUrl()}/files/${settings.sealFileId}`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).then(async (response) => {
      if (!response.ok) return;
      objectUrl = URL.createObjectURL(await response.blob());
      setSealPreview(objectUrl);
    });
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [settings?.sealFileId]);

  function validate(next: DocumentSettings): boolean {
    const errors: { accentColor?: string; referencePrefix?: string } = {};
    if (next.accentColor && !HEX_COLOR.test(next.accentColor)) {
      errors.accentColor = 'Enter a hex colour such as #0f2044.';
    }
    if (next.referencePrefix && !PREFIX.test(next.referencePrefix)) {
      errors.referencePrefix = 'Use 2 to 12 letters or digits.';
    }
    if (next.footerLine.length > 80) {
      setErrorMessage('Footer must be 80 characters or fewer.');
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0 && next.footerLine.length <= 80;
  }

  async function handleSealChange(file: File | undefined): Promise<void> {
    if (!file || !settings) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('The seal must be a PNG or JPEG image.');
      return;
    }
    setIsUploadingSeal(true);
    setErrorMessage(null);
    try {
      const uploaded = await uploadFile(file);
      setSettings({ ...settings, sealFileId: uploaded.id });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not upload the seal');
    } finally {
      setIsUploadingSeal(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!settings || !validate(settings)) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const response = await apiClient.patch<{ data: DocumentSettings }>(
        '/organizations/current/document-settings',
        settings,
        { auth: true },
      );
      setSettings(response.data);
      showSuccess('Document settings saved. New documents will use them.');
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'Could not save document settings');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isForbidden) return <ForbiddenState />;

  const accent = settings?.accentColor && HEX_COLOR.test(settings.accentColor) ? settings.accentColor : '#0f2044';

  return (
    <form onSubmit={handleSubmit} noValidate>
      <FormPageShell
        title="Document settings"
        description="Letterhead, signatory, seal and ID card options used on the next certificate, receipt and card. Documents already issued stay as they were."
        icon={BadgeOutlined}
        footer={
          <FormPageFooter
            cancelHref="/documents"
            submitLabel="Save settings"
            submittingLabel="Saving…"
            isSubmitting={isSubmitting}
            submitDisabled={!settings}
          />
        }
      >
        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
        {!settings ? (
          <Skeleton variant="rounded" height={320} />
        ) : (
          <>
            <FormSection
              title="Letterhead and signatory"
              description="Shown on certificates, letters and fee receipts."
              maxWidth="100%"
            >
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
                <TextField
                  label="Accent colour"
                  value={settings.accentColor}
                  onChange={(event) => setSettings({ ...settings, accentColor: event.target.value })}
                  onBlur={() => validate(settings)}
                  error={Boolean(fieldErrors.accentColor)}
                  helperText={fieldErrors.accentColor ?? 'Hex colour for rules, titles and card bands. Leave blank for navy.'}
                  placeholder="#0f2044"
                  inputProps={{ maxLength: 7 }}
                  sx={{ flex: 1 }}
                />
                <Box
                  aria-label="Accent colour preview"
                  sx={{ width: 48, height: 48, borderRadius: '8px', bgcolor: accent, border: '1px solid', borderColor: 'divider' }}
                />
              </Stack>
              <TextField
                label="Signatory name"
                value={settings.signatoryName}
                onChange={(event) => setSettings({ ...settings, signatoryName: event.target.value })}
                helperText="Printed above the designation, for example the name of the head of the institution."
                inputProps={{ maxLength: 80 }}
                fullWidth
              />
              <TextField
                label="Signatory designation"
                value={settings.signatoryDesignation}
                onChange={(event) => setSettings({ ...settings, signatoryDesignation: event.target.value })}
                helperText={`Leave blank to print "${terminology.head}".`}
                inputProps={{ maxLength: 60 }}
                fullWidth
              />
              <TextField
                label="Affiliation or registration number"
                value={settings.affiliationNumber}
                onChange={(event) => setSettings({ ...settings, affiliationNumber: event.target.value })}
                helperText="Optional. Printed under the address on the letterhead."
                inputProps={{ maxLength: 60 }}
                fullWidth
              />
              <TextField
                label="Reference number prefix"
                value={settings.referencePrefix}
                onChange={(event) => setSettings({ ...settings, referencePrefix: event.target.value.toUpperCase() })}
                onBlur={() => validate(settings)}
                error={Boolean(fieldErrors.referencePrefix)}
                helperText={fieldErrors.referencePrefix ?? 'Starts every reference, for example HPS/BON/2026/0001. Leave blank to use the organization code.'}
                inputProps={{ maxLength: 12 }}
                fullWidth
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
                <Button variant="outlined" component="label" disabled={isUploadingSeal}>
                  {isUploadingSeal ? 'Uploading…' : settings.sealFileId ? 'Replace seal image' : 'Upload seal image'}
                  <input
                    hidden
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={(event) => void handleSealChange(event.target.files?.[0])}
                  />
                </Button>
                {settings.sealFileId ? (
                  <Button color="inherit" onClick={() => setSettings({ ...settings, sealFileId: null })}>
                    Remove seal
                  </Button>
                ) : null}
                {sealPreview ? (
                  <Box component="img" src={sealPreview} alt="Institution seal" sx={{ width: 64, height: 64, objectFit: 'contain' }} />
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    Without a seal, documents print an empty seal circle for a rubber stamp.
                  </Typography>
                )}
              </Stack>
              <TextField
                label="Fee receipt terms"
                value={settings.receiptTerms}
                onChange={(event) => setSettings({ ...settings, receiptTerms: event.target.value })}
                helperText='Printed at the bottom of fee receipts. Leave blank for "Fees once paid are not refundable."'
                inputProps={{ maxLength: 300 }}
                multiline
                minRows={2}
                fullWidth
              />
            </FormSection>

            <FormSection title="ID card" description="Photo appears when the person already has a portrait on file." maxWidth="100%">
              <FormControlLabel
                control={
                  <Switch
                    checked={settings.showPhoto}
                    onChange={(event) => setSettings({ ...settings, showPhoto: event.target.checked })}
                  />
                }
                label="Show photo"
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={settings.showCode}
                    onChange={(event) => setSettings({ ...settings, showCode: event.target.checked })}
                  />
                }
                label="Show admission or employee code"
              />
              <TextField
                label="Footer line"
                value={settings.footerLine}
                onChange={(event) => setSettings({ ...settings, footerLine: event.target.value })}
                helperText="Optional. Leave blank to print validity and contact details. 80 characters maximum."
                fullWidth
                inputProps={{ maxLength: 80 }}
              />
            </FormSection>
          </>
        )}
      </FormPageShell>
    </form>
  );
}
