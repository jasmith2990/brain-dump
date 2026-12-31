import { MAX_SUBTASK_DEPTH } from './constants.ts';
import type { Phase, Project, Subtask, Task } from './types.ts';

/** A subtask is a parent when the next one is nested deeper. Only leaves count as work. */
export function isParent(subtasks: readonly Subtask[], index: number): boolean {
  const next = subtasks[index + 1];
  return next !== undefined && next.depth > subtasks[index]!.depth;
}

/** Index just past the last descendant of the subtask at `index`. */
export function endOfBranch(subtasks: readonly Subtask[], index: number): number {
  const depth = subtasks[index]!.depth;
  let end = index + 1;
  while (end < subtasks.length && subtasks[end]!.depth > depth) end++;
  return end;
}

/** Fixes impossible nesting and makes every parent reflect its children. */
export function normalizeSubtasks(subtasks: readonly Subtask[]): Subtask[] {
  let previousDepth = -1;
  const list = subtasks.map((subtask) => {
    const depth = Math.max(0, Math.min(subtask.depth, previousDepth + 1, MAX_SUBTASK_DEPTH));
    previousDepth = depth;
    return depth === subtask.depth ? subtask : { ...subtask, depth };
  });
  for (let index = list.length - 1; index >= 0; index--) {
    if (!isParent(list, index)) continue;
    const parent = list[index]!;
    const done = list
      .slice(index + 1, endOfBranch(list, index))
      .filter((child) => child.depth === parent.depth + 1)
      .every((child) => child.done);
    if (done !== parent.done) list[index] = { ...parent, done };
  }
  return list;
}

/** Checking a parent checks everything under it. */
export function setSubtaskDone(subtasks: readonly Subtask[], id: string, done: boolean): Subtask[] {
  const index = subtasks.findIndex((subtask) => subtask.id === id);
  if (index < 0) return [...subtasks];
  const end = endOfBranch(subtasks, index);
  return normalizeSubtasks(
    subtasks.map((subtask, i) => (i >= index && i < end ? { ...subtask, done } : subtask)),
  );
}

export function countSubtasks(subtasks: readonly Subtask[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  subtasks.forEach((subtask, index) => {
    if (isParent(subtasks, index)) return;
    total++;
    if (subtask.done) done++;
  });
  return { done, total };
}

/** Whole percent that only reads 100 when everything is finished, and 0 when nothing is. */
export function toPercent(fraction: number): number {
  if (fraction >= 1) return 100;
  if (fraction <= 0) return 0;
  return Math.min(99, Math.max(1, Math.round(fraction * 100)));
}

/** 0 to 1. A done phase counts in full; otherwise it is the share of checked subtasks. */
export function taskFraction(task: Task, phases: readonly Phase[]): number {
  if (phases.find((phase) => phase.id === task.phaseId)?.isDone) return 1;
  const { done, total } = countSubtasks(task.subtasks);
  return total === 0 ? 0 : done / total;
}

export interface PhaseProgress {
  phase: Phase;
  tasks: number;
  percent: number;
}

export interface ProjectProgress {
  percent: number;
  doneTasks: number;
  totalTasks: number;
  phases: PhaseProgress[];
}

export function projectProgress(project: Pick<Project, 'phases' | 'tasks'>): ProjectProgress {
  const average = (tasks: Task[]) =>
    tasks.length === 0 ? 0 : tasks.reduce((sum, task) => sum + taskFraction(task, project.phases), 0) / tasks.length;
  const doneIds = new Set(project.phases.filter((phase) => phase.isDone).map((phase) => phase.id));
  return {
    percent: toPercent(average(project.tasks)),
    doneTasks: project.tasks.filter((task) => doneIds.has(task.phaseId)).length,
    totalTasks: project.tasks.length,
    phases: project.phases.map((phase) => {
      const tasks = project.tasks.filter((task) => task.phaseId === phase.id);
      return { phase, tasks: tasks.length, percent: toPercent(average(tasks)) };
    }),
  };
}

/** Moves a task to a position inside a phase, leaving the order of everything else alone. */
export function moveTask(tasks: readonly Task[], id: string, phaseId: string, index: number): Task[] {
  const task = tasks.find((item) => item.id === id);
  if (!task) return [...tasks];
  const rest = tasks.filter((item) => item.id !== id);
  const siblings = rest.filter((item) => item.phaseId === phaseId);
  const before = siblings[Math.max(0, index)];
  const at = before ? rest.indexOf(before) : rest.length;
  return [...rest.slice(0, at), { ...task, phaseId }, ...rest.slice(at)];
}

/**
 * Applies a new order and nesting. Anything the caller did not mention (for example,
 * added from another window a moment ago) is kept at the end rather than dropped.
 */
export function arrangeSubtasks(
  subtasks: readonly Subtask[],
  arrangement: readonly { id: string; depth: number }[],
): Subtask[] {
  const byId = new Map(subtasks.map((subtask) => [subtask.id, subtask]));
  const arranged: Subtask[] = [];
  for (const { id, depth } of arrangement) {
    const subtask = byId.get(id);
    if (!subtask) continue;
    byId.delete(id);
    arranged.push({ ...subtask, depth });
  }
  return normalizeSubtasks([...arranged, ...byId.values()]);
}
