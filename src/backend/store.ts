import { PERSONAL } from '../../shared/constants.ts';
import type { AppData, Patch, Project, Settings, SyncStatus, Thought } from '../../shared/types.ts';
import { AppError, notFound } from './errors.ts';
import { DEFAULT_SETTINGS } from './schema.ts';
import { Tx } from './tx.ts';

export interface Item {
  kind: 'thought' | 'project' | 'settings';
  id: string;
  /** null once deleted. */
  data: unknown;
}
/** Where the data really lives. */
export interface Remote {
  /** Everything that changed after `known`, and the revision that brings us to. */
  pull(known: number): Promise<{ rev: number; items: Item[]; savedAt: string | null }>;
  /** Saves all or nothing. null means another device saved first. */
  save(rev: number, items: Item[]): Promise<number | null>;
}
export interface Listener {
  patch(patch: Patch): void;
  sync(sync: SyncStatus): void;
}

const ATTEMPTS = 6;

/**
 * The copy of the data this window works on. An edit runs against it, and is saved only if
 * no other device saved meanwhile. If one did, its changes come in first and the edit runs
 * again on top of them, so two devices never overwrite each other.
 */
export class Store {
  private readonly thoughts = new Map<string, Thought>();
  private readonly projects = new Map<string, Project>();
  private settings: Settings = DEFAULT_SETTINGS;
  /** Revision of the data online. */
  private rev = 0;
  /** Counts the patches handed to this window. */
  seq = 0;
  private lastSavedAt: string | null = null;
  private staged: { tx: Tx; patch: Patch } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly remote: Remote;
  private readonly listener: Listener;
  private readonly now: () => Date;
  private readonly space: string;
  private readonly by: string | null;

  constructor(remote: Remote, listener: Listener, { now = () => new Date(), space = PERSONAL, by = null as string | null } = {}) {
    this.space = space;
    this.by = by;
    this.remote = remote;
    this.listener = listener;
    this.now = now;
  }

  get data(): AppData {
    return { thoughts: [...this.thoughts.values()], projects: [...this.projects.values()], settings: this.settings };
  }

  sync(phase: SyncStatus['phase'] = 'saved'): SyncStatus {
    return { phase, lastSavedAt: this.lastSavedAt };
  }

  requireProject(id: string): Project {
    const project = this.projects.get(id);
    if (!project) throw notFound('project');
    return project;
  }

  /** Prepares one batch of edits. mutate() saves it. */
  update<T>(edit: (tx: Tx) => T): { result: T; patch: Patch } {
    const tx = new Tx({ thought: (id) => this.thoughts.get(id), project: (id) => this.projects.get(id) }, this.now().toISOString(), this.by);
    const result = edit(tx);
    const patch: Patch = { space: this.space, rev: this.seq, thoughts: [], projects: [], removedThoughts: [], removedProjects: [], settings: tx.settings };
    for (const [id, draft] of tx.thoughts) {
      if (draft) patch.thoughts.push(draft);
      else if (this.thoughts.has(id)) patch.removedThoughts.push(id);
    }
    for (const [id, draft] of tx.projects) {
      if (draft) patch.projects.push(draft);
      else if (this.projects.has(id)) patch.removedProjects.push(id);
    }
    this.staged = { tx, patch };
    return { result, patch };
  }

  /** Runs `work`, which may call update() once, and resolves when its edits are saved online. */
  mutate<T>(work: () => T | Promise<T>): Promise<T> {
    return this.exclusive(async () => {
      try {
        for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
          this.staged = null;
          const answer = await work();
          const items = this.stagedItems();
          if (items.length === 0) return answer;
          this.listener.sync(this.sync('saving'));
          const rev = await this.remote.save(this.rev, items);
          if (rev !== null) {
            this.rev = rev;
            this.lastSavedAt = this.now().toISOString();
            this.apply(this.staged!.patch);
            return answer;
          }
          await this.pullNow();
        }
        throw new AppError(409, 'busy', 'Another device keeps saving at the same time. Try that again.');
      } finally {
        this.staged = null;
        this.listener.sync(this.sync());
      }
    });
  }

  /** Brings in what other devices changed. */
  pull(): Promise<void> {
    return this.exclusive(() => this.pullNow());
  }

  private stagedItems(): Item[] {
    if (!this.staged) return [];
    const { thoughts, projects, removedThoughts, removedProjects, settings } = this.staged.patch;
    return [
      ...thoughts.map((data) => ({ kind: 'thought' as const, id: data.id, data })),
      ...removedThoughts.map((id) => ({ kind: 'thought' as const, id, data: null })),
      ...projects.map((data) => ({ kind: 'project' as const, id: data.id, data })),
      ...removedProjects.map((id) => ({ kind: 'project' as const, id, data: null })),
      ...(settings ? [{ kind: 'settings' as const, id: 'settings', data: settings }] : []),
    ];
  }

  private async pullNow(): Promise<void> {
    const { rev, items, savedAt } = await this.remote.pull(this.rev);
    this.rev = rev;
    if (savedAt && savedAt > (this.lastSavedAt ?? '')) this.lastSavedAt = savedAt;
    if (items.length === 0) return;
    const patch: Patch = { space: this.space, rev: this.seq, thoughts: [], projects: [], removedThoughts: [], removedProjects: [], settings: null };
    for (const { kind, id, data } of items) {
      if (kind === 'settings') patch.settings = { ...DEFAULT_SETTINGS, ...(data as Settings | null) };
      else if (kind === 'thought') data ? patch.thoughts.push(data as Thought) : patch.removedThoughts.push(id);
      else data ? patch.projects.push(data as Project) : patch.removedProjects.push(id);
    }
    this.apply(patch);
    this.listener.patch(patch);
    this.listener.sync(this.sync());
  }

  private apply(patch: Patch): void {
    for (const thought of patch.thoughts) this.thoughts.set(thought.id, thought);
    for (const project of patch.projects) this.projects.set(project.id, project);
    for (const id of patch.removedThoughts) this.thoughts.delete(id);
    for (const id of patch.removedProjects) this.projects.delete(id);
    if (patch.settings) this.settings = patch.settings;
    patch.rev = ++this.seq;
  }

  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.catch(() => {});
    return result;
  }
}
