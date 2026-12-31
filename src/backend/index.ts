import { createClient } from '@supabase/supabase-js';
import { PERSONAL } from '../../shared/constants.ts';
import { newId } from '../../shared/ids.ts';
import type { AppData, Bootstrap, Patch, Person, Settings, Space } from '../../shared/types.ts';
import { MAX_UPLOAD_MB, SUPABASE_KEY, SUPABASE_URL } from '../config.ts';
import { fileEntry, openBackup, packBackup } from './backup.ts';
import { AppError, notFound } from './errors.ts';
import { Files } from './files.ts';
import { explain, supabaseRemote } from './remote.ts';
import type { Routes } from './router.ts';
import { projectRoutes } from './routes/projects.ts';
import { thoughtRoutes } from './routes/thoughts.ts';
import { loadSample, removeSample } from './sample.ts';
import { type Listener, Store } from './store.ts';
import type { Tx } from './tx.ts';

const TIMEOUT_MS = 20_000;

/** What a link from a password email brought along. Read first, because the client clears the address. */
const arrival = new URLSearchParams(window.location.hash.slice(1));
export const linkExpired = arrival.has('error_code');
let choosingPassword = arrival.get('type') === 'recovery' && arrival.has('access_token');
if (linkExpired) window.history.replaceState(null, '', '#/');

/** True after opening a password link, until the new password is saved. */
export const mustChoosePassword = async () => choosingPassword && (await supabase.auth.getSession()).data.session !== null;

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { storageKey: 'brain-dump-session' },
  global: {
    // Files may take as long as they need. Anything else should answer soon or count as unreachable.
    fetch: (input, init) =>
      fetch(input, String(input).includes('/storage/') || init?.signal ? init : { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }),
  },
});

/** One set of notes with its files: the personal ones, or those of a shared space. */
interface Place {
  id: string;
  store: Store;
  files: Files;
}
let listener: Listener = { patch: () => {}, sync: () => {} };
const places = new Map<string, Place>();
let spaces: Space[] = [];
/** What the app has open. Every function here reads it before its first await, so work that is under way stays where it began. */
let active = PERSONAL;
let owner: string | null = null;
let instance = 0;

export const listen = (next: Listener): void => void (listener = next);

function place(id: string): Place {
  const known = places.get(id);
  if (known) return known;
  const space = id === PERSONAL ? undefined : id;
  const store = new Store(
    supabaseRemote(supabase, space),
    { patch: (patch) => id === active && listener.patch(patch), sync: (sync) => id === active && listener.sync(sync) },
    { space: id, by: spaces.find((item) => item.id === id)?.me ?? null },
  );
  const made = { id, store, files: new Files(supabase, space) };
  places.set(id, made);
  return made;
}

/** Runs the start of `work` as if `id` were open. */
export function inSpace<T>(id: string, work: () => T): T {
  const before = active;
  active = id;
  try {
    return work();
  } finally {
    active = before;
  }
}
export const activeSpace = (): string => active;

const LAST = 'brain-dump-space';

/** Opens another space. state() then brings its notes. */
export function choose(id: string): void {
  active = id;
  try {
    localStorage.setItem(LAST, `${owner}:${id}`);
  } catch {
    // Then it starts with the personal notes next time.
  }
}

function lastSpace(user: string): string {
  try {
    const [who, id] = (localStorage.getItem(LAST) ?? '').split(':');
    return who === user && id ? id : PERSONAL;
  } catch {
    return PERSONAL;
  }
}

async function checkUser(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error && error.name === 'AuthRetryableFetchError') throw explain(error, 0);
  const user = data.session?.user.id ?? null;
  if (user !== owner) {
    // Nothing of one account may linger for the next.
    owner = user;
    places.clear();
    spaces = [];
    active = user ? lastSpace(user) : PERSONAL;
    instance++;
  }
  if (!user) throw new AppError(401, 'signed_out', 'Sign in to open your notes.');
  return user;
}

async function signedIn(id = active): Promise<Place> {
  const before = owner;
  const user = await checkUser();
  // Asked for by an account that has left meanwhile.
  if (before !== null && before !== user) throw new AppError(401, 'signed_out', 'Sign in again to go on.');
  return place(id);
}

/** The store whose edit is being worked out. Rules run to the end without waiting, so there is only ever one. */
let working: Store;
const ctx = { requireStore: () => working };
const areas: [string, Routes][] = [
  ['/thoughts', thoughtRoutes(ctx)],
  ['/projects', projectRoutes(ctx)],
];

async function callIn({ store }: Place, method: string, path: string, body?: unknown): Promise<unknown> {
  const area = areas.find(([start]) => path === start || path.startsWith(`${start}/`));
  if (!area) throw notFound('address');
  return store.mutate(() => {
    working = store;
    return area[1].handle(method, path.slice(area[0].length), body);
  });
}
export async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  return callIn(await signedIn(), method, path, body);
}

const editIn = ({ store }: Place, change: (tx: Tx) => void): Promise<{ patch: Patch }> => store.mutate(() => ({ patch: store.update(change).patch }));

export async function state(): Promise<Bootstrap> {
  const user = await checkUser();
  const { data: mine, error, status } = await supabase.rpc('my_spaces');
  if (error) throw explain(error, status);
  spaces = mine as Space[];
  if (active !== PERSONAL && !spaces.some(({ id }) => id === active)) {
    places.delete(active);
    choose(PERSONAL);
  }
  const { id, store } = place(active);
  const personal = place(PERSONAL).store;
  // How the app looks is personal, whatever space is open.
  await Promise.all([store.pull(), store !== personal && personal.pull()]);
  return {
    user, space: id, spaces, instance: `${instance}:${id}`, rev: store.seq,
    data: { ...store.data, settings: personal.data.settings }, sync: store.sync(), maxUploadMb: MAX_UPLOAD_MB,
  };
}

