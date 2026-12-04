import { describe, expect, it } from 'vitest';
import { autoSubmitRetryDelayMs, classifyShortcut, FaceSignalTracker, formatCountdown, ProctorEventBuffer, remainingMs } from './proctoring';

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('classifyShortcut', () => {
  it('blocks copy, paste, print, devtools and screenshots', () => {
    expect(classifyShortcut(key('c', { ctrlKey: true }))).toBe('COPY_ATTEMPT');
    expect(classifyShortcut(key('V', { metaKey: true }))).toBe('PASTE_ATTEMPT');
    expect(classifyShortcut(key('p', { ctrlKey: true }))).toBe('KEYBOARD_SHORTCUT');
    expect(classifyShortcut(key('I', { ctrlKey: true, shiftKey: true }))).toBe('KEYBOARD_SHORTCUT');
    expect(classifyShortcut(key('F12'))).toBe('KEYBOARD_SHORTCUT');
    expect(classifyShortcut(key('PrintScreen'))).toBe('KEYBOARD_SHORTCUT');
  });

  it('lets ordinary typing and navigation through', () => {
    expect(classifyShortcut(key('c'))).toBeNull();
    expect(classifyShortcut(key('ArrowDown'))).toBeNull();
    expect(classifyShortcut(key('Tab'))).toBeNull();
    expect(classifyShortcut(key('r', { ctrlKey: true }))).toBeNull();
  });
});

describe('ProctorEventBuffer', () => {
  it('drops repeats of one event type inside the cooldown', () => {
    const buffer = new ProctorEventBuffer(2_000);
    expect(buffer.push('TAB_HIDDEN', undefined, 1_000)).toBe(true);
    expect(buffer.push('TAB_HIDDEN', undefined, 2_500)).toBe(false);
    expect(buffer.push('WINDOW_BLUR', undefined, 2_500)).toBe(true);
    expect(buffer.push('TAB_HIDDEN', undefined, 3_100)).toBe(true);
    expect(buffer.drain().map((event) => event.type)).toEqual(['TAB_HIDDEN', 'WINDOW_BLUR', 'TAB_HIDDEN']);
    expect(buffer.size).toBe(0);
  });

  it('drains in batches and restores failed sends in order', () => {
    const buffer = new ProctorEventBuffer(0);
    buffer.push('COPY_ATTEMPT', undefined, 1);
    buffer.push('PASTE_ATTEMPT', undefined, 2);
    buffer.push('CONTEXT_MENU', undefined, 3);
    const first = buffer.drain(2);
    buffer.restore(first);
    expect(buffer.drain().map((event) => event.type)).toEqual(['COPY_ATTEMPT', 'PASTE_ATTEMPT', 'CONTEXT_MENU']);
  });
});

describe('FaceSignalTracker', () => {
  it('reports a missing face once per episode after enough consecutive checks', () => {
    const tracker = new FaceSignalTracker(3, 2);
    expect([0, 0].map((count) => tracker.update(count))).toEqual([null, null]);
    expect(tracker.update(0)).toBe('NO_FACE');
    expect(tracker.update(0)).toBeNull();
    tracker.update(1);
    expect([0, 0, 0].map((count) => tracker.update(count))).toEqual([null, null, 'NO_FACE']);
  });

  it('ignores a single noisy frame with two faces', () => {
    const tracker = new FaceSignalTracker(3, 2);
    expect(tracker.update(2)).toBeNull();
    expect(tracker.update(1)).toBeNull();
    expect(tracker.update(2)).toBeNull();
    expect(tracker.update(2)).toBe('MULTIPLE_FACES');
  });
});

describe('countdown helpers', () => {
  it('corrects for clock skew and never goes negative', () => {
    expect(remainingMs('2027-01-01T10:00:10.000Z', 5_000, Date.parse('2027-01-01T10:00:00.000Z'))).toBe(5_000);
    expect(remainingMs('2027-01-01T10:00:00.000Z', 0, Date.parse('2027-01-01T11:00:00.000Z'))).toBe(0);
  });

  it('formats minutes and hours', () => {
    expect(formatCountdown(65_000)).toBe('01:05');
    expect(formatCountdown(3_725_000)).toBe('1:02:05');
  });
});

describe('autoSubmitRetryDelayMs', () => {
  it('backs off exponentially and caps at 10 s', () => {
    expect([1, 2, 3, 4, 10].map(autoSubmitRetryDelayMs)).toEqual([2_000, 4_000, 8_000, 10_000, 10_000]);
  });
});
