import { describe, expect, it } from 'vitest';
import { normalizeTag, parseCapture } from '../shared/capture.ts';
import { daysUntil, isDay } from '../shared/dates.ts';
import { isSafeId, newId, slugify } from '../shared/ids.ts';
import {
  arrangeSubtasks,
  countSubtasks,
  moveTask,
  normalizeSubtasks,
  projectProgress,
  setSubtaskDone,
  toPercent,
} from '../shared/progress.ts';
import { detailsOf, reviewReason, titleOf } from '../shared/thoughts.ts';
import type { Phase, Subtask, Task, Thought } from '../shared/types.ts';

const sub = (id: string, depth = 0, done = false): Subtask => ({
  id, depth, done, title: id, notes: '', attachmentIds: [],
});
const task = (id: string, phaseId: string, subtasks: Subtask[] = []): Task => ({
  id, phaseId, subtasks, title: id, notes: '', importance: null, dueDate: null, tags: [], attachmentIds: [],
  sourceThoughtId: null, createdAt: '', updatedAt: '', completedAt: null,
});
const phases: Phase[] = [
  { id: 'backlog', name: 'Backlog', isDone: false },
  { id: 'doing', name: 'Doing', isDone: false },
  { id: 'done', name: 'Done', isDone: true },
];

describe('quick capture parsing', () => {
  it.each([
    ['Fix the gate motor #garage #electrical', 'Fix the gate motor', ['garage', 'electrical'], null],
    ['look into #python packaging', 'look into python packaging', ['python'], null],
    ['call the bank !high', 'call the bank', [], 'high'],
    ['!1 replace smoke alarm #house', 'replace smoke alarm', ['house'], 'critical'],
    ['reprint bracket #3dprint', 'reprint bracket', ['3dprint'], null],
    ['learn C# properly', 'learn C# properly', [], null],
    ['check #3 cylinder', 'check #3 cylinder', [], null],
    ['paint it #ff8800', 'paint it #ff8800', [], null],
    ['see example.com/#top', 'see example.com/#top', [], null],
    ['# Heading stays', '# Heading stays', [], null],
    ['wow! great', 'wow! great', [], null],
    ['#idea', 'idea', ['idea'], null],
  ])('%s', (raw, text, tags, importance) => {
    expect(parseCapture(raw)).toEqual({ text, tags, importance });
  });

  it('handles tags on several lines and keeps the line breaks', () => {
    expect(parseCapture('Fix dyno #car\n  - new belt #Parts #car')).toEqual({
      text: 'Fix dyno\n  - new belt', tags: ['car', 'parts'], importance: null,
    });
  });

  it('leaves untagged multi-line text exactly as typed', () => {
    const text = 'Script:\n\n    indented   code\n\tand tabs';
    expect(parseCapture(text).text).toBe(text);
  });

  it('cleans up tags typed by hand', () => {
    expect(normalizeTag('  ##Home Lab! ')).toBe('home-lab');
  });
});

describe('titles and details', () => {
  it('splits on the first non-empty line', () => {
    expect(titleOf('\n  Title \n\nmore\nstuff')).toBe('Title');
    expect(detailsOf('\n  Title \n\nmore\nstuff')).toBe('more\nstuff');
  });
  it('does not lose the end of one very long line', () => {
    const long = 'x'.repeat(400);
    expect(titleOf(long)).toHaveLength(300);
    expect(detailsOf(long)).toBe(long);
  });
});

describe('daily review', () => {
  const now = Date.parse('2026-06-15T12:00:00Z');
  const thought = (over: Partial<Thought>): Thought => ({
    id: 't-abc', text: 'x', importance: null, tags: [], status: 'inbox', snoozedUntil: null, reviewedAt: null,
    promotedTo: null, createdAt: '2026-06-14T12:00:00Z', updatedAt: '2026-06-14T12:00:00Z', ...over,
  });

  it('surfaces a thought only after more than 7 days', () => {
    expect(reviewReason(thought({ createdAt: '2026-06-08T12:00:00Z' }), now)).toBeNull();
    expect(reviewReason(thought({ createdAt: '2026-06-08T11:59:59Z' }), now)).toBe('stale');
  });
  it('resets the clock when a thought is kept', () => {
    expect(reviewReason(thought({ createdAt: '2026-05-01T00:00:00Z', reviewedAt: '2026-06-14T00:00:00Z' }), now)).toBeNull();
  });
  it('brings back a thought whose snooze ended, and hides one still snoozed', () => {
    expect(reviewReason(thought({ snoozedUntil: '2026-06-15T08:00:00Z' }), now)).toBe('woke');
    expect(reviewReason(thought({ createdAt: '2026-01-01T00:00:00Z', snoozedUntil: '2026-06-16T08:00:00Z' }), now)).toBeNull();
  });
  it('ignores archived thoughts', () => {
    expect(reviewReason(thought({ createdAt: '2026-01-01T00:00:00Z', status: 'archived' }), now)).toBeNull();
  });
});

