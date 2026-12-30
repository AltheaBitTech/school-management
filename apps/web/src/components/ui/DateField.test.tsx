import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { INVALID_DATE_MESSAGE, validateDateRange, validateOptionalDate } from '@/lib/forms/validators';
import { DateField } from './DateField';

describe('DateField', () => {
  it('caps the year at four digits and keeps caller limits', () => {
    render(
      <>
        <DateField label="Start" value="" onChange={() => undefined} />
        <DateField label="Born" value="" onChange={() => undefined} inputProps={{ max: '2026-12-30' }} />
      </>,
    );
    expect(screen.getByLabelText('Start')).toHaveAttribute('max', '2099-12-31');
    expect(screen.getByLabelText('Born')).toHaveAttribute('max', '2026-12-30');
  });

  it('replaces a misleading range error when the year is out of range', () => {
    render(<DateField label="End" value="2150-01-01" onChange={() => undefined} error helperText="Range" />);
    expect(screen.getByText(INVALID_DATE_MESSAGE)).toBeInTheDocument();
  });

  it('waits for blur before flagging a partly typed year', () => {
    render(<DateField label="End" value="0202-01-01" onChange={() => undefined} />);
    fireEvent.focus(screen.getByLabelText('End'));
    expect(screen.queryByText(INVALID_DATE_MESSAGE)).not.toBeInTheDocument();
    fireEvent.blur(screen.getByLabelText('End'));
    expect(screen.getByText(INVALID_DATE_MESSAGE)).toBeInTheDocument();
  });
});

describe('validateOptionalDate', () => {
  it.each(['', '2028-02-29', '2026-12', '2027-01-05T09:30'])('accepts %p', (value) => {
    expect(validateOptionalDate(value)).toBeUndefined();
  });
  it.each(['202526-12-31', '2026-02-30', '2026-13', '1899-12-31', '2100-01-01'])('rejects %p', (value) => {
    expect(validateOptionalDate(value)).toBe(INVALID_DATE_MESSAGE);
  });
  it('reports an invalid year before comparing a range', () => {
    expect(validateDateRange('2026-12-30', '202564-12-30')).toBe(INVALID_DATE_MESSAGE);
  });
});
