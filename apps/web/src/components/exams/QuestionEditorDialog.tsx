'use client';

import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { useEffect, useState } from 'react';
import {
  EXAM_QUESTION_TYPES,
  formatQuestionType,
  type ExamQuestion,
  type ExamQuestionInput,
  type ExamQuestionType,
} from '@/lib/exams/exams-client';

interface QuestionEditorDialogProps {
  open: boolean;
  question: ExamQuestion | null;
  isSaving: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSave: (input: ExamQuestionInput) => void;
}

interface DraftOption {
  text: string;
  isCorrect: boolean;
}

const TRUE_FALSE: DraftOption[] = [
  { text: 'True', isCorrect: true },
  { text: 'False', isCorrect: false },
];
const BLANK: DraftOption[] = [
  { text: '', isCorrect: true },
  { text: '', isCorrect: false },
  { text: '', isCorrect: false },
  { text: '', isCorrect: false },
];
const MAX_OPTIONS = 8;

/** Returns a message for the first problem in a question draft, or null when it can be saved. */
export function validateQuestionDraft(input: ExamQuestionInput): string | null {
  if (!input.text.trim()) return 'Enter the question text';
  if (!Number.isFinite(input.marks) || input.marks < 0.25) return 'Marks must be at least 0.25';
  const negative = input.negativeMarks ?? 0;
  if (!Number.isFinite(negative) || negative < 0) return 'Negative marks must be zero or more';
  if (negative > input.marks) return 'Negative marks cannot be more than the marks for the question';
  const texts = input.options.map((option) => option.text.trim());
  if (input.options.length < 2) return 'Add at least two options';
  if (texts.some((text) => !text)) return 'Fill in every option or remove the empty ones';
  if (new Set(texts.map((text) => text.toLowerCase())).size !== texts.length) return 'Options must be different from each other';
  const correct = input.options.filter((option) => option.isCorrect).length;
  if (input.type === 'MULTIPLE_CHOICE' ? correct < 1 : correct !== 1) {
    return input.type === 'MULTIPLE_CHOICE' ? 'Mark at least one correct option' : 'Mark exactly one correct option';
  }
  return null;
}

