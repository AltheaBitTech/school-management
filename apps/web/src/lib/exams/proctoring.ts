import type { ProctorEventType } from './exams-client';
import type { ProctorEventInput } from './student-exams-client';

export interface ShortcutLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Keyboard shortcuts blocked during an exam and the event each one is reported as.
 * Returns null for keys the student may use normally (letters, arrows, Tab, Enter…).
 */
export function classifyShortcut(event: ShortcutLike): ProctorEventType | null {
  const key = event.key.toLowerCase();
  if (key === 'f12' || key === 'printscreen') return 'KEYBOARD_SHORTCUT';
  const modifier = event.ctrlKey || event.metaKey;
  if (!modifier) return null;
  if (event.shiftKey && ['i', 'j', 'c'].includes(key)) return 'KEYBOARD_SHORTCUT'; // developer tools
  if (key === 'c' || key === 'x') return 'COPY_ATTEMPT';
  if (key === 'v') return 'PASTE_ATTEMPT';
  if (['p', 's', 'u', 'f', 'a'].includes(key)) return 'KEYBOARD_SHORTCUT'; // print, save, source, find, select all
  return null;
}

/**
 * Collects proctoring events between flushes. The same event type is accepted at most once per
 * cooldown, so one tab switch that fires several browser events counts once, and a stuck key
 * cannot flood the server.
 */
export class ProctorEventBuffer {
  private readonly queue: ProctorEventInput[] = [];
  private readonly lastAt = new Map<ProctorEventType, number>();

  constructor(private readonly cooldownMs = 2_000, private readonly maxQueued = 100) {}

  push(type: ProctorEventType, details?: ProctorEventInput['details'], now = Date.now()): boolean {
    const last = this.lastAt.get(type);
    if (last !== undefined && now - last < this.cooldownMs) return false;
    this.lastAt.set(type, now);
    if (this.queue.length >= this.maxQueued) this.queue.shift();
    this.queue.push({ type, occurredAt: new Date(now).toISOString(), ...(details ? { details } : {}) });
    return true;
  }

  /** Removes and returns up to `max` events (the API accepts 25 per call). */
  drain(max = 25): ProctorEventInput[] {
    return this.queue.splice(0, max);
  }

  /** Puts events back at the front after a failed send. */
  restore(events: ProctorEventInput[]): void {
    this.queue.unshift(...events);
    if (this.queue.length > this.maxQueued) this.queue.length = this.maxQueued;
  }

  get size(): number {
    return this.queue.length;
  }
}

export type FaceSignal = 'NO_FACE' | 'MULTIPLE_FACES';

/**
 * Turns per-second face counts into events. A face must be missing for `noFaceTicks` checks in a
 * row (looking down at a rough sheet briefly is fine), and the event fires once per episode.
 */
export class FaceSignalTracker {
  private noFace = 0;
  private multiple = 0;
  private reportedNoFace = false;
  private reportedMultiple = false;

  constructor(private readonly noFaceTicks = 5, private readonly multipleTicks = 2) {}

  update(faceCount: number): FaceSignal | null {
    if (faceCount === 0) {
      this.noFace += 1;
      this.multiple = 0;
      this.reportedMultiple = false;
    } else if (faceCount > 1) {
      this.multiple += 1;
      this.noFace = 0;
      this.reportedNoFace = false;
    } else {
      this.noFace = 0;
      this.multiple = 0;
      this.reportedNoFace = false;
      this.reportedMultiple = false;
    }
    if (this.noFace >= this.noFaceTicks && !this.reportedNoFace) {
      this.reportedNoFace = true;
      return 'NO_FACE';
    }
    if (this.multiple >= this.multipleTicks && !this.reportedMultiple) {
      this.reportedMultiple = true;
      return 'MULTIPLE_FACES';
    }
    return null;
  }
}

/** Remaining milliseconds, corrected for the difference between this device's clock and the server's. */
export function remainingMs(deadlineAt: string, clockOffsetMs: number, now = Date.now()): number {
  return Math.max(0, new Date(deadlineAt).getTime() - (now + clockOffsetMs));
}

/**
 * Delay before retrying a failed automatic submit: 2 s, 4 s, 8 s, then every 10 s. The server
 * auto-submits on its own once deadline + grace passes, so the retries always end.
 */
export function autoSubmitRetryDelayMs(failedAttempts: number): number {
  return Math.min(2_000 * 2 ** Math.max(0, failedAttempts - 1), 10_000);
}

export function formatCountdown(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}
