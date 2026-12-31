import { produce } from 'immer';
import { flushSync } from 'react-dom';
import { create } from 'zustand';
import { PERSONAL } from '../../shared/constants.ts';
import type { AppData, Bootstrap, Patch, Project, Space, SyncStatus, Thought } from '../../shared/types.ts';
import { activeSpace, choose, inSpace, listen, supabase, mustChoosePassword } from '../backend/index.ts';
import { api, ApiError, type Changed } from './api.ts';
import { navigate } from './route.ts';
import { setUi, toast } from './ui.ts';

type Edit = (draft: AppData) => void;

interface AppState {
  screen: 'loading' | 'ready' | 'signin' | 'newpassword' | 'offline';
  problem: string | null;
  /** False while Supabase cannot be reached. */
  connected: boolean;
  user: string;
  /** PERSONAL or the id of the shared space that is open. */
  space: string;
  spaces: Space[];
  /** Another space is on its way, so its notes are not shown yet. */
  switching: boolean;
  instance: string;
  rev: number;
  /** What the server confirmed. */
  base: AppData;
  /** Edits shown right away but not confirmed yet, oldest first. */
  pending: { id: number; edit: Edit }[];
  /** `base` with the pending edits applied. This is what the app shows. */
  data: AppData;
  sync: SyncStatus | null;
  maxUploadMb: number;
}

const EMPTY: AppData = { thoughts: [], projects: [], settings: { theme: 'dark', sound: false, projectsView: 'cards', workView: 'board' } };

export const useApp = create<AppState>(() => ({
  screen: 'loading',
  problem: null,
  connected: false,
  user: '',
  space: PERSONAL,
  spaces: [],
  switching: false,
  instance: '',
  rev: 0,
  base: EMPTY,
  pending: [],
  data: EMPTY,
  sync: null,
  maxUploadMb: 50,
}));

const { getState: get, setState: set } = useApp;

function withPending(base: AppData, pending: AppState['pending']): AppData {
  // An edit to something that vanished meanwhile simply does nothing.
  return pending.reduce((data, { edit }) => produce(data, (draft) => void edit(draft as AppData)), base);
}

function mergeList<T extends { id: string }>(list: T[], changed: T[], removed: string[]): T[] {
  if (changed.length === 0 && removed.length === 0) return list;
  const next = new Map(changed.map((item) => [item.id, item]));
  const gone = new Set(removed);
  const merged = list.filter((item) => !gone.has(item.id)).map((item) => {
    const replacement = next.get(item.id);
    next.delete(item.id);
    return replacement ?? item;
  });
  return [...merged, ...next.values()];
}

/** Applies a change from the server. Out-of-order ones trigger a full refresh instead. */
export function receive(patch: Patch, finished?: number): void {
  if (patch.space !== get().space) {
    // Saved elsewhere. Only how the app looks is the same everywhere.
    if (patch.settings) set({ base: { ...get().base, settings: patch.settings } });
    settle(finished);
    return;
  }
  const { rev, base, pending } = get();
  const rest = pending.filter((item) => item.id !== finished);
  if (patch.rev > rev + 1) {
    void refresh().finally(() => settle(finished));
    return;
  }
  const nextBase: AppData =
    patch.rev <= rev
      ? base
      : {
          thoughts: mergeList<Thought>(base.thoughts, patch.thoughts, patch.removedThoughts),
          projects: mergeList<Project>(base.projects, patch.projects, patch.removedProjects),
          settings: patch.settings ?? base.settings,
        };
  set({ base: nextBase, rev: Math.max(rev, patch.rev), pending: rest, data: withPending(nextBase, rest) });
}

function settle(finished?: number): void {
  if (finished === undefined) return;
  const { base, pending } = get();
  const rest = pending.filter((item) => item.id !== finished);
  set({ pending: rest, data: withPending(base, rest) });
}

let nextId = 1;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Sends an edit. With `edit`, the result shows immediately and is taken back if the server
 * refuses. Requests go one at a time, so they reach the server in the order they were made,
 * and each goes to the space that was open when it was made.
 */
export function send<T extends Changed>(call: () => Promise<T>, edit?: Edit): Promise<T> {
  const id = nextId++;
  const space = activeSpace();
  if (edit && space === get().space) {
    const { base, pending } = get();
    const next = [...pending, { id, edit }];
    set({ pending: next, data: withPending(base, next) });
  }
  const result = queue.then(() => inSpace(space, call));
  queue = result.catch(() => {});
  return result.then(
    (value) => {
      receive(value.patch, id);
      return value;
    },
    (error: unknown) => {
      settle(id);
      noteFailure(error);
      throw error;
    },
  );
}

