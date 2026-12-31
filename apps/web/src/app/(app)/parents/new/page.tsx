'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import FamilyRestroomOutlined from '@mui/icons-material/FamilyRestroomOutlined';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { ForbiddenState } from '@/components/feedback/ForbiddenState';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { FormPageFooter, FormSection } from '@/components/ui/FormSection';
import { FormPageShell } from '@/components/ui/FormPageShell';
import { ApiError } from '@/lib/api/client';
import { validateEmail, validateEmployeeCode, validateOptionalIndianMobile, validateRequiredMaxLength } from '@/lib/forms/validators';
import { resetSubmitting } from '@/lib/forms/submit-state';
import { listOrganizationRoles } from '@/lib/rbac/roles-client';
import { createStaff, provisionStaffLogin, suggestNextEmployeeCode } from '@/lib/staff/staff-client';

function NewParentForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = searchParams.get('returnTo');
  const { showSuccess } = useAppSnackbar();
  const [parentCode, setParentCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [parentRoleId, setParentRoleId] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    void suggestNextEmployeeCode().then(setParentCode).catch(() => undefined);
    void listOrganizationRoles()
      .then((roles) => setParentRoleId(roles.find((role) => role.code === 'PARENT')?.id ?? ''))
      .catch(() => undefined);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    const problem =
      validateEmployeeCode(parentCode) ??
      validateRequiredMaxLength(firstName, 'First name', 80) ??
      validateRequiredMaxLength(lastName, 'Last name', 80) ??
      validateEmail(email) ??
      validateOptionalIndianMobile(mobile);
    if (problem) {
      setErrorMessage(problem);
      return;
    }
    if (!parentRoleId) {
      setErrorMessage('The Parent role is not available. Ask an administrator to check role setup.');
      return;
    }
    setIsSubmitting(true);
    try {
      const parent = await createStaff({
        employeeCode: parentCode,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        mobile: mobile.trim() || undefined,
        designation: 'Parent',
      });
      await provisionStaffLogin(parent.id, { email: email.trim(), roleId: parentRoleId });
      showSuccess('Parent account created and the sign-in invite was sent.');
      router.push(returnTo && returnTo.startsWith('/') ? returnTo : `/staff/${parent.id}`);
    } catch (error) {
      resetSubmitting(setIsSubmitting);
      if (error instanceof ApiError && error.statusCode === 403) {
        setIsForbidden(true);
      } else {
        setErrorMessage(error instanceof Error ? error.message : 'Failed to create the parent account');
      }
    }
  }

  if (isForbidden) {
    return <ForbiddenState />;
  }

  return (
    <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%' }}>
      <FormPageShell
        title="Invite a parent"
        description="Create a parent account and send the sign-in invite. Link the parent to their child afterwards."
        icon={FamilyRestroomOutlined}
        footer={
          <FormPageFooter
            cancelHref={returnTo && returnTo.startsWith('/') ? returnTo : '/students'}
            submitLabel="Create and invite"
            submittingLabel="Creating…"
            isSubmitting={isSubmitting}
          />
        }
      >
        <FormSection title="Parent details" maxWidth="100%">
          <TextField
            label="Parent code"
            value={parentCode}
            onChange={(event) => setParentCode(event.target.value)}
            required
            helperText="A unique code for this parent record. A suggestion is filled in and you can edit it."
            fullWidth
          />
          <TextField label="First name" value={firstName} onChange={(event) => setFirstName(event.target.value)} required fullWidth />
          <TextField label="Last name" value={lastName} onChange={(event) => setLastName(event.target.value)} required fullWidth />
          <TextField
            label="Email *"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            helperText="The sign-in invite is sent to this address. Use each email only once."
            fullWidth
          />
          <TextField
            label="Mobile"
            value={mobile}
            onChange={(event) => setMobile(event.target.value)}
            helperText="Optional. 10-digit Indian mobile, with or without +91."
            fullWidth
          />
        </FormSection>
        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      </FormPageShell>
    </Box>
  );
}

export default function NewParentPage() {
  return (
    <Suspense fallback={null}>
      <NewParentForm />
    </Suspense>
  );
}
