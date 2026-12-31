import { normalizeTags } from '../../shared/capture.ts';
import { newId } from '../../shared/ids.ts';
import { arrangeSubtasks, endOfBranch, moveTask as placeTask, normalizeSubtasks, setSubtaskDone } from '../../shared/progress.ts';
import { titleOf } from '../../shared/thoughts.ts';
import type { AppData, Importance, Project, Settings, Subtask, Task, Thought } from '../../shared/types.ts';
import { api, type ProjectChange, type PromoteTarget, type Promoted, type SubtaskChange, type TaskChange } from './api.ts';
import { feedback } from './feedback.ts';
import { formatWake, plural } from './format.ts';
import { navigate } from './route.ts';
import { send, useApp } from './store.ts';
import { ask, setUi, toast } from './ui.ts';

/** Waits for something that may fail. If it does, says why and resolves to null. */
export async function attempt<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    toast(error instanceof Error ? error.message : 'That did not work.', { tone: 'error' });
    return null;
  }
}

const data = () => useApp.getState().data;
const short = (text: string, length = 46) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text);
const name = (thoughts: Thought[]) =>
  thoughts.length === 1 ? `“${short(titleOf(thoughts[0]!.text))}”` : plural(thoughts.length, 'thought');

// ------------------------------------------------------------------ settings

export const changeSettings = (change: Partial<Settings>) =>
  attempt(send(() => api.settings(change), (draft) => void Object.assign(draft.settings, change)));

// ------------------------------------------------------------------ thoughts

const pick = (ids: string[]) => data().thoughts.filter((thought) => ids.includes(thought.id));

const onThoughts = (ids: string[], change: (thought: Thought) => void) => (draft: AppData) => {
  for (const thought of draft.thoughts) if (ids.includes(thought.id)) change(thought);
};

export function setImportance(ids: string[], importance: Importance | null) {
  feedback('tick');
  return attempt(
    send(() => api.changeThoughts(ids, { importance }), onThoughts(ids, (thought) => void (thought.importance = importance))),
  );
}

// A field saves itself when it disappears, which also happens when the thing it belongs to
// was just deleted. The four actions fields use check for that first.

export function setText(id: string, text: string) {
  if (pick([id]).length === 0) return;
  return attempt(send(() => api.changeThoughts([id], { text }), onThoughts([id], (thought) => void (thought.text = text))));
}

export const setTags = (id: string, tags: string[]) =>
  attempt(send(() => api.changeThoughts([id], { tags }), onThoughts([id], (thought) => void (thought.tags = tags))));

