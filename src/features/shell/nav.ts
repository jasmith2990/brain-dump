import { Brain, FolderKanban, History, Inbox } from 'lucide-react';
import { useMemo } from 'react';
import { isWaiting, reviewReason } from '../../../shared/thoughts.ts';
import { useNow } from '../../lib/hooks.ts';
import { useThoughts } from '../../lib/store.ts';

export const PAGES = [
  { path: '/', label: 'Home', icon: Brain, key: 'h' },
  { path: '/inbox', label: 'Inbox', icon: Inbox, key: 'i' },
  { path: '/review', label: 'Review', icon: History, key: 'r' },
  { path: '/projects', label: 'Projects', icon: FolderKanban, key: 'p' },
] as const;

export const isActive = (path: string, location: string) =>
  path === '/' ? location === '/' : location === path || location.startsWith(`${path}/`);

/** How many thoughts wait in the inbox, and how many of those need a second look. */
export function useCounts(): Record<string, number> {
  const thoughts = useThoughts();
  const now = useNow();
  return useMemo(
    () => ({
      '/inbox': thoughts.filter((thought) => isWaiting(thought, now)).length,
      '/review': thoughts.filter((thought) => reviewReason(thought, now)).length,
    }),
    [thoughts, now],
  );
}
