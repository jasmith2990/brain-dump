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

const noAccess = () => new AppError(403, 'no_access', 'You are no longer in that shared space.');

/** Personal notes, or those of a shared space. The database decides who gets to see either. */
export function supabaseRemote(client: SupabaseClient, space?: string): Remote {
  const [heads, rows] = space ? ['space_heads', 'space_items'] : ['brain_heads', 'brain_items'];
  const refused = (error: { message: string; code?: string }, status: number | undefined) =>
    space && error.code === '42501' && status !== 401 ? noAccess() : explain(error, status);
  const head = async (): Promise<number> => {
    const all = client.from(heads!).select('rev');
    const { data, error, status } = await (space ? all.eq('space_id', space) : all).maybeSingle();
    if (error) throw refused(error, status);
    return (data as { rev: number } | null)?.rev ?? 0;
  };
  return {
    async pull(known) {
      let rev = await head();
      // It was there before, so someone took this account off the list.
      if (space && rev === 0 && known > 0) throw noAccess();
      for (;;) {
        const items: Item[] = [];
        let savedAt: string | null = null;
        // An answer holds a limited number of rows, so a long list comes in pages.
        for (let from = 0; rev > known; from += PAGE) {
          const all = client.from(rows!).select('kind, id, data, updated_at');
          const { data, error, status } = await (space ? all.eq('space_id', space) : all)
            .gt('rev', known)
            .order('rev')
            .order('kind')
            .order('id')
            .range(from, from + PAGE - 1);
          if (error) throw refused(error, status);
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
      const { data, error, status } = await (space
        ? client.rpc('save_space_items', { space, base_rev: rev, changes: items })
        : client.rpc('save_items', { base_rev: rev, changes: items }));
      if (error) throw refused(error, status);
      return data as number | null;
    },
  };
}
