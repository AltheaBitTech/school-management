import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AssistantLauncher } from './AssistantLauncher';

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock('@/components/providers/AppSnackbarProvider', () => ({
  useAppSnackbar: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));

const session = vi.hoisted(() => ({
  permissions: ['assistant.use', 'staff.self.leave.view'] as string[],
  assistantEnabled: true,
}));

vi.mock('@/components/providers/AuthSessionProvider', () => ({
  useAuthSession: () => ({
    isReady: true,
    isAuthenticated: true,
    user: {
      id: 'user-1',
      email: 'teacher@school.edu',
      organizationId: 'org-1',
      permissions: session.permissions,
      role: { name: 'Teacher', code: 'TEACHER' },
      features: { attendanceEnabled: true, assistantEnabled: session.assistantEnabled },
    },
  }),
}));

const client = vi.hoisted(() => ({
  listAssistantConversations: vi.fn(),
  createAssistantConversation: vi.fn(),
  getAssistantMessages: vi.fn(),
  archiveAssistantConversation: vi.fn(),
  sendAssistantMessage: vi.fn(),
}));

vi.mock('@/lib/assistant/assistant-client', () => client);

describe('AssistantLauncher', () => {
  beforeEach(() => {
    session.permissions = ['assistant.use', 'staff.self.leave.view'];
    session.assistantEnabled = true;
    client.listAssistantConversations.mockResolvedValue({ data: [], meta: {} });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('is hidden when the active role lacks assistant.use', () => {
    session.permissions = ['staff.self.leave.view'];
    render(<AssistantLauncher />);
    expect(screen.queryByRole('button', { name: 'Open AI assistant' })).toBeNull();
  });

  it('is hidden when the deployment has the assistant switched off', () => {
    session.assistantEnabled = false;
    render(<AssistantLauncher />);
    expect(screen.queryByRole('button', { name: 'Open AI assistant' })).toBeNull();
  });

  it('opens with starter prompts matching the role', async () => {
    render(<AssistantLauncher />);
    fireEvent.click(screen.getByRole('button', { name: 'Open AI assistant' }));

    expect(await screen.findByText('How can I help?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'How much leave do I have left?' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Which leave requests are waiting for a decision?' })).toBeNull();
  });

  it('streams a reply with tool status and sources, then shows the final message', async () => {
    client.createAssistantConversation.mockResolvedValue({
      id: 'c1',
      title: 'New conversation',
      isCurrentRole: true,
      createdAt: '',
      updatedAt: '',
    });
    client.sendAssistantMessage.mockImplementation(async (_id, _text, onEvent) => {
      onEvent({ type: 'tool_status', label: 'Checking your leave balances' });
      onEvent({ type: 'text_delta', text: 'You have 4 days.' });
      onEvent({ type: 'sources', sources: [{ type: 'notice', title: 'Leave policy', href: '/notices/n1' }] });
      onEvent({ type: 'done', messageId: 'm1', text: 'You have 4 days of casual leave.', conversationTitle: 'Leave' });
    });

    render(<AssistantLauncher />);
    fireEvent.click(screen.getByRole('button', { name: 'Open AI assistant' }));
    fireEvent.click(await screen.findByRole('button', { name: 'How much leave do I have left?' }));

    expect(await screen.findByText('You have 4 days of casual leave.')).toBeTruthy();
    expect(screen.getByText('Leave policy').closest('a')?.getAttribute('href')).toBe('/notices/n1');
    expect(client.sendAssistantMessage).toHaveBeenCalledWith('c1', 'How much leave do I have left?', expect.any(Function), expect.any(AbortSignal));
  });

  it('shows the error, removes the unsent message and restores the draft when the stream fails', async () => {
    client.createAssistantConversation.mockResolvedValue({ id: 'c1', title: 'New conversation', isCurrentRole: true, createdAt: '', updatedAt: '' });
    client.sendAssistantMessage.mockImplementation(async (_id, _text, onEvent) => {
      onEvent({ type: 'error', code: 'ASSISTANT_UPSTREAM_ERROR', message: 'The assistant could not answer right now. Please try again.' });
    });

    render(<AssistantLauncher />);
    fireEvent.click(screen.getByRole('button', { name: 'Open AI assistant' }));
    const input = await screen.findByLabelText('Message the assistant');
    fireEvent.change(input, { target: { value: 'Where is the policy?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText('The assistant could not answer right now. Please try again.')).toBeTruthy();
    await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe('Where is the policy?'));
    expect(screen.queryAllByText('Where is the policy?').filter((node) => node.tagName !== 'TEXTAREA')).toHaveLength(0);
  });

  it('validates an empty message on submit', async () => {
    render(<AssistantLauncher />);
    fireEvent.click(screen.getByRole('button', { name: 'Open AI assistant' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Type a message')).toBeTruthy();
    expect(client.sendAssistantMessage).not.toHaveBeenCalled();
  });
});