export async function addTags(ids: string[], addTags: string[]) {
  const done = await attempt(
    send(
      () => api.changeThoughts(ids, { addTags }),
      onThoughts(ids, (thought) => void (thought.tags = normalizeTags([...thought.tags, ...addTags]))),
    ),
  );
  if (done) toast(`Tagged ${plural(ids.length, 'thought')} ${addTags.map((tag) => `#${tag}`).join(' ')}`);
}

export async function archive(ids: string[]) {
  const before = pick(ids);
  feedback('clear');
  const done = await attempt(
    send(
      () => api.changeThoughts(ids, { status: 'archived' }),
      onThoughts(ids, (thought) => void Object.assign(thought, { status: 'archived', snoozedUntil: null })),
    ),
  );
  if (done) toast(`Archived ${name(before)}`, { undo: () => void backToInbox(before) });
}

async function backToInbox(before: Thought[]) {
  await unarchive(before.map((thought) => thought.id));
  for (const { id, snoozedUntil } of before) if (snoozedUntil) await wakeAt([id], snoozedUntil);
}

export const unarchive = (ids: string[]) =>
  attempt(send(() => api.changeThoughts(ids, { status: 'inbox' }), onThoughts(ids, (thought) => void (thought.status = 'inbox'))));

const wakeAt = (ids: string[], snoozedUntil: string | null) =>
  attempt(
    send(
      () => api.changeThoughts(ids, { snoozedUntil }),
      onThoughts(ids, (thought) => void (thought.snoozedUntil = snoozedUntil)),
    ),
  );

export async function snooze(ids: string[], until: string) {
  const before = pick(ids);
  feedback('clear');
  if (await wakeAt(ids, until)) {
    toast(`Snoozed ${name(before)} until ${formatWake(until, Date.now())}`, { undo: () => void wakeAt(ids, null) });
  }
}

export const wake = (ids: string[]) => wakeAt(ids, null);

/** Keep it in the dump and stop asking about it for a week. */
export function keep(ids: string[]) {
  feedback('tick');
  return attempt(
    send(
      () => api.changeThoughts(ids, { reviewed: true }),
      onThoughts(ids, (thought) => void (thought.reviewedAt = new Date().toISOString())),
    ),
  );
}

export async function remove(ids: string[]) {
  const before = pick(ids);
  feedback('clear');
  const done = await attempt(
    send(
      () => api.deleteThoughts(ids),
      (draft) => void (draft.thoughts = draft.thoughts.filter((thought) => !ids.includes(thought.id))),
    ),
  );
  if (done) toast(`Deleted ${name(before)}`, { undo: () => void attempt(send(() => api.restoreThoughts(before))) });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function promote(ids: string[], target: PromoteTarget): Promise<Promoted | null> {
  const before = pick(ids);
  feedback('promote');
  setUi({ zipping: ids });
  await pause(190);
  const done = await attempt(
    send(() => api.promote(ids, target), onThoughts(ids, (thought) => void (thought.status = 'promoted'))),
  );
  setUi({ zipping: [] });
  if (!done) return null;

  const { projectId, created } = done;
  const project = findProject(projectId);
  toast(target.kind === 'convert' ? `${name(before)} is now a project` : `Moved ${name(before)} to ${short(project?.name ?? 'the project', 32)}`, {
    undo: () => void attempt(send(() => api.unpromote(ids, created ? projectId : undefined))),
    actions: [{ label: 'Open project', run: () => navigate(`/projects/${projectId}`) }],
  });
  return done;
}

// ------------------------------------------------------------------ projects

const onProject = (id: string, change: (project: Project) => void) => (draft: AppData) => {
  const project = draft.projects.find((item) => item.id === id);
  if (project) change(project);
};

export async function createProject(projectName: string): Promise<string | null> {
  const done = await attempt(send(() => api.createProject(projectName)));
  return done?.id ?? null;
}

const findProject = (id: string) => data().projects.find((project) => project.id === id);
const findTask = (projectId: string, id: string) => findProject(projectId)?.tasks.find((task) => task.id === id);

export async function changeProject(id: string, change: ProjectChange) {
  if (!findProject(id)) return null;
  return attempt(send(() => api.changeProject(id, change), onProject(id, (project) => void Object.assign(project, change))));
}

export async function archiveProject(project: Project) {
  const done = await changeProject(project.id, { status: 'archived' });
  if (done) toast(`Archived ${short(project.name)}`, { undo: () => void changeProject(project.id, { status: 'active' }) });
}

export async function deleteProject(project: Project): Promise<boolean> {
  const files = project.attachments.length;
  const yes = await ask({
    title: `Delete ${short(project.name, 60)}?`,
    body:
      `Its ${plural(project.tasks.length, 'task')} and ${plural(project.log.length, 'log entry', 'log entries')} go with it. ` +
      (files > 0 ? `So ${files === 1 ? 'does its attached file' : `do its ${files} attached files`}. ` : '') +
      'This cannot be undone. If you might want it back, archive it instead.',
    action: 'Delete project',
  });
  if (!yes) return false;
  const done = await attempt(
    send(
      () => api.deleteProject(project.id),
      (draft) => void (draft.projects = draft.projects.filter((item) => item.id !== project.id)),
    ),
  );
  if (done) toast(`Deleted ${short(project.name)}`);
  return done !== null;
}

// ------------------------------------------------------------------ tasks

const onTask = (projectId: string, id: string, change: (task: Task, project: Project) => void) =>
  onProject(projectId, (project) => {
    const task = project.tasks.find((item) => item.id === id);
    if (task) change(task, project);
  });

export const createTask = (projectId: string, title: string, phaseId?: string) =>
  attempt(send(() => api.createTask(projectId, { title, ...(phaseId && { phaseId }) })));

export async function changeTask(projectId: string, id: string, change: Omit<TaskChange, 'phaseId' | 'index'>) {
  if (!findTask(projectId, id)) return null;
  return attempt(send(() => api.changeTask(projectId, id, change), onTask(projectId, id, (task) => void Object.assign(task, change))));
}

export function moveTask(projectId: string, id: string, phaseId: string, index?: number) {
  const change = { phaseId, ...(index !== undefined && { index }) };
  return attempt(
    send(
      () => api.changeTask(projectId, id, change),
      onProject(projectId, (project) => {
        project.tasks = placeTask(project.tasks, id, phaseId, index ?? Number.MAX_SAFE_INTEGER);
      }),
    ),
  );
}

/** Ticking a task sends it to the first finished phase. Unticking brings it back to the start. */
export function setTaskDone(project: Project, task: Task, done: boolean) {
  const target = project.phases.find((phase) => phase.isDone === done);
  if (!target) {
    toast(done ? 'No phase counts as finished yet. Set one under Phases.' : 'Every phase counts as finished. Change one under Phases.', { tone: 'error' });
    return Promise.resolve(null);
  }
  feedback(done ? 'dump' : 'tick');
  return moveTask(project.id, task.id, target.id);
}

export async function deleteTask(project: Project, task: Task) {
  const index = project.tasks.findIndex((item) => item.id === task.id);
  feedback('clear');
  const done = await attempt(
    send(
      () => api.deleteTask(project.id, task.id),
      onProject(project.id, (draft) => void (draft.tasks = draft.tasks.filter((item) => item.id !== task.id))),
    ),
  );
  if (done) {
    toast(`Deleted “${short(task.title)}”`, {
      undo: () => void attempt(send(() => api.restoreTask(project.id, task, index))),
    });
  }
}

export async function returnTask(project: Project, task: Task) {
  feedback('clear');
  const done = await attempt(send(() => api.returnTask(project.id, task.id)));
  if (done) toast(`“${short(task.title)}” is back in the inbox`, { actions: [{ label: 'Open inbox', run: () => navigate('/inbox') }] });
  return done;
}

// ------------------------------------------------------------------ subtasks

export function addSubtask(projectId: string, taskId: string, depth: number, afterId: string | null, title = ''): string {
  const id = newId.subtask();
  void attempt(
    send(
      () => api.createSubtask(projectId, taskId, { id, title, depth, afterId }),
      onTask(projectId, taskId, (task) => {
        if (task.subtasks.some((item) => item.id === id)) return;
        const subtask: Subtask = { id, title, done: false, notes: '', depth, attachmentIds: [] };
        const after = task.subtasks.findIndex((item) => item.id === afterId);
        const at = after < 0 ? task.subtasks.length : endOfBranch(task.subtasks, after);
        task.subtasks = normalizeSubtasks([...task.subtasks.slice(0, at), subtask, ...task.subtasks.slice(at)]);
      }),
    ),
  );
  return id;
}

export async function changeSubtask(projectId: string, taskId: string, id: string, change: SubtaskChange) {
  if (!findTask(projectId, taskId)?.subtasks.some((subtask) => subtask.id === id)) return null;
  if (change.done !== undefined) feedback('tick');
  return attempt(
    send(
      () => api.changeSubtask(projectId, taskId, id, change),
      onTask(projectId, taskId, (task) => {
        const { done, ...fields } = change;
        const subtask = task.subtasks.find((item) => item.id === id);
        if (!subtask) return;
        Object.assign(subtask, fields);
        if (done !== undefined) task.subtasks = setSubtaskDone(task.subtasks, id, done);
      }),
    ),
  );
}

export const orderSubtasks = (projectId: string, taskId: string, items: { id: string; depth: number }[]) =>
  attempt(
    send(
      () => api.arrangeSubtasks(projectId, taskId, items),
      onTask(projectId, taskId, (task) => void (task.subtasks = arrangeSubtasks(task.subtasks, items))),
    ),
  );

export async function deleteSubtask(project: Project, task: Task, subtask: Subtask) {
  const at = task.subtasks.findIndex((item) => item.id === subtask.id);
  const removed = task.subtasks.slice(at, endOfBranch(task.subtasks, at));
  const done = await attempt(
    send(
      () => api.deleteSubtask(project.id, task.id, subtask.id),
      onTask(project.id, task.id, (draft) => {
        const from = draft.subtasks.findIndex((item) => item.id === subtask.id);
        if (from < 0) return;
        const end = endOfBranch(draft.subtasks, from);
        draft.subtasks = normalizeSubtasks(draft.subtasks.filter((_, i) => i < from || i >= end));
      }),
    ),
  );
  const nested = removed.length - 1;
  if (!done || (!subtask.title.trim() && !subtask.notes && nested === 0)) return;
  toast(`Deleted “${short(subtask.title)}”${nested > 0 ? ` and ${plural(nested, 'subtask')} under it` : ''}`, {
    undo: () => {
      // Put back into the task as it is by then, so later edits to it survive.
      const tasks = findProject(project.id)?.tasks ?? [];
      const index = tasks.findIndex((item) => item.id === task.id);
      const current = tasks[index];
      if (!current) return;
      const subtasks = [...current.subtasks.slice(0, at), ...removed, ...current.subtasks.slice(at)];
      void attempt(send(() => api.restoreTask(project.id, { ...current, subtasks }, index)));
    },
  });
}

// ------------------------------------------------------------------ log

export const addLog = (projectId: string, text: string) => attempt(send(() => api.addLog(projectId, text)));

export const changeLog = (projectId: string, id: string, text: string) =>
  attempt(
    send(
      () => api.changeLog(projectId, id, text),
      onProject(projectId, (project) => {
        const entry = project.log.find((item) => item.id === id);
        if (entry) entry.text = text;
      }),
    ),
  );

export async function deleteLog(projectId: string, id: string) {
  const yes = await ask({ title: 'Delete this log entry?', body: 'It cannot be brought back with Undo.', action: 'Delete entry' });
  if (yes) await attempt(send(() => api.deleteLog(projectId, id)));
}
