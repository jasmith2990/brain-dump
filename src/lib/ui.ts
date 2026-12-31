import { create } from 'zustand';

export interface ToastAction {
  label: string;
  run: () => void;
}
export interface ToastItem {
  id: number;
  text: string;
  tone: 'info' | 'error';
  undo: (() => void) | null;
  actions: ToastAction[];
}

interface Question {
  title: string;
  body: string;
  action: string;
  danger: boolean;
  answer: (yes: boolean) => void;
}

interface UiState {
  captureOpen: boolean;
  /** Thoughts waiting for a project to go to. */
  promoting: string[] | null;
  snoozing: string[] | null;
  /** Thoughts sliding off to a project right now. */
  zipping: string[];
  helpOpen: boolean;
  /** Attachment being looked at. */
  preview: { projectId: string; id: string } | null;
  question: Question | null;
  toasts: ToastItem[];
}

export const useUi = create<UiState>(() => ({
  captureOpen: false,
  promoting: null,
  snoozing: null,
  zipping: [],
  helpOpen: false,
  preview: null,
  question: null,
  toasts: [],
}));

export const setUi = useUi.setState;

let nextToast = 1;

export function toast(
  text: string,
  { tone = 'info', undo = null, actions = [] }: Partial<Omit<ToastItem, 'id' | 'text'>> = {},
): void {
  // Saying the same thing again replaces the first one, and three at a time is plenty.
  const others = useUi.getState().toasts.filter((item) => item.text !== text);
  setUi({ toasts: [...others.slice(-2), { id: nextToast++, text, tone, undo, actions }] });
}

export const dismissToast = (id: number) =>
  setUi((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));

/** Takes back the latest thing that can be taken back. False if there is nothing. */
export function undoLatest(): boolean {
  const latest = useUi.getState().toasts.findLast((item) => item.undo);
  if (!latest) return false;
  dismissToast(latest.id);
  latest.undo?.();
  return true;
}

/** Asks before something that cannot be undone. */
export function ask(question: { title: string; body: string; action: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    setUi({
      question: {
        danger: true,
        ...question,
        answer: (yes) => {
          setUi({ question: null });
          resolve(yes);
        },
      },
    });
  });
}
