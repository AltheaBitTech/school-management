'use client';

import TextField, { type TextFieldProps } from '@mui/material/TextField';
import { useState } from 'react';
import { MAX_SUPPORTED_YEAR, MIN_SUPPORTED_YEAR, validateOptionalDate } from '@/lib/forms/validators';

const BOUNDS = {
  date: { min: `${MIN_SUPPORTED_YEAR}-01-01`, max: `${MAX_SUPPORTED_YEAR}-12-31` },
  'datetime-local': { min: `${MIN_SUPPORTED_YEAR}-01-01T00:00`, max: `${MAX_SUPPORTED_YEAR}-12-31T23:59` },
  month: { min: `${MIN_SUPPORTED_YEAR}-01`, max: `${MAX_SUPPORTED_YEAR}-12` },
};

type DateFieldProps = TextFieldProps & { type?: keyof typeof BOUNDS };

const asObject = (value: unknown): object => (value && typeof value === 'object' ? value : {});

/**
 * Native date input with a four-digit year. Browsers accept up to six year digits
 * unless `max` is set, so every date input in the app goes through this field.
 */
export function DateField({
  type = 'date',
  inputProps,
  InputLabelProps,
  slotProps,
  error,
  helperText,
  onBlur,
  onFocus,
  ...props
}: DateFieldProps) {
  const [focused, setFocused] = useState(false);
  const value = typeof props.value === 'string' ? props.value : '';
  const problem = validateOptionalDate(value);
  // Typing a year passes through 0002, 0020, 0202, so early years wait for blur.
  const stillTyping = focused && /^\d{4}-/.test(value) && Number(value.slice(0, 4)) < MIN_SUPPORTED_YEAR;
  const showProblem = Boolean(problem) && !stillTyping;

  return (
    <TextField
      {...props}
      type={type}
      error={showProblem || error}
      helperText={showProblem ? problem : helperText}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      slotProps={{
        ...slotProps,
        inputLabel: { shrink: true, ...InputLabelProps, ...asObject(slotProps?.inputLabel) },
        htmlInput: { ...BOUNDS[type], ...inputProps, ...asObject(slotProps?.htmlInput) },
      }}
    />
  );
}
