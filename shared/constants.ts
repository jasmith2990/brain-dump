import type { Importance, Phase } from './types.ts';

export const APP_NAME = 'Brain Dump';
export const TAGLINE = 'Powered by Jake — Thought Engine & Project Lab';

/** Ordered from most to least pressing. Index + 1 is the triage key. */
export const IMPORTANCE = ['critical', 'high', 'medium', 'low', 'someday'] as const;

export const IMPORTANCE_LABEL: Record<Importance, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  someday: 'Someday',
};

/** Thoughts left in the dump longer than this show up in Daily Review. */
export const STALE_AFTER_DAYS = 7;

export const MAX_SUBTASK_DEPTH = 2;

export const DEFAULT_PHASES: readonly Omit<Phase, 'id'>[] = [
  { name: 'Backlog', isDone: false },
  { name: 'Planning', isDone: false },
  { name: 'In Progress', isDone: false },
  { name: 'Blocked', isDone: false },
  { name: 'Done', isDone: true },
];

export const LIMITS = {
  thoughtText: 20_000,
  title: 300,
  notes: 100_000,
  tag: 32,
  tags: 20,
  phaseName: 40,
  phases: 12,
} as const;

/** Stands for the notes only their owner sees, next to the ids of shared spaces. */
export const PERSONAL = 'personal';
