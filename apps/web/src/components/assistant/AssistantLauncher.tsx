'use client';

import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import Fab from '@mui/material/Fab';
import Tooltip from '@mui/material/Tooltip';
import { useState } from 'react';
import { useAuthSession } from '@/components/providers/AuthSessionProvider';
import { hasPermission } from '@/lib/auth/routing';
import { AssistantDrawer } from './AssistantDrawer';

/**
 * Floating entry point for the assistant. Hidden unless the deployment enables the
 * assistant and the active role holds assistant.use (the API enforces both again).
 */
export function AssistantLauncher() {
  const { isReady, user } = useAuthSession();
  const [open, setOpen] = useState(false);

  const enabled =
    isReady &&
    user?.features?.assistantEnabled === true &&
    hasPermission(user.permissions, 'assistant.use');

  if (!enabled || !user) {
    return null;
  }

  // Role switches change the permission set; the drawer resets its state on this key.
  const roleKey = `${user.id}:${user.role?.code ?? ''}:${(user.permissions ?? []).join(',')}`;

  return (
    <>
      <Tooltip title="Ask the assistant" placement="left">
        <Fab
          color="primary"
          aria-label="Open AI assistant"
          onClick={() => setOpen(true)}
          sx={{ position: 'fixed', right: { xs: 16, sm: 24 }, bottom: { xs: 16, sm: 24 }, zIndex: 'speedDial' }}
        >
          <AutoAwesomeOutlined />
        </Fab>
      </Tooltip>
      <AssistantDrawer open={open} onClose={() => setOpen(false)} permissions={user.permissions} roleKey={roleKey} />
    </>
  );
}
