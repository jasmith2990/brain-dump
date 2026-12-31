import type { Project, Settings, Thought } from '../../shared/types.ts';
import { notFound } from './errors.ts';

/**
 * One batch of edits. Entries are copied before they are handed out and only applied
 * when the whole batch succeeds, so an error halfway leaves nothing half-done.
 */
export class Tx {
  readonly now: string;
  readonly thoughts = new Map<string, Thought | null>();
  readonly projects = new Map<string, Project | null>();
  settings: Settings | null = null;
  /** Set in a shared space: goes on whatever this batch adds. */
  readonly by: string | null;
  private readonly source: { thought(id: string): Thought | undefined; project(id: string): Project | undefined };

  constructor(source: Tx['source'], now: string, by: string | null = null) {
    this.by = by;
    this.source = source;
    this.now = now;
  }

  private take<T extends { updatedAt: string }>(
    drafts: Map<string, T | null>,
    id: string,
    find: (id: string) => T | undefined,
  ): T | null {
    const draft = drafts.get(id);
    if (draft !== undefined) return draft;
    const current = find(id);
    if (!current) return null;
    const copy = structuredClone(current);
    copy.updatedAt = this.now;
    drafts.set(id, copy);
    return copy;
  }

  /** Editable copy of a thought. */
  thought(id: string): Thought {
    const draft = this.take(this.thoughts, id, this.source.thought);
    if (!draft) throw notFound('thought');
    return draft;
  }

  /** Editable copy of a project. */
  project(id: string): Project {
    const draft = this.take(this.projects, id, this.source.project);
    if (!draft) throw notFound('project');
    return draft;
  }

  hasThought(id: string): boolean {
    const draft = this.thoughts.get(id);
    return draft === undefined ? this.source.thought(id) !== undefined : draft !== null;
  }

  hasProject(id: string): boolean {
    const draft = this.projects.get(id);
    return draft === undefined ? this.source.project(id) !== undefined : draft !== null;
  }

  putThought(thought: Thought): void {
    this.thoughts.set(thought.id, thought);
  }

  putProject(project: Project): void {
    this.projects.set(project.id, project);
  }

  removeThought(id: string): void {
    if (!this.hasThought(id)) throw notFound('thought');
    this.thoughts.set(id, null);
  }

  removeProject(id: string): void {
    if (!this.hasProject(id)) throw notFound('project');
    this.projects.set(id, null);
  }
}
