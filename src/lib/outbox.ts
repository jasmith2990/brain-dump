import { create } from 'zustand';
import { PERSONAL } from '../../shared/constants.ts';
import { newId } from '../../shared/ids.ts';
import type { Importance, Thought } from '../../shared/types.ts';
import { inSpace } from '../backend/index.ts';
import { api, ApiError } from './api.ts';
import { onConnect, send, useApp } from './store.ts';

type Capture = Pick<Thought, 'id' | 'text' | 'importance' | 'tags' | 'createdAt'> & {
  /** Whose it is and where it goes. Older versions left these out, when there was only one of each. */
  user?: string;
  space?: string;
};
const isMine = (item: Capture) => (item.user ?? useApp.getState().user) === useApp.getState().user;
const spaceOf = (item: Capture) => item.space ?? PERSONAL;

const KEY = 'brain-dump-outbox';

function readSaved(): Capture[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Capture[];
    return Array.isArray(saved) ? saved.filter((item) => typeof item?.id === 'string' && typeof item.text === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Captures wait here until they are saved online. Without a connection, they
 * stay in this browser and are sent as soon as it is back, so nothing typed is ever lost.
 */
export const useOutbox = create<{ items: Capture[] }>(() => ({ items: readSaved() }));

function store(items: Capture[]): void {
  useOutbox.setState({ items });
  try {
    if (items.length > 0) localStorage.setItem(KEY, JSON.stringify(items));
    else localStorage.removeItem(KEY);
  } catch {
    // Private windows may refuse storage. The capture is still sent from memory.
  }
}

let draining = false;

async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    const refused = new Set<string>();
    for (;;) {
      const next = useOutbox.getState().items.find((item) => isMine(item) && !refused.has(item.id));
      if (!next) break;
      try {
        const { user, space, ...thought } = next;
        await inSpace(spaceOf(next), () => send(() => api.createThought(thought)));
        store(useOutbox.getState().items.filter((item) => item.id !== next.id));
      } catch (error) {
        // Refused for its content or its space: keep it and go on. Anything else: try them all later.
        if (error instanceof ApiError && (error.status === 400 || error.status === 403)) refused.add(next.id);
        else break;
      }
    }
  } finally {
    draining = false;
  }
}

/** Takes a thought in. Never waits and never fails. Resolves true once it is saved. */
export function capture(fields: { text: string; importance: Importance | null; tags: string[] }): {
  id: string;
  saved: Promise<boolean>;
} {
  const id = newId.thought();
  const { user, space } = useApp.getState();
  store([...useOutbox.getState().items, { id, ...fields, createdAt: new Date().toISOString(), user, space }]);
  return { id, saved: drain().then(() => waitUntilSent(id)) };
}

/** Another drain may already have been running when this capture was added. */
async function waitUntilSent(id: string): Promise<boolean> {
  if (!useOutbox.getState().items.some((item) => item.id === id)) return true;
  await drain();
  return !useOutbox.getState().items.some((item) => item.id === id);
}

export function discard(id: string): void {
  store(useOutbox.getState().items.filter((item) => item.id !== id));
}

onConnect(() => void drain());

/** How many thoughts of this account wait here, whatever space they are for. */
export function useUnsentCount(): number {
  const user = useApp((state) => state.user);
  return useOutbox((state) => state.items.filter((item) => (item.user ?? user) === user).length);
}

/** Unsent captures for the open space in the shape of thoughts, so lists can show them. */
export function useUnsent(): Thought[] {
  const items = useOutbox((state) => state.items);
  const known = useApp((state) => state.data.thoughts);
  const open = useApp((state) => state.space);
  return items
    .filter((item) => isMine(item) && spaceOf(item) === open && !known.some((thought) => thought.id === item.id))
    .map(({ user, space, ...item }) => ({
      ...item, status: 'inbox', snoozedUntil: null, reviewedAt: null, promotedTo: null, updatedAt: item.createdAt,
    }));
}
