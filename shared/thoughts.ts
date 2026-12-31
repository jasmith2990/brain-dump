import { IMPORTANCE, LIMITS, STALE_AFTER_DAYS } from './constants.ts';
import type { Importance, Thought } from './types.ts';

const DAY = 86_400_000;

export function titleOf(text: string): string {
  const first = text.split('\n').find((line) => line.trim()) ?? '';
  return first.trim().slice(0, LIMITS.title);
}

/** Everything after the title line. */
export function detailsOf(text: string): string {
  const lines = text.split('\n');
  const index = lines.findIndex((line) => line.trim());
  if (index < 0) return '';
  const first = lines[index]!.trim();
  const rest = lines.slice(index + 1).join('\n').trim();
  // A single enormous line is cut for the title, so keep the full text below it.
  return first.length > LIMITS.title ? [first, rest].filter(Boolean).join('\n\n') : rest;
}

export function isSnoozed(thought: Thought, now: number): boolean {
  return thought.snoozedUntil !== null && Date.parse(thought.snoozedUntil) > now;
}

/** Waiting for a decision right now. */
export function isWaiting(thought: Thought, now: number): boolean {
  return thought.status === 'inbox' && !isSnoozed(thought, now);
}

export function ageInDays(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(iso)) / DAY));
}

export type ReviewReason = 'stale' | 'woke';

/**
 * Why a thought belongs in Daily Review, or null if it does not.
 * "woke": its snooze ran out and nobody has looked at it since.
 * "stale": it has sat untouched for more than STALE_AFTER_DAYS.
 */
export function reviewReason(thought: Thought, now: number): ReviewReason | null {
  if (!isWaiting(thought, now)) return null;
  const reviewed = thought.reviewedAt ? Date.parse(thought.reviewedAt) : 0;
  if (thought.snoozedUntil && Date.parse(thought.snoozedUntil) > reviewed) return 'woke';
  const restingSince = Math.max(Date.parse(thought.createdAt), reviewed);
  return now - restingSince > STALE_AFTER_DAYS * DAY ? 'stale' : null;
}

/** Sorts critical first and anything without a level last. */
export function importanceRank(importance: Importance | null): number {
  return importance === null ? IMPORTANCE.length : IMPORTANCE.indexOf(importance);
}
