'use client';

import AddCommentOutlined from '@mui/icons-material/AddCommentOutlined';
import ArrowBackOutlined from '@mui/icons-material/ArrowBackOutlined';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import CloseOutlined from '@mui/icons-material/CloseOutlined';
import DeleteOutlineOutlined from '@mui/icons-material/DeleteOutlineOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import ForumOutlined from '@mui/icons-material/ForumOutlined';
import HelpOutlineOutlined from '@mui/icons-material/HelpOutlineOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import AnnouncementOutlined from '@mui/icons-material/AnnouncementOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import StopCircleOutlined from '@mui/icons-material/StopCircleOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAppSnackbar } from '@/components/providers/AppSnackbarProvider';
import { hasPermission } from '@/lib/auth/routing';
import type { AssistantSource } from '@/lib/assistant/assistant-client';
import { brandVars } from '@/theme/theme';
import { useAssistantChat } from './use-assistant-chat';

const MAX_MESSAGE_LENGTH = 4000;

interface StarterPrompt {
  label: string;
  permission: string;
}

const STARTER_PROMPTS: StarterPrompt[] = [
  { label: 'How much leave do I have left?', permission: 'staff.self.leave.view' },
  { label: 'What is the status of my leave requests?', permission: 'staff.self.leave.view' },
  { label: 'Which leave requests are waiting for a decision?', permission: 'leave.view' },
  { label: 'Show my open complaints', permission: 'complaint.view' },
  { label: 'What are the latest notices?', permission: 'notice.view' },
  { label: 'Do I have any fees due?', permission: 'student.self.fee.view' },
  { label: 'Which visitors are still checked in today?', permission: 'visitor.view' },
  { label: 'How do I use this assistant?', permission: 'assistant.use' },
];

const SOURCE_ICONS: Record<AssistantSource['type'], React.ElementType> = {
  notice: AnnouncementOutlined,
  document: DescriptionOutlined,
  help: HelpOutlineOutlined,
};

export interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  permissions: string[] | undefined;
  /** Changes when the user switches role; the drawer then starts fresh. */
  roleKey: string;
}

function SourceChips({ sources }: { sources: AssistantSource[] }) {
  if (sources.length === 0) return null;
  return (
    <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" sx={{ mt: 1 }} aria-label="Sources">
      {sources.map((source) => {
        const Icon = SOURCE_ICONS[source.type];
        return source.href ? (
          <Chip
            key={`${source.type}-${source.title}-${source.href}`}
            icon={<Icon fontSize="small" />}
            label={source.title}
            size="small"
            variant="outlined"
            clickable
            component={Link}
            href={source.href}
          />
        ) : (
          <Chip
            key={`${source.type}-${source.title}`}
            icon={<Icon fontSize="small" />}
            label={source.title}
            size="small"
            variant="outlined"
          />
        );
      })}
    </Stack>
  );
}

function MessageBubble({ role, text, children }: { role: 'user' | 'assistant'; text: string; children?: React.ReactNode }) {
  const isUser = role === 'user';
  return (
    <Box sx={{ display: 'flex', justifyContent: isUser ? 'flex-end' : 'flex-start' }}>
      <Box
        sx={{
          maxWidth: '88%',
          px: 1.75,
          py: 1.25,
          borderRadius: '12px',
          bgcolor: isUser ? 'primary.main' : 'action.hover',
          color: isUser ? 'primary.contrastText' : 'text.primary',
        }}
      >
        <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {text}
        </Typography>
        {children}
      </Box>
    </Box>
  );
}