/** Some failures mean the whole app is in a different situation than it thought. */
function noteFailure(error: unknown): void {
  if (!(error instanceof ApiError)) return;
  if (error.isOffline) set({ connected: false });
  if (error.status === 401) set({ screen: 'signin', problem: null });
  if (error.code === 'no_access') void refresh();
}

/** Resolves once everything asked for so far has reached the server. */
export const allSent = (): Promise<void> => queue.then(() => {});

let refreshing: Promise<void> | null = null;

export function refresh(): Promise<void> {
  refreshing ??= load().finally(() => (refreshing = null));
  return refreshing;
}

async function load(): Promise<void> {
  try {
    const next: Bootstrap = await api.state();
    const { instance, rev, pending, sync, space, screen } = get();
    if (next.space !== activeSpace()) return;
    if (next.space !== space && screen === 'ready' && !get().switching) {
      clearScreen();
      toast('You are no longer in that shared space. These are your personal notes.', { tone: 'error' });
    }
    // A change may have arrived while this was on its way.
    if (next.instance === instance && next.rev < rev) return;
    set({
      screen: 'ready',
      problem: null,
      connected: true,
      user: next.user,
      space: next.space,
      spaces: next.spaces,
      instance: next.instance,
      rev: next.rev,
      base: next.data,
      data: withPending(next.data, next.space === space ? pending : []),
      pending: next.space === space ? pending : [],
      sync: next.sync ?? sync,
      maxUploadMb: next.maxUploadMb,
    });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    noteFailure(error);
    if (error.isOffline && get().screen === 'loading') set({ screen: 'offline', problem: error.message });
  }
}

/** Undo buttons, dialogs and project pages belong to the space they were opened in. */
function clearScreen(): void {
  setUi({ toasts: [], promoting: null, snoozing: null, preview: null, captureOpen: false, zipping: [] });
  if (/^#\/projects\/./.test(window.location.hash)) navigate('/projects', { replace: true });
}

/** Opens the personal notes or a shared space. */
export async function switchSpace(id: string): Promise<void> {
  const before = get();
  if (before.switching || id === before.space) return;
  // Closing the page first makes half-finished fields save themselves where they belong.
  flushSync(() => set({ switching: true }));
  choose(id);
  clearScreen();
  await refreshing;
  await refresh();
  if (get().space !== id && activeSpace() === id) {
    choose(before.space);
    if (get().screen === 'ready') toast('That could not be opened without a connection.', { tone: 'error' });
  }
  set({ switching: false });
  if (get().screen === 'ready') for (const listener of listeners) listener();
}

const listeners = new Set<() => void>();
/** Runs whenever the connection to the server is (re)established. */
export function onConnect(listener: () => void): void {
  listeners.add(listener);
}

const LOOK_EVERY_MS = 20_000;

/** Fetches what other devices changed, and notices when the connection is back. */
export async function look(): Promise<void> {
  const { screen, connected } = get();
  if ((screen !== 'ready' && screen !== 'offline') || get().switching) return;
  if (screen === 'offline') {
    await refresh();
  } else {
    try {
      await api.pull();
      set({ connected: true });
    } catch (error) {
      noteFailure(error);
      return;
    }
  }
  if (get().screen === 'ready' && (!connected || screen === 'offline')) for (const listener of listeners) listener();
}

/** After signing in: opens the notes and sends what was waiting. */
export async function open(): Promise<void> {
  await refresh();
  if (get().screen === 'ready') for (const listener of listeners) listener();
}

export async function start(): Promise<void> {
  listen({ patch: (patch) => receive(patch), sync: (sync) => set({ sync }) });
  supabase.auth.onAuthStateChange((event) => {
    // Its callbacks must return before anything else may use the session.
    if (event === 'SIGNED_OUT') setTimeout(() => set({ screen: 'signin', base: EMPTY, data: EMPTY, pending: [], rev: 0, instance: '', user: '', space: PERSONAL, spaces: [], switching: false }));
  });
  if (await mustChoosePassword()) set({ screen: 'newpassword' });
  else await open();
  const whenSeen = () => void (document.visibilityState === 'visible' && get().screen !== 'newpassword' && look());
  window.setInterval(whenSeen, LOOK_EVERY_MS);
  document.addEventListener('visibilitychange', whenSeen);
  window.addEventListener('online', whenSeen);
}

export const useThoughts = () => useApp((state) => state.data.thoughts);
export const useProjects = () => useApp((state) => state.data.projects);
export const useProject = (id: string | undefined) =>
  useApp((state) => state.data.projects.find((project) => project.id === id));
/** The shared space that is open, or null for the personal notes. */
export const useSpace = (): Space | null => useApp((state) => state.spaces.find((item) => item.id === state.space) ?? null);
export const useSettings = () => useApp((state) => state.data.settings);