export async function pull(): Promise<void> {
  await (await signedIn()).store.pull();
}

export async function changeSettings(change: Partial<Settings>) {
  const here = await signedIn(PERSONAL);
  return editIn(here, (tx) => void (tx.settings = { ...here.store.data.settings, ...change }));
}
export async function sample(add: boolean) {
  const { store } = await signedIn();
  return store.mutate(() => ({ patch: add ? loadSample(store) : removeSample(store) }));
}

// ------------------------------------------------------------------ people

const rpc = async <T>(name: string, input: Record<string, unknown>): Promise<T> => {
  const { data, error, status } = await supabase.rpc(name, input);
  // These say what is wrong in their own words.
  if (error?.code === '22023' || (error?.code === '42501' && status !== 401)) throw new AppError(400, 'refused', error.message);
  if (error) throw explain(error, status);
  return data as T;
};
export const people = (space: string) => rpc<Person[]>('people', { space });
export const approvePerson = (space: string, name: string, email: string) => rpc<null>('approve_person', { space, person_name: name, person_email: email });
export const removePerson = (space: string, email: string) => rpc<null>('remove_person', { space, person_email: email });

// ------------------------------------------------------------------ files

export async function attach(projectId: string, file: File, onProgress: (fraction: number) => void) {
  const here = await signedIn();
  const { store, files } = here;
  store.requireProject(projectId);
  const id = newId.attachment();
  await files.upload(projectId, id, file.name, file, onProgress);
  try {
    const { patch } = await editIn(here, (tx) => {
      tx.project(projectId).attachments.push({ id, name: file.name.slice(0, 200), fileName: id, size: file.size, addedAt: tx.now });
    });
    return { patch, id };
  } catch (error) {
    // The project was deleted while the file was on its way.
    await files.remove(projectId, [{ id }]).catch(() => {});
    throw error;
  }
}

export const renameFile = async (projectId: string, id: string, name: string) =>
  editIn(await signedIn(), (tx) => {
    const target = tx.project(projectId).attachments.find((item) => item.id === id);
    if (!target) throw notFound('file');
    target.name = name.trim().slice(0, 200) || target.name;
  });

export async function deleteFile(projectId: string, id: string) {
  const here = await signedIn();
  const done = await editIn(here, (tx) => {
    const project = tx.project(projectId);
    project.attachments = project.attachments.filter((item) => item.id !== id);
    const without = (ids: string[]) => ids.filter((item) => item !== id);
    for (const task of project.tasks) {
      task.attachmentIds = without(task.attachmentIds);
      for (const subtask of task.subtasks) subtask.attachmentIds = without(subtask.attachmentIds);
    }
  });
  await here.files.remove(projectId, [{ id }]).catch(() => {});
  return done;
}

export async function deleteProject(id: string): Promise<{ patch: Patch }> {
  const here = await signedIn();
  const { attachments } = here.store.requireProject(id);
  const done = (await callIn(here, 'DELETE', `/projects/${id}`)) as { patch: Patch };
  await here.files.remove(id, attachments).catch(() => {});
  return done;
}

export const fileLink = (projectId: string, id: string): Promise<string> => place(active).files.link(projectId, id);

// ------------------------------------------------------------------ backups

export async function makeBackup(): Promise<{ blob: Blob; missing: string[] }> {
  const { store, files } = await signedIn();
  await store.pull();
  const data: AppData = store.data;
  const contents = new Map<string, Uint8Array>();
  const missing: string[] = [];
  for (const project of data.projects) {
    for (const { id, name } of project.attachments) {
      const blob = await files.read(project.id, id);
      if (blob) contents.set(fileEntry(project.id, id), new Uint8Array(await blob.arrayBuffer()));
      else missing.push(name);
    }
  }
  return { blob: await packBackup(data, contents, new Date()), missing };
}

/** Puts everything in the backup back. What was added since then stays. */
export async function restoreBackup(file: Blob): Promise<{ patch: Patch; thoughts: number; projects: number }> {
  const here = await signedIn();
  const { files } = here;
  const { snapshot, files: contents } = await openBackup(file);
  const { thoughts } = snapshot.state;
  const { projects } = snapshot;
  for (const project of projects) {
    const present = project.attachments.length > 0 ? await files.list(project.id) : new Set<string>();
    for (const { id, name } of project.attachments) {
      if (present.has(id)) continue;
      const bytes = contents.get(fileEntry(project.id, id))! as Uint8Array<ArrayBuffer>;
      await files.upload(project.id, id, name, new Blob([bytes]));
    }
  }
  const done = await editIn(here, (tx) => {
    for (const thought of thoughts) tx.putThought(thought);
    for (const project of projects) tx.putProject(project);
  });
  return { ...done, thoughts: thoughts.length, projects: projects.length };
}

// ------------------------------------------------------------------ account

const check = ({ error }: { error: { message: string; status?: number; name: string } | null }) => {
  if (!error) return;
  if (error.name === 'AuthRetryableFetchError') throw explain(error, 0);
  if (error.message === 'Invalid login credentials') throw new AppError(400, 'wrong', 'That email and password do not match.');
  throw new AppError(400, 'refused', error.message);
};
export const signIn = async (email: string, password: string) => check(await supabase.auth.signInWithPassword({ email, password }));
export const signOut = async () => void (await supabase.auth.signOut({ scope: 'local' }));
export const changePassword = async (password: string) => {
  check(await supabase.auth.updateUser({ password }));
  choosingPassword = false;
};
export const sendReset = async (email: string) =>
  check(await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.href.replace(/[?#].*$/, '') }));
export const accountEmail = async () => (await supabase.auth.getSession()).data.session?.user.email ?? '';
