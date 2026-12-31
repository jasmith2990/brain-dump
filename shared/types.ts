import type { IMPORTANCE } from './constants.ts';

export type Importance = (typeof IMPORTANCE)[number];
export type ThoughtStatus = 'inbox' | 'archived' | 'promoted';

/** One captured thought. The first line of `text` is treated as its title. */
export interface Thought {
  id: string;
  text: string;
  /** null until it has been triaged. */
  importance: Importance | null;
  tags: string[];
  status: ThoughtStatus;
  /** Hidden from the inbox until this moment. */
  snoozedUntil: string | null;
  /** Last time it was looked at in Daily Review and deliberately kept. */
  reviewedAt: string | null;
  /** taskId is null when the thought became the project itself. */
  promotedTo: { projectId: string; taskId: string | null; at: string } | null;
  createdAt: string;
  updatedAt: string;
  /** In a shared space: the name of who added it. */
  by?: string;
  /** Marks removable sample data. */
  sample?: boolean;
}

export interface Phase {
  id: string;
  name: string;
  /** Tasks in this phase count as finished. */
  isDone: boolean;
}

/** Subtasks are a flat, ordered list. `depth` nests an item under the one above it. */
export interface Subtask {
  id: string;
  title: string;
  done: boolean;
  notes: string;
  depth: number;
  attachmentIds: string[];
}

export interface Task {
  id: string;
  phaseId: string;
  title: string;
  notes: string;
  importance: Importance | null;
  /** Calendar day, YYYY-MM-DD. */
  dueDate: string | null;
  tags: string[];
  subtasks: Subtask[];
  attachmentIds: string[];
  sourceThoughtId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  sample?: boolean;
}

export interface LogEntry {
  id: string;
  at: string;
  text: string;
  editedAt: string | null;
  /** In a shared space: the name of who wrote it. */
  by?: string;
  sample?: boolean;
}

export interface Attachment {
  id: string;
  /** Name shown in the app, exactly as uploaded. */
  name: string;
  /** Only the PC version uses this, for the name on disk. */
  fileName: string;
  size: number;
  addedAt: string;
  sample?: boolean;
}

export interface Project {
  id: string;
  name: string;
  notes: string;
  importance: Importance;
  dueDate: string | null;
  status: 'active' | 'archived';
  phases: Phase[];
  /** Order in this array is the order inside each phase. */
  tasks: Task[];
  log: LogEntry[];
  attachments: Attachment[];
  createdAt: string;
  updatedAt: string;
  sample?: boolean;
}

export interface Settings {
  theme: 'dark' | 'light';
  sound: boolean;
  /** How the projects page lists projects. */
  projectsView: 'cards' | 'list';
  /** How a project shows its tasks. */
  workView: 'board' | 'list';
}

export interface AppData {
  thoughts: Thought[];
  projects: Project[];
  settings: Settings;
}

/** What changed in one batch of edits. */
export interface Patch {
  /** Where it happened. */
  space: string;
  rev: number;
  thoughts: Thought[];
  projects: Project[];
  removedThoughts: string[];
  removedProjects: string[];
  settings: Settings | null;
}

export interface SyncStatus {
  phase: 'saved' | 'saving';
  lastSavedAt: string | null;
}

/** Notes shared by several people. */
export interface Space {
  id: string;
  name: string;
  role: 'owner' | 'member';
  /** What the others see this account called. */
  me: string;
}
export interface Person {
  name: string;
  role: Space['role'];
  /** Only the owner sees these. */
  email: string | null;
  /** False while approved but without an account. */
  joined: boolean;
}

/** Everything a freshly opened window needs. */
export interface Bootstrap {
  user: string;
  /** The open one: PERSONAL or the id of a shared space. */
  space: string;
  spaces: Space[];
  instance: string;
  rev: number;
  data: AppData;
  sync: SyncStatus;
  maxUploadMb: number;
}
