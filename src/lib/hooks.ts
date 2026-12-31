import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'wouter';
import { APP_NAME } from '../../shared/constants.ts';

/** The current time, refreshed often enough for ages and due dates. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    const wake = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [everyMs]);
  return now;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    useCallback(
      (notify) => {
        const list = matchMedia(query);
        list.addEventListener('change', notify);
        return () => list.removeEventListener('change', notify);
      },
      [query],
    ),
    () => matchMedia(query).matches,
  );
}

/** True for devices where a keyboard is likely, so shortcuts and autofocus make sense. */
export const useHasKeyboard = () => useMediaQuery('(hover: hover) and (pointer: fine)');

export const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName) ||
    (target instanceof HTMLInputElement && !/^(checkbox|radio|button)$/.test(target.type)));

/** A dialog or menu is open, so page shortcuts should wait. */
export const isBlocked = () => document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]') !== null;

/** Page-level shortcuts. Return true from the handler when the key was used. */
export function useHotkeys(handler: (key: string, event: KeyboardEvent) => boolean | void, enabled = true): void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTyping(event.target) || isBlocked()) return;
      // By position, because digits need Shift on some keyboards.
      const digit = event.shiftKey ? undefined : /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1];
      const key = digit ?? (event.key.length === 1 ? event.key.toLowerCase() : event.key);
      // Enter on a button or link presses that instead.
      if (key === 'Enter' && event.target instanceof Element && event.target.closest('button, a')) return;
      if (latest.current(key, event)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

/**
 * Local copy of a value being typed. Saves shortly after typing stops, and at once when
 * leaving the field or the page. Outside changes come through only while not editing.
 */
export function useDraft(value: string, save: (next: string) => void, delay = 700) {
  const [draft, setDraft] = useState(value);
  const state = useRef({ saved: value, current: value, focused: false, timer: 0 });
  const saveRef = useRef(save);
  useLayoutEffect(() => {
    saveRef.current = save;
  });

  const commit = useCallback(() => {
    const { current: item } = state;
    window.clearTimeout(item.timer);
    if (item.current === item.saved) return;
    item.saved = item.current;
    saveRef.current(item.current);
  }, []);

  useEffect(() => {
    const { current: item } = state;
    if (item.focused || item.current !== item.saved) return;
    item.saved = value;
    item.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    window.addEventListener('pagehide', commit);
    return () => {
      window.removeEventListener('pagehide', commit);
      commit();
    };
  }, [commit]);

  return {
    value: draft,
    set: (next: string) => {
      state.current.current = next;
      setDraft(next);
      window.clearTimeout(state.current.timer);
      state.current.timer = window.setTimeout(commit, delay);
    },
    /** Goes back to the last saved text. */
    revert: () => {
      window.clearTimeout(state.current.timer);
      state.current.current = state.current.saved;
      setDraft(state.current.saved);
    },
    onFocus: () => {
      state.current.focused = true;
    },
    onBlur: () => {
      state.current.focused = false;
      commit();
    },
  };
}

/** Filters and tabs kept in the address bar, so reloading and the back button keep them. */
export function useQuery(): { get: (name: string, fallback?: string) => string; set: (changes: Record<string, string>) => void } {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (changes: Record<string, string>) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [name, value] of Object.entries(changes)) {
            if (value) next.set(name, value);
            else next.delete(name);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  return { get: (name, fallback = '') => params.get(name) ?? fallback, set };
}

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}

export function useSize<T extends HTMLElement>(ref: RefObject<T | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
