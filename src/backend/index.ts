import { createClient } from '@supabase/supabase-js';
import { newId } from '../../shared/ids.ts';
import type { AppData, Bootstrap, Patch, Settings } from '../../shared/types.ts';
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
export const files = new Files(supabase);

let listener: Listener = { patch: () => {}, sync: () => {} };
const makeStore = () => new Store(supabaseRemote(supabase), { patch: (patch) => listener.patch(patch), sync: (sync) => listener.sync(sync) });
let store = makeStore();
let owner: string | null = null;
let instance = 0;

export const listen = (next: Listener): void => void (listener = next);

async function signedIn(): Promise<Store> {
  const { data, error } = await supabase.auth.getSession();
  if (error && error.name === 'AuthRetryableFetchError') throw explain(error, 0);
  const user = data.session?.user.id ?? null;
  if (user !== owner) {
    // Nothing of one account may linger for the next.
    owner = user;
    store = makeStore();
    instance++;
  }
  if (!user) throw new AppError(401, 'signed_out', 'Sign in to open your notes.');
  return store;
}

const ctx = { requireStore: () => store };
const areas: [string, Routes][] = [
  ['/thoughts', thoughtRoutes(ctx)],
  ['/projects', projectRoutes(ctx)],
];

export async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  const current = await signedIn();
  const area = areas.find(([start]) => path === start || path.startsWith(`${start}/`));
  if (!area) throw notFound('address');
  return current.mutate(() => area[1].handle(method, path.slice(area[0].length), body));
}

const edit = async (change: (tx: Tx) => void): Promise<{ patch: Patch }> => {
  const current = await signedIn();
  return current.mutate(() => ({ patch: current.update(change).patch }));
};

export async function state(): Promise<Bootstrap> {
  const current = await signedIn();
  await current.pull();
  return { instance: String(instance), rev: current.seq, data: current.data, sync: current.sync(), maxUploadMb: MAX_UPLOAD_MB };
}

export const pull = async (): Promise<void> => (await signedIn()).pull();

export const changeSettings = async (change: Partial<Settings>) => {
  const current = await signedIn();
  return edit((tx) => void (tx.settings = { ...current.data.settings, ...change }));
};
export const sample = async (add: boolean) => {
  const current = await signedIn();
  return current.mutate(() => ({ patch: add ? loadSample(current) : removeSample(current) }));
};

// ------------------------------------------------------------------ files

export async function attach(projectId: string, file: File, onProgress: (fraction: number) => void) {
  (await signedIn()).requireProject(projectId);
  const id = newId.attachment();
  await files.upload(projectId, id, file.name, file, onProgress);
  try {
    const { patch } = await edit((tx) => {
      tx.project(projectId).attachments.push({ id, name: file.name.slice(0, 200), fileName: id, size: file.size, addedAt: tx.now });
    });
    return { patch, id };
  } catch (error) {
    // The project was deleted while the file was on its way.
    await files.remove(projectId, [{ id }]).catch(() => {});
    throw error;
  }
}

export const renameFile = (projectId: string, id: string, name: string) =>
  edit((tx) => {
    const target = tx.project(projectId).attachments.find((item) => item.id === id);
    if (!target) throw notFound('file');
    target.name = name.trim().slice(0, 200) || target.name;
  });

export async function deleteFile(projectId: string, id: string) {
  const done = await edit((tx) => {
    const project = tx.project(projectId);
    project.attachments = project.attachments.filter((item) => item.id !== id);
    const without = (ids: string[]) => ids.filter((item) => item !== id);
    for (const task of project.tasks) {
      task.attachmentIds = without(task.attachmentIds);
      for (const subtask of task.subtasks) subtask.attachmentIds = without(subtask.attachmentIds);
    }
  });
  await files.remove(projectId, [{ id }]).catch(() => {});
  return done;
}

export async function deleteProject(id: string): Promise<{ patch: Patch }> {
  const { attachments } = (await signedIn()).requireProject(id);
  const done = (await call('DELETE', `/projects/${id}`)) as { patch: Patch };
  await files.remove(id, attachments).catch(() => {});
  return done;
}

// ------------------------------------------------------------------ backups

export async function makeBackup(): Promise<{ blob: Blob; missing: string[] }> {
  const current = await signedIn();
  await current.pull();
  const data: AppData = current.data;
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
  const { snapshot, files: contents } = await openBackup(file);
  const { thoughts } = snapshot.state;
  const { projects } = snapshot;
  await signedIn();
  for (const project of projects) {
    const present = project.attachments.length > 0 ? await files.list(project.id) : new Set<string>();
    for (const { id, name } of project.attachments) {
      if (present.has(id)) continue;
      const bytes = contents.get(fileEntry(project.id, id))! as Uint8Array<ArrayBuffer>;
      await files.upload(project.id, id, name, new Blob([bytes]));
    }
  }
  const done = await edit((tx) => {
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
