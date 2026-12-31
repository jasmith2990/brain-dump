import { createClient } from '@supabase/supabase-js';
import { supabaseRemote } from '../src/backend/remote.ts';
import { projectRoutes } from '../src/backend/routes/projects.ts';
import { thoughtRoutes } from '../src/backend/routes/thoughts.ts';
import { Store } from '../src/backend/store.ts';
import type { Patch } from '../shared/types.ts';
import { EMAIL, type Fake } from './fake-supabase.ts';

/** One device: its own sign-in and its own copy of the data. */
export async function device(fake: Fake, signIn = true, { email = EMAIL, password = 'correct horse battery', space, by }: { email?: string; password?: string; space?: string; by?: string } = {}) {
  const client = createClient(fake.url, 'key', { auth: { persistSession: false, autoRefreshToken: false } });
  if (signIn) await client.auth.signInWithPassword({ email, password });
  const patches: Patch[] = [];
  const store = new Store(supabaseRemote(client, space), { patch: (patch) => patches.push(patch), sync: () => {} }, { space, by });
  const ctx = { requireStore: () => store };
  const [thoughts, projects] = [thoughtRoutes(ctx), projectRoutes(ctx)];
  const call = (method: string, path: string, body?: unknown): Promise<any> =>
    store.mutate(() => (path.startsWith('/thoughts') ? thoughts.handle(method, path.slice(9), body) : projects.handle(method, path.slice(9), body)));
  return { store, call, patches, client };
}

export const texts = (store: Store) => store.data.thoughts.map((thought) => thought.text).sort();
