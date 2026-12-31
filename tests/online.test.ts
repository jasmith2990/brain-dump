import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileEntry, openBackup, packBackup, snapshotText } from '../src/backend/backup.ts';
import { supabaseRemote } from '../src/backend/remote.ts';
import { projectRoutes } from '../src/backend/routes/projects.ts';
import { thoughtRoutes } from '../src/backend/routes/thoughts.ts';
import { loadSample, removeSample } from '../src/backend/sample.ts';
import { Store } from '../src/backend/store.ts';
import type { Patch } from '../shared/types.ts';
import { EMAIL, type Fake, startFake } from './fake-supabase.ts';

let fake: Fake;
beforeEach(async () => void (fake = await startFake()));
afterEach(() => fake.close());

/** One device: its own sign-in and its own copy of the data. */
async function device(signIn = true) {
  const client = createClient(fake.url, 'key', { auth: { persistSession: false, autoRefreshToken: false } });
  if (signIn) await client.auth.signInWithPassword({ email: EMAIL, password: 'correct horse battery' });
  const patches: Patch[] = [];
  const store = new Store(supabaseRemote(client), { patch: (patch) => patches.push(patch), sync: () => {} });
  const ctx = { requireStore: () => store };
  const [thoughts, projects] = [thoughtRoutes(ctx), projectRoutes(ctx)];
  const call = (method: string, path: string, body?: unknown): Promise<any> =>
    store.mutate(() => (path.startsWith('/thoughts') ? thoughts.handle(method, path.slice(9), body) : projects.handle(method, path.slice(9), body)));
  return { store, call, patches };
}
const texts = (store: Store) => store.data.thoughts.map((thought) => thought.text).sort();

describe('saving online', () => {
  it('keeps thoughts, projects and settings for the next visit', async () => {
    const a = await device();
    const { id } = await a.call('POST', '/thoughts', { text: 'Fix the gate #garden', importance: 'high', tags: ['Garden'] });
    const { projectId } = await a.call('POST', '/thoughts/promote', { ids: [id], target: { kind: 'new', name: 'Garden' } });
    await a.store.mutate(() => a.store.update((tx) => void (tx.settings = { ...a.store.data.settings, theme: 'light' })));
    const b = await device();
    await b.store.pull();
    expect(b.store.data.thoughts).toMatchObject([{ id, importance: 'high', tags: ['garden'], status: 'promoted' }]);
    expect(b.store.requireProject(projectId).tasks).toMatchObject([{ title: 'Fix the gate #garden', sourceThoughtId: id }]);
    expect(b.store.data.settings.theme).toBe('light');
  });

  it('keeps the edits of two devices that work at the same time', async () => {
    const [a, b] = [await device(), await device()];
    const { id } = await a.call('POST', '/projects', { name: 'Shared' });
    await b.store.pull();
    await Promise.all([
      ...[1, 2, 3, 4].map((n) => a.call('POST', `/projects/${id}/tasks`, { title: `a${n}` })),
      ...[1, 2, 3, 4].map((n) => b.call('POST', `/projects/${id}/tasks`, { title: `b${n}` })),
      a.call('POST', '/thoughts', { text: 'from a' }),
      b.call('POST', '/thoughts', { text: 'from b' }),
    ]);
    await Promise.all([a.store.pull(), b.store.pull()]);
    const titles = (store: Store) => store.requireProject(id).tasks.map((task) => task.title);
    expect([...titles(a.store)].sort()).toEqual(['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4']);
    expect(titles(b.store)).toEqual(titles(a.store));
    expect(texts(a.store)).toEqual(['from a', 'from b']);
    expect(texts(b.store)).toEqual(['from a', 'from b']);
  });

  it('brings deletions to other devices and wipes the content', async () => {
    const [a, b] = [await device(), await device()];
    const { id } = await a.call('POST', '/thoughts', { text: 'secret' });
    await b.store.pull();
    await a.call('POST', '/thoughts/delete', { ids: [id] });
    await b.store.pull();
    expect(b.store.data.thoughts).toEqual([]);
    expect(b.patches.at(-1)?.removedThoughts).toEqual([id]);
    expect((await fake.db.query('select data from public.brain_items')).rows).toEqual([{ data: null }]);
  });

  it('does not save a thought twice when the first answer got lost', async () => {
    const a = await device();
    const thought = { id: 't-abcdefghjk', text: 'once' };
    fake.loseNextAnswer = true;
    await expect(a.call('POST', '/thoughts', thought)).rejects.toMatchObject({ status: 0 });
    await a.call('POST', '/thoughts', thought);
    expect(texts(a.store)).toEqual(['once']);
    const b = await device();
    await b.store.pull();
    expect(texts(b.store)).toEqual(['once']);
  });

  it('changes nothing when offline or refused, and recovers', async () => {
    const a = await device();
    const { id } = await a.call('POST', '/thoughts', { text: 'before' });
    fake.down = true;
    await expect(a.call('PATCH', '/thoughts', { ids: [id], text: 'after' })).rejects.toMatchObject({ status: 0, code: 'offline' });
    fake.down = false;
    expect(texts(a.store)).toEqual(['before']);
    await expect(a.call('POST', '/thoughts', { text: '  ' })).rejects.toMatchObject({ status: 400 });
    await expect(a.call('POST', '/projects/nope/tasks', { title: 'x' })).rejects.toMatchObject({ status: 404 });
    await a.call('PATCH', '/thoughts', { ids: [id], text: 'after' });
    expect(texts(a.store)).toEqual(['after']);
  });

  it('loads long lists page by page', async () => {
    const a = await device();
    await a.store.mutate(() =>
      a.store.update((tx) => {
        for (let n = 0; n < 1234; n++) {
          const id = `t-many${String(n).padStart(6, '0')}`;
          tx.putThought({ id, text: `n${n}`, importance: null, tags: [], status: 'inbox', snoozedUntil: null, reviewedAt: null, promotedTo: null, createdAt: tx.now, updatedAt: tx.now });
        }
      }),
    );
    const b = await device();
    await b.store.pull();
    expect(new Set(texts(b.store)).size).toBe(1234);
  });

  it('adds and removes the samples', async () => {
    const a = await device();
    await a.call('POST', '/thoughts', { text: 'mine' });
    await a.store.mutate(() => loadSample(a.store));
    expect(a.store.data.projects).toHaveLength(2);
    await a.store.mutate(() => removeSample(a.store));
    expect(texts(a.store)).toEqual(['mine']);
    expect(a.store.data.projects).toEqual([]);
  });
});

