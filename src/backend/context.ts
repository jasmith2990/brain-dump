import type { Store } from './store.ts';

export interface AppContext {
  requireStore(): Store;
}