export function AssistantDrawer({ open, onClose, permissions, roleKey }: AssistantDrawerProps) {
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
  const { showSuccess, showError } = useAppSnackbar();
  const chat = useAssistantChat(roleKey);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [archiveTarget, setArchiveTarget] = useState<string | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { loadConversations } = chat;

  useEffect(() => {
    if (open) void loadConversations();
  }, [open, loadConversations, roleKey]);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [chat.messages, chat.streaming?.text, chat.streaming?.toolStatus]);

  const isReadOnly = chat.active ? !chat.active.isCurrentRole : false;
  const isBusy = Boolean(chat.streaming);
  const starters = STARTER_PROMPTS.filter((prompt) => hasPermission(permissions, prompt.permission)).slice(0, 4);

  const submit = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setDraftError('Type a message');
      return;
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setDraftError(`Messages can be at most ${MAX_MESSAGE_LENGTH} characters`);
      return;
    }
    setDraftError(null);
    setDraft('');
    const ok = await chat.send(trimmed);
    if (!ok) setDraft(trimmed);
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setIsArchiving(true);
    try {
      await chat.archiveConversation(archiveTarget);
      showSuccess('Conversation deleted');
    } catch {
      showError('Could not delete the conversation. Try again.');
    } finally {
      setIsArchiving(false);
      setArchiveTarget(null);
    }
  };

  const header = (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1}
      sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider', backgroundImage: brandVars.gradientSoft }}
    >
      {view === 'history' ? (
        <IconButton aria-label="Back to chat" onClick={() => setView('chat')} size="small">
          <ArrowBackOutlined fontSize="small" />
        </IconButton>
      ) : (
        <AutoAwesomeOutlined color="primary" />
      )}
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant="subtitle1" fontWeight={700} noWrap>
          {view === 'history' ? 'Conversations' : chat.active?.title ?? 'Assistant'}
        </Typography>
        {view === 'chat' ? (
          <Typography variant="caption" color="text.secondary" noWrap component="p">
            Answers use only what your current role can see.
          </Typography>
        ) : null}
      </Box>
      {view === 'chat' ? (
        <>
          <Tooltip title="Conversations">
            <IconButton aria-label="Show conversations" onClick={() => setView('history')} size="small">
              <HistoryOutlined fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="New conversation">
            <span>
              <IconButton
                aria-label="New conversation"
                onClick={chat.startNewConversation}
                size="small"
                disabled={isBusy}
              >
                <AddCommentOutlined fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </>
      ) : null}
      <IconButton aria-label="Close assistant" onClick={onClose} size="small">
        <CloseOutlined fontSize="small" />
      </IconButton>
    </Stack>
  );

  const historyView = (
    <Box sx={{ flexGrow: 1, overflowY: 'auto' }}>
      {chat.isLoadingConversations ? (
        <Stack spacing={1} sx={{ p: 2 }} aria-label="Loading conversations">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} variant="rounded" height={48} />
          ))}
        </Stack>
      ) : chat.conversations.length === 0 ? (
        <Stack alignItems="center" spacing={1} sx={{ p: 4, textAlign: 'center' }}>
          <ForumOutlined color="disabled" />
          <Typography variant="body2" color="text.secondary">
            No conversations yet.
          </Typography>
        </Stack>
      ) : (
        <List dense>
          {chat.conversations.map((conversation) => (
            <ListItemButton
              key={conversation.id}
              selected={conversation.id === chat.active?.id}
              onClick={() => {
                void chat.openConversation(conversation.id);
                setView('chat');
              }}
            >
              <ListItemText
                primary={conversation.title}
                secondary={
                  conversation.isCurrentRole
                    ? new Date(conversation.updatedAt).toLocaleString()
                    : 'Started under another role (read-only)'
                }
                primaryTypographyProps={{ noWrap: true }}
              />
              <IconButton
                edge="end"
                aria-label={`Delete conversation ${conversation.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setArchiveTarget(conversation.id);
                }}
                size="small"
              >
                <DeleteOutlineOutlined fontSize="small" />
              </IconButton>
            </ListItemButton>
          ))}
        </List>
      )}
    </Box>
  );

  const chatView = (
    <>
      <Box ref={scrollRef} sx={{ flexGrow: 1, overflowY: 'auto', px: 2, py: 2 }}>
        {chat.isLoadingMessages ? (
          <Stack spacing={1.5} aria-label="Loading messages">
            <Skeleton variant="rounded" height={40} sx={{ ml: 'auto', width: '60%' }} />
            <Skeleton variant="rounded" height={72} sx={{ width: '80%' }} />
          </Stack>
        ) : chat.messages.length === 0 && !chat.streaming ? (
          <Stack spacing={2} alignItems="center" sx={{ textAlign: 'center', pt: 4 }}>
            <AutoAwesomeOutlined color="primary" sx={{ fontSize: 40 }} />
            <Typography variant="subtitle1" fontWeight={700}>
              How can I help?
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Ask about notices, policies, how to use the app, or your own records. I can&apos;t change anything for you.
            </Typography>
            <Stack spacing={1} sx={{ width: '100%' }}>
              {starters.map((prompt) => (
                <Button
                  key={prompt.label}
                  variant="outlined"
                  size="small"
                  onClick={() => void submit(prompt.label)}
                  sx={{ justifyContent: 'flex-start', textAlign: 'left' }}
                >
                  {prompt.label}
                </Button>
              ))}
            </Stack>
          </Stack>
        ) : (
          <Stack spacing={1.5} aria-live="polite">
            {chat.messages.map((message) => (
              <MessageBubble key={message.id} role={message.role} text={message.text}>
                {message.role === 'assistant' ? <SourceChips sources={message.sources} /> : null}
              </MessageBubble>
            ))}
            {chat.streaming ? (
              <MessageBubble role="assistant" text={chat.streaming.text}>
                {chat.streaming.toolStatus || !chat.streaming.text ? (
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: chat.streaming.text ? 1 : 0 }}>
                    <CircularProgress size={14} />
                    <Typography variant="caption" color="text.secondary">
                      {chat.streaming.toolStatus ?? 'Thinking…'}
                    </Typography>
                  </Stack>
                ) : null}
                <SourceChips sources={chat.streaming.sources} />
              </MessageBubble>
            ) : null}
          </Stack>
        )}
      </Box>

      {chat.error ? (
        <Alert
          severity="error"
          onClose={chat.clearError}
          sx={{ mx: 2, mb: 1 }}
          action={
            isReadOnly || /new conversation/i.test(chat.error) ? (
              <Button color="inherit" size="small" onClick={chat.startNewConversation}>
                New chat
              </Button>
            ) : undefined
          }
        >
          {chat.error}
        </Alert>
      ) : null}

      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(draft);
        }}
        sx={{ p: 2, pt: 1, borderTop: 1, borderColor: 'divider' }}
      >
        {isReadOnly ? (
          <Alert
            severity="info"
            action={
              <Button color="inherit" size="small" onClick={chat.startNewConversation}>
                New chat
              </Button>
            }
          >
            This conversation was started under another role.
          </Alert>
        ) : (
          <Stack direction="row" spacing={1} alignItems="flex-start">
            <TextField
              variant="filled"
              label="Message"
              fullWidth
              multiline
              maxRows={5}
              size="small"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => {
                if (draft.length > MAX_MESSAGE_LENGTH) setDraftError(`Messages can be at most ${MAX_MESSAGE_LENGTH} characters`);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void submit(draft);
                }
              }}
              error={Boolean(draftError)}
              helperText={draftError ?? ' '}
              disabled={isBusy}
              inputProps={{ 'aria-label': 'Message the assistant' }}
            />
            {isBusy ? (
              <Tooltip title="Stop">
                <IconButton aria-label="Stop answering" onClick={chat.stop} color="primary" sx={{ mt: 0.5 }}>
                  <StopCircleOutlined />
                </IconButton>
              </Tooltip>
            ) : (
              <Tooltip title="Send">
                <IconButton type="submit" aria-label="Send message" color="primary" sx={{ mt: 0.5 }}>
                  <SendOutlined />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        )}
      </Box>
    </>
  );

  return (
    <>
      <Drawer
        anchor="right"
        open={open}
        onClose={onClose}
        PaperProps={{
          sx: { width: isPhone ? '100%' : 420, display: 'flex', flexDirection: 'column' },
          'aria-label': 'AI assistant',
        } as object}
      >
        {header}
        {view === 'history' ? historyView : chatView}
      </Drawer>
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Delete conversation?"
        description="The conversation will be removed from your list."
        confirmLabel="Delete"
        confirmColor="error"
        isConfirming={isArchiving}
        onConfirm={() => void confirmArchive()}
        onCancel={() => setArchiveTarget(null)}
      />
    </>
  );
}
