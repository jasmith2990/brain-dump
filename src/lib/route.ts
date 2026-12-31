import { useSyncExternalStore } from 'react';

/**
 * Pages live behind the # of the address, filters included: "#/inbox?tag=garage". The app
 * then works from any folder of any website, and even as a single file opened from disk.
 */
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  if (listeners.size === 0) window.addEventListener('hashchange', changed);
  if (listeners.size === 0) window.addEventListener('popstate', changed);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener('hashchange', changed);
    window.removeEventListener('popstate', changed);
  };
};

function split(): [path: string, search: string] {
  const [path = '', ...rest] = window.location.hash.replace(/^#/, '').split('?');
  return [path.startsWith('/') ? path : `/${path}`, rest.join('?')];
}
const path = () => split()[0];
const search = () => split()[1];

/** Takes "/inbox", "/projects?new=1", or "?tag=garage" for the page already open. */
export function navigate(to: string, { replace = false, state = null }: { replace?: boolean; state?: unknown } = {}): void {
  const target = (to.startsWith('?') ? path() + to : to).replace(/\?$/, '');
  window.history[replace ? 'replaceState' : 'pushState'](state, '', `#${target}`);
  changed();
}

export const useHashPath = (): [string, typeof navigate] => [useSyncExternalStore(subscribe, path), navigate];
useHashPath.hrefs = (href: string) => `#${href}`;
export const useHashSearch = (): string => useSyncExternalStore(subscribe, search);
