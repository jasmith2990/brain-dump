import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from './errors.ts';
import type { Item, Remote } from './store.ts';

const PAGE = 500;

export const unreachable = () =>
  new AppError(0, 'offline', 'Your notes cannot be reached. Check your internet connection. If that works, Supabase may have paused the project after a quiet week: resume it at supabase.com.');

/** Turns whatever went wrong with a request into something a person can act on. */
export function explain(error: { message: string; code?: string }, status: number | undefined): AppError {
  if (status === 401 || error.code === 'PGRST301' || error.code === 'PGRST303') return new AppError(401, 'signed_out', 'Sign in again to go on.');
  if (!status || status === 540 || status >= 502) return unreachable();
  return new AppError(status, 'refused', `Supabase refused that: ${error.message}`);
}

export function supabaseRemote(client: SupabaseClient): Remote {
  const head = async (): Promise<number> => {
    const { data, error, status } = await client.from('brain_heads').select('rev').maybeSingle();
    if (error) throw explain(error, status);
    return (data as { rev: number } | null)?.rev ?? 0;
  };
  return {
    async pull(known) {
      let rev = await head();
      for (;;) {
        const items: Item[] = [];
        let savedAt: string | null = null;
        // An answer holds a limited number of rows, so a long list comes in pages.
        for (let from = 0; rev > known; from += PAGE) {
          const { data, error, status } = await client
            .from('brain_items')
            .select('kind, id, data, updated_at')
            .gt('rev', known)
            .order('rev')
            .order('kind')
            .order('id')
            .range(from, from + PAGE - 1);
          if (error) throw explain(error, status);
          for (const { kind, id, data: value, updated_at } of data) {
            items.push({ kind, id, data: value });
            const at = new Date(updated_at as string).toISOString();
            if (!savedAt || at > savedAt) savedAt = at;
          }
          if (data.length < PAGE) break;
        }
        // Something saved while the pages came in may have moved between them.
        const after = rev > known ? await head() : rev;
        if (after === rev) return { rev, items, savedAt };
        rev = after;
      }
    },
    async save(rev, items) {
      const { data, error, status } = await client.rpc('save_items', { base_rev: rev, changes: items });
      if (error) throw explain(error, status);
      return data as number | null;
    },
  };
}
