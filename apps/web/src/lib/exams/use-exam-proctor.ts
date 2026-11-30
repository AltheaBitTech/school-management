'use client';

import { useEffect, useRef } from 'react';
import type { ProctorEventType } from './exams-client';
import { classifyShortcut } from './proctoring';

interface UseExamProctorOptions {
  enabled: boolean;
  requireFullscreen: boolean;
  onEvent: (type: ProctorEventType, details?: Record<string, string | number | boolean>) => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

export function isFullscreenSupported(): boolean {
  return typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
}

/**
 * Watches the browser for behaviour that suggests the student left the exam: hiding the tab,
 * focusing another window, leaving full screen, copy/paste, right-click and blocked shortcuts.
 * Copy, paste, right-click and shortcuts are also prevented, not just recorded.
 */
export function useExamProctor({ enabled, requireFullscreen, onEvent, onFullscreenChange }: UseExamProctorOptions): void {
  const onEventRef = useRef(onEvent);
  const onFullscreenRef = useRef(onFullscreenChange);
  onEventRef.current = onEvent;
  onFullscreenRef.current = onFullscreenChange;

  useEffect(() => {
    if (!enabled) return;
    const emit: UseExamProctorOptions['onEvent'] = (type, details) => onEventRef.current(type, details);
    let blurTimer: ReturnType<typeof setTimeout> | undefined;

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') emit('TAB_HIDDEN');
    };
    // A tab switch fires blur and then visibilitychange; only report blur if the page stayed
    // visible (another window or app was focused on top of the exam).
    const handleBlur = () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (document.visibilityState === 'visible' && !document.hasFocus()) emit('WINDOW_BLUR');
      }, 400);
    };
    const handleFullscreen = () => {
      const active = Boolean(document.fullscreenElement);
      onFullscreenRef.current?.(active);
      if (!active && requireFullscreen && isFullscreenSupported()) emit('FULLSCREEN_EXIT');
    };
    const block = (type: ProctorEventType) => (event: Event) => {
      event.preventDefault();
      emit(type);
    };
    const handleCopy = block('COPY_ATTEMPT');
    const handlePaste = block('PASTE_ATTEMPT');
    const handleContextMenu = block('CONTEXT_MENU');
    const handleKeyDown = (event: KeyboardEvent) => {
      const type = classifyShortcut(event);
      if (!type) return;
      event.preventDefault();
      emit(type, { key: event.key.slice(0, 20) });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreen);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('cut', handleCopy);
    document.addEventListener('paste', handlePaste);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      clearTimeout(blurTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreen);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('cut', handleCopy);
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [enabled, requireFullscreen]);
}
