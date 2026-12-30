import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { listStudents } from '@/lib/students/students-client';
import { matchParticipants, ParticipantPicker } from './ParticipantPicker';

vi.mock('@/lib/students/students-client', () => ({
  listStudents: vi.fn(),
  getStudentDisplayName: (s: { firstName: string; lastName: string }) => `${s.firstName} ${s.lastName}`,
}));

const options = [
  { id: '1', name: 'Asha Rao', detail: 'stu001 · Grade 7' },
  { id: '2', name: 'Ravi Rao', detail: 'stu002 · Grade 8' },
];

describe('ParticipantPicker', () => {
  it('matches full names and IDs and hides existing participants', () => {
    expect(matchParticipants(options, 'asha rao', new Set()).map((o) => o.id)).toEqual(['1']);
    expect(matchParticipants(options, 'STU002', new Set()).map((o) => o.id)).toEqual(['2']);
    expect(matchParticipants(options, 'rao', new Set(['1'])).map((o) => o.id)).toEqual(['2']);
  });

  it('finds people beyond the first loaded page', async () => {
    vi.mocked(listStudents).mockResolvedValue({
      data: [{ id: '9', firstName: 'Zoya', lastName: 'Khan', studentCode: 'stu900' }],
    } as never);
    const onChange = vi.fn();
    render(
      <ParticipantPicker type="STUDENT" initialOptions={options} excludedIds={new Set()} value={null} onChange={onChange} />,
    );
    const input = screen.getByRole('combobox', { name: 'Participant' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'zoya khan' } });
    fireEvent.click(await screen.findByRole('option', { name: /Zoya Khan/ }));
    expect(listStudents).toHaveBeenCalledWith(expect.objectContaining({ search: 'zoya' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: '9' }));
  });
});