describe('subtasks', () => {
  it('clamps impossible nesting', () => {
    expect(normalizeSubtasks([sub('a', 2), sub('b', 2), sub('c', 9)]).map((s) => s.depth)).toEqual([0, 1, 2]);
  });
  it('counts leaves only', () => {
    expect(countSubtasks([sub('a'), sub('b', 1, true), sub('c', 1), sub('d', 0, true)])).toEqual({ done: 2, total: 3 });
  });
  it('checks children with their parent, and the parent with its last child', () => {
    const list = [sub('a'), sub('b', 1), sub('c', 1), sub('d')];
    expect(setSubtaskDone(list, 'a', true).map((s) => s.done)).toEqual([true, true, true, false]);
    const one = setSubtaskDone(list, 'b', true);
    expect(one.map((s) => s.done)).toEqual([false, true, false, false]);
    const both = setSubtaskDone(one, 'c', true);
    expect(both.map((s) => s.done)).toEqual([true, true, true, false]);
    expect(setSubtaskDone(both, 'c', false).map((s) => s.done)).toEqual([false, true, false, false]);
  });
  it('keeps subtasks the new order does not mention', () => {
    const next = arrangeSubtasks([sub('a'), sub('b'), sub('new')], [{ id: 'b', depth: 0 }, { id: 'a', depth: 1 }]);
    expect(next.map((s) => [s.id, s.depth])).toEqual([['b', 0], ['a', 1], ['new', 0]]);
  });
});

describe('progress', () => {
  it('averages tasks: done phase counts in full, others by checked subtasks', () => {
    const tasks = [
      task('a', 'done', [sub('x')]),
      task('b', 'doing', [sub('x', 0, true), sub('y')]),
      task('c', 'backlog'),
    ];
    const progress = projectProgress({ phases, tasks });
    expect(progress.percent).toBe(50);
    expect(progress.doneTasks).toBe(1);
    expect(progress.phases.map((p) => [p.tasks, p.percent])).toEqual([[1, 0], [1, 50], [1, 100]]);
  });
  it('never rounds up to 100 or down to 0', () => {
    expect(toPercent(0.999)).toBe(99);
    expect(toPercent(0.001)).toBe(1);
    expect(projectProgress({ phases, tasks: [] }).percent).toBe(0);
  });
  it('moves a task to an exact slot in another phase', () => {
    const tasks = [task('a', 'backlog'), task('b', 'doing'), task('c', 'doing'), task('d', 'backlog')];
    const moved = moveTask(tasks, 'a', 'doing', 1);
    expect(moved.filter((t) => t.phaseId === 'doing').map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(moveTask(tasks, 'a', 'doing', 99).filter((t) => t.phaseId === 'doing').map((t) => t.id)).toEqual(['b', 'c', 'a']);
    expect(moveTask(tasks, 'd', 'backlog', 0).filter((t) => t.phaseId === 'backlog').map((t) => t.id)).toEqual(['d', 'a']);
  });
});

describe('ids', () => {
  it('makes folder-safe project ids from any name', () => {
    expect(slugify('Garage Network — Überhaul!')).toBe('garage-network-uberhaul');
    for (const name of ['Garage', '日本語', '../../etc', 'CON', 'a'.repeat(200), '---']) {
      expect(isSafeId(newId.project(name))).toBe(true);
    }
  });
  it.each(['', 'a', '..', '../x', 'a/b', 'a\\b', 'A-Upper', 'has.dot', 'a'.repeat(80), '-lead', 'trail-', null, 5])(
    'rejects %j', (value) => expect(isSafeId(value)).toBe(false),
  );
});

describe('due dates', () => {
  it('validates real calendar days', () => {
    expect(isDay('2026-02-28')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('soon')).toBe(false);
  });
  it('counts whole days', () => {
    const today = new Date(2026, 11, 31, 23, 59);
    expect(daysUntil('2027-01-01', today)).toBe(1);
    expect(daysUntil('2026-12-31', today)).toBe(0);
    expect(daysUntil('2026-12-29', today)).toBe(-2);
  });
});
