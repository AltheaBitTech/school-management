import { describe, expect, it } from 'vitest';
import { formatAuditLabel } from './audit-client';

describe('formatAuditLabel', () => {
  it('turns action and entity codes into readable labels', () => {
    expect(formatAuditLabel('USER_LOGGED_IN')).toBe('User logged in');
    expect(formatAuditLabel('GeneratedDocument')).toBe('Generated document');
    expect(formatAuditLabel('User')).toBe('User');
  });
});
