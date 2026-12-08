import { sanitizeForModel } from './sanitize.util';

describe('sanitizeForModel', () => {
  it('drops identifiers, secrets and UUID values but keeps readable fields', () => {
    const result = sanitizeForModel({
      id: '1b4e28ba-2fa1-11d2-883f-0016d3cca427',
      organizationId: 'x',
      staffId: 'y',
      title: 'Broken fan',
      reference: '1b4e28ba-2fa1-11d2-883f-0016d3cca427',
      passwordHash: 'secret',
      refreshToken: 'secret',
      createdAt: new Date('2026-01-02T03:04:05.000Z'),
      nested: { leaveTypeId: 'z', name: 'Casual leave', balance: 4 },
    });

    expect(result).toEqual({
      title: 'Broken fan',
      createdAt: '2026-01-02T03:04:05.000Z',
      nested: { name: 'Casual leave', balance: 4 },
    });
  });

  it('truncates long arrays and strings', () => {
    const result = sanitizeForModel({ items: Array.from({ length: 30 }, (_, i) => i), text: 'a'.repeat(2100) }) as {
      items: unknown[];
      text: string;
    };
    expect(result.items).toHaveLength(26);
    expect(result.items[25]).toBe('…5 more');
    expect(result.text.length).toBe(2001);
  });
});