describe('who can see what', () => {
  const stranger = '00000000-0000-4000-8000-000000000001';

  it('shows nothing to someone who is not signed in', async () => {
    await (await device()).call('POST', '/thoughts', { text: 'private' });
    for (const sql of ['select * from public.brain_items', 'select * from public.brain_heads', "select public.save_items(0, '[]')"]) {
      await expect(fake.as(null, sql)).rejects.toThrow(/permission denied/);
    }
    const outside = await device(false);
    await expect(outside.store.pull()).rejects.toThrow();
    await expect(outside.call('POST', '/thoughts', { text: 'spam' })).rejects.toThrow();
  });

  it('shows nothing to another account, and lets it change nothing', async () => {
    await (await device()).call('POST', '/thoughts', { text: 'private' });
    await fake.db.exec("insert into storage.objects values ('files', '" + fake.userId + "/p/a')");
    expect(await fake.as(stranger, 'select * from public.brain_items')).toEqual([]);
    expect(await fake.as(stranger, 'select * from public.brain_heads')).toEqual([]);
    expect(await fake.as(stranger, "update public.brain_items set data = '{}' returning id")).toEqual([]);
    expect(await fake.as(stranger, 'select * from storage.objects')).toEqual([]);
    expect(await fake.as(stranger, 'delete from storage.objects returning name')).toEqual([]);
    await expect(fake.as(stranger, 'insert into public.brain_items (user_id, kind, id, rev) values ($1, $2, $3, 1)', [fake.userId, 'thought', 'x'])).rejects.toThrow(/row-level security/);
    await expect(fake.as(stranger, "insert into storage.objects values ('files', $1)", [`${fake.userId}/p/b`])).rejects.toThrow(/row-level security/);
    await expect(fake.as(stranger, 'delete from public.brain_items')).rejects.toThrow(/permission denied/);
  });

  it('refuses a second account', async () => {
    await expect(fake.db.query("insert into auth.users (email) values ('someone@else.com')")).rejects.toThrow(/already has its owner/);
  });
});

describe('backups', () => {
  it('come back complete, files included', async () => {
    const a = await device();
    const { id } = await a.call('POST', '/projects', { name: 'Shed' });
    await a.call('POST', '/thoughts', { text: 'Ünï 🎉' });
    await a.store.mutate(() => a.store.update((tx) => void tx.project(id).attachments.push({ id: 'att-one', name: 'plan.txt', fileName: 'att-one', size: 3, addedAt: tx.now })));
    const blob = await packBackup(a.store.data, new Map([[fileEntry(id, 'att-one'), new Uint8Array([1, 2, 3])]]), new Date());
    const { snapshot, files } = await openBackup(blob);
    expect(snapshot.projects).toEqual(a.store.data.projects);
    expect(snapshot.state.thoughts).toEqual(a.store.data.thoughts);
    expect(files.get(fileEntry(id, 'att-one'))).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('from the PC version can be read, leaving out files it does not contain', async () => {
    const a = await device();
    const { id } = await a.call('POST', '/projects', { name: 'Shed' });
    await a.store.mutate(() => a.store.update((tx) => void tx.project(id).attachments.push({ id: 'att-one', name: 'plan.txt', fileName: 'att-one', size: 3, addedAt: tx.now })));
    const { snapshot } = await openBackup(new Blob([snapshotText(a.store.data, new Date())]));
    expect(snapshot.projects[0]).toMatchObject({ name: 'Shed', attachments: [] });
  });

  it('that are something else are refused', async () => {
    for (const content of ['hello', '{}', '{"kind":"snapshot"}', 'PK\u0003\u0004broken']) {
      await expect(openBackup(new Blob([content]))).rejects.toMatchObject({ code: 'not_a_backup' });
    }
  });
});