export function QuestionEditorDialog({ open, question, isSaving, errorMessage, onClose, onSave }: QuestionEditorDialogProps) {
  const fullScreen = useMediaQuery(useTheme().breakpoints.down('sm'));
  const [type, setType] = useState<ExamQuestionType>('SINGLE_CHOICE');
  const [text, setText] = useState('');
  const [marks, setMarks] = useState('1');
  const [negativeMarks, setNegativeMarks] = useState('0');
  const [explanation, setExplanation] = useState('');
  const [options, setOptions] = useState<DraftOption[]>(BLANK);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType(question?.type ?? 'SINGLE_CHOICE');
    setText(question?.text ?? '');
    setMarks(String(question?.marks ?? 1));
    setNegativeMarks(String(question?.negativeMarks ?? 0));
    setExplanation(question?.explanation ?? '');
    setOptions(question ? question.options.map(({ text: optionText, isCorrect }) => ({ text: optionText, isCorrect })) : BLANK);
    setLocalError(null);
  }, [open, question]);

  function changeType(next: ExamQuestionType): void {
    setType(next);
    if (next === 'TRUE_FALSE') setOptions(TRUE_FALSE);
    else if (type === 'TRUE_FALSE') setOptions(BLANK);
    else if (next === 'SINGLE_CHOICE') {
      // Keep only the first correct mark when narrowing from multiple to single choice.
      const first = options.findIndex((option) => option.isCorrect);
      setOptions(options.map((option, index) => ({ ...option, isCorrect: index === Math.max(first, 0) })));
    }
  }

  function markCorrect(index: number, checked: boolean): void {
    setOptions((current) =>
      current.map((option, position) =>
        type === 'MULTIPLE_CHOICE'
          ? position === index
            ? { ...option, isCorrect: checked }
            : option
          : { ...option, isCorrect: position === index },
      ),
    );
  }

  function buildInput(): ExamQuestionInput {
    return {
      type,
      text: text.trim(),
      marks: Number(marks),
      negativeMarks: negativeMarks.trim() ? Number(negativeMarks) : 0,
      explanation: explanation.trim() || null,
      options: options.map((option) => ({ text: option.text.trim(), isCorrect: option.isCorrect })),
    };
  }

  function handleSave(): void {
    const input = buildInput();
    const problem = validateQuestionDraft(input);
    setLocalError(problem);
    if (!problem) onSave(input);
  }

  const isTrueFalse = type === 'TRUE_FALSE';
  const shownError = localError ?? errorMessage;

  return (
    <Dialog open={open} onClose={isSaving ? undefined : onClose} fullWidth maxWidth="md" fullScreen={fullScreen}>
      <DialogTitle>{question ? `Edit question ${question.position}` : 'Add question'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {shownError ? <Alert severity="error">{shownError}</Alert> : null}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField select label="Question type *" value={type} onChange={(event) => changeType(event.target.value as ExamQuestionType)} fullWidth>
              {EXAM_QUESTION_TYPES.map((item) => (
                <MenuItem key={item} value={item}>
                  {formatQuestionType(item)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Marks *"
              type="number"
              value={marks}
              onChange={(event) => setMarks(event.target.value)}
              inputProps={{ min: 0.25, step: 0.25 }}
              fullWidth
            />
            <TextField
              label="Negative marks"
              type="number"
              value={negativeMarks}
              onChange={(event) => setNegativeMarks(event.target.value)}
              helperText="Deducted for a wrong answer"
              inputProps={{ min: 0, step: 0.25 }}
              fullWidth
            />
          </Stack>
          <TextField
            label="Question *"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onBlur={() => setLocalError(text.trim() ? null : 'Enter the question text')}
            multiline
            minRows={2}
            fullWidth
            autoFocus={!question}
          />

          <Typography variant="subtitle2">
            Options — {type === 'MULTIPLE_CHOICE' ? 'tick every correct answer' : 'select the correct answer'}
          </Typography>
          {type === 'MULTIPLE_CHOICE' ? (
            <Typography variant="body2" color="text.secondary" sx={{ mt: -1 }}>
              Students must pick exactly the correct set to earn marks.
            </Typography>
          ) : null}
          {options.map((option, index) => (
            <Stack key={index} direction="row" spacing={1} alignItems="center">
              {type === 'MULTIPLE_CHOICE' ? (
                <Checkbox
                  checked={option.isCorrect}
                  onChange={(event) => markCorrect(index, event.target.checked)}
                  inputProps={{ 'aria-label': `Option ${index + 1} is correct` }}
                />
              ) : (
                <Radio
                  checked={option.isCorrect}
                  onChange={() => markCorrect(index, true)}
                  inputProps={{ 'aria-label': `Option ${index + 1} is correct` }}
                />
              )}
              <TextField
                label={`Option ${index + 1} *`}
                value={option.text}
                onChange={(event) =>
                  setOptions((current) => current.map((item, position) => (position === index ? { ...item, text: event.target.value } : item)))
                }
                disabled={isTrueFalse}
                fullWidth
              />
              {!isTrueFalse ? (
                <Tooltip title="Remove option">
                  <span>
                    <IconButton
                      aria-label={`Remove option ${index + 1}`}
                      onClick={() => setOptions((current) => current.filter((_, position) => position !== index))}
                      disabled={options.length <= 2}
                    >
                      <DeleteOutlined fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              ) : null}
            </Stack>
          ))}
          {!isTrueFalse && options.length < MAX_OPTIONS ? (
            <Button
              startIcon={<AddOutlined />}
              onClick={() => setOptions((current) => [...current, { text: '', isCorrect: false }])}
              sx={{ alignSelf: 'flex-start' }}
            >
              Add option
            </Button>
          ) : null}
          <TextField
            label="Explanation"
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            helperText="Optional. Students see it with their results."
            multiline
            minRows={2}
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSaving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Saving…' : question ? 'Save question' : 'Add question'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
