import { type Request, Router, type Routes } from '../router.ts';
import { z } from 'zod';
import { LIMITS } from '../../../shared/constants.ts';
import { normalizeTags } from '../../../shared/capture.ts';
import { toDay } from '../../../shared/dates.ts';
import { newId, slugify } from '../../../shared/ids.ts';
import { arrangeSubtasks, endOfBranch, moveTask, normalizeSubtasks, setSubtaskDone } from '../../../shared/progress.ts';
import type { Project, Task, Thought } from '../../../shared/types.ts';
import { projectBrief } from '../brief.ts';
import type { AppContext } from '../context.ts';
import { badRequest, notFound } from '../errors.ts';
import { normalizeProject, projectSchema } from '../schema.ts';
import type { Tx } from '../tx.ts';
import { day, id, importance, notes, parse, tags, title } from '../validate.ts';
import { newProject, newTask } from './thoughts.ts';

const projectFields = {
  notes: notes.optional(),
  importance: importance.optional(),
  dueDate: day.nullable().optional(),
};
const createProject = z.strictObject({ id: id.optional(), name: title, ...projectFields });
const changeProject = z.strictObject({
  name: title.optional(),
  ...projectFields,
  status: z.enum(['active', 'archived']).optional(),
});
const phasesSchema = z.strictObject({
  phases: z
    .array(z.strictObject({ id: id.optional(), name: z.string().trim().min(1, 'cannot be empty').max(LIMITS.phaseName), isDone: z.boolean() }))
    .min(1, 'A project needs at least one phase.')
    .max(LIMITS.phases),
});
const createTask = z.strictObject({
  title,
  phaseId: id.optional(),
  importance: importance.nullable().optional(),
  dueDate: day.nullable().optional(),
});
const changeTask = z.strictObject({
  title: title.optional(),
  notes: notes.optional(),
  importance: importance.nullable().optional(),
  dueDate: day.nullable().optional(),
  tags: tags.optional(),
  attachmentIds: z.array(id).max(200).optional(),
  phaseId: id.optional(),
  /** Position inside the phase. Left out, the task goes to the end when it changes phase. */
  index: z.number().int().min(0).optional(),
});
const createSubtask = z.strictObject({
  id: id.optional(),
  title: z.string().max(LIMITS.title),
  depth: z.number().int().min(0).max(5).default(0),
  /** Goes right below this one (and anything nested under it). Left out, it goes last. */
  afterId: id.nullable().default(null),
});
const changeSubtask = z.strictObject({
  title: z.string().max(LIMITS.title).optional(),
  done: z.boolean().optional(),
  notes: notes.optional(),
  attachmentIds: z.array(id).max(200).optional(),
});
const arrangement = z.strictObject({
  items: z.array(z.strictObject({ id, depth: z.number().int().min(0).max(5) })).max(2000),
});
const logText = z.strictObject({ text: z.string().trim().min(1, 'cannot be empty').max(LIMITS.notes) });

export function projectRoutes(ctx: AppContext): Routes {
  const router = Router();

  const edit = (req: Request<any>, change: (project: Project, tx: Tx) => void) =>
    ctx.requireStore().update((tx) => change(tx.project(req.params.projectId as string), tx)).patch;

  const editTask = (req: Request<any>, change: (task: Task, project: Project, tx: Tx) => void) =>
    edit(req, (project, tx) => {
      const task = project.tasks.find((item) => item.id === req.params.taskId);
      if (!task) throw notFound('task');
      task.updatedAt = tx.now;
      change(task, project, tx);
    });

  const knownFiles = (project: Project, wanted: string[]) =>
    wanted.filter((item) => project.attachments.some((attachment) => attachment.id === item));

  // -------------------------------------------------------------- projects

  router.post('/', (req, res) => {
    const { id: projectId, name, ...fields } = parse(createProject, req.body);
    const { patch, result } = ctx.requireStore().update((tx) => {
      const project = newProject(name, tx.now, { ...(projectId && { id: projectId }), ...fields });
      if (!tx.hasProject(project.id)) tx.putProject(project);
      return project.id;
    });
    res.status(201).json({ patch, id: result });
  });

  router.patch('/:projectId', (req, res) => {
    const change = parse(changeProject, req.body);
    const patch = edit(req, (project) => {
      Object.assign(project, change);
      if (change.name !== undefined || change.notes !== undefined) delete project.sample;
    });
    res.json({ patch });
  });

  router.delete('/:projectId', async (req, res) => {
    const store = ctx.requireStore();
    store.requireProject(req.params.projectId);
    const { patch } = store.update((tx) => tx.removeProject(req.params.projectId));
    res.json({ patch });
  });

  router.put('/:projectId/phases', (req, res) => {
    const input = parse(phasesSchema, req.body);
    const patch = edit(req, (project, tx) => {
      project.phases = input.phases.map((phase) => ({ ...phase, id: phase.id ?? newId.phase() }));
      const byId = new Map(project.phases.map((phase) => [phase.id, phase]));
      if (byId.size !== project.phases.length) throw badRequest('Two phases have the same id.');
      for (const task of project.tasks) {
        // Tasks from a removed phase go back to the first one instead of disappearing with it.
        const phase = byId.get(task.phaseId) ?? project.phases[0]!;
        const completedAt = phase.isDone ? (task.completedAt ?? tx.now) : null;
        if (task.phaseId === phase.id && task.completedAt === completedAt) continue;
        Object.assign(task, { phaseId: phase.id, completedAt, updatedAt: tx.now });
      }
    });
    res.json({ patch });
  });

  // -------------------------------------------------------------- tasks

  router.post('/:projectId/tasks', (req, res) => {
    const { title: taskTitle, phaseId, ...fields } = parse(createTask, req.body);
    let taskId = '';
    const patch = edit(req, (project, tx) => {
      const phase = phaseId ? project.phases.find((item) => item.id === phaseId) : project.phases[0];
      if (!phase) throw badRequest('That phase no longer exists.');
      const task = newTask(taskTitle, phase.id, tx.now, { ...fields, completedAt: phase.isDone ? tx.now : null });
      project.tasks.push(task);
      taskId = task.id;
    });
    res.status(201).json({ patch, id: taskId });
  });

  router.patch('/:projectId/tasks/:taskId', (req, res) => {
    const { phaseId, index, tags: nextTags, attachmentIds, ...fields } = parse(changeTask, req.body);
    const patch = editTask(req, (task, project, tx) => {
      Object.assign(task, fields);
      if (nextTags) task.tags = normalizeTags(nextTags);
      if (attachmentIds) task.attachmentIds = knownFiles(project, attachmentIds);
      if (fields.title !== undefined || fields.notes !== undefined) delete task.sample;
      if (phaseId === undefined && index === undefined) return;
      if (phaseId === task.phaseId && index === undefined) return;

      const phase = project.phases.find((item) => item.id === (phaseId ?? task.phaseId));
      if (!phase) throw badRequest('That phase no longer exists.');
      task.completedAt = phase.isDone ? (task.completedAt ?? tx.now) : null;
      project.tasks = moveTask(project.tasks, task.id, phase.id, index ?? Number.MAX_SAFE_INTEGER);
    });
    res.json({ patch });
  });

  router.delete('/:projectId/tasks/:taskId', (req, res) => {
    const patch = editTask(req, (task, project) => {
      project.tasks = project.tasks.filter((item) => item !== task);
    });
    res.json({ patch });
  });

  /** Undo for deleting a task or subtasks: puts back the task exactly as it was. */
  router.put('/:projectId/tasks/:taskId', (req, res) => {
    const input = parse(z.strictObject({ task: projectSchema.shape.tasks, index: z.number().int().min(0) }), {
      ...req.body,
      task: [req.body?.task],
    });
    const restored = input.task[0] as unknown as Task;
    if (restored.id !== req.params.taskId) throw badRequest('The task does not match the address.');
    const patch = edit(req, (project) => {
      const rest = project.tasks.filter((item) => item.id !== restored.id);
      project.tasks = [...rest.slice(0, input.index), restored, ...rest.slice(input.index)];
      Object.assign(project, normalizeProject(project));
    });
    res.json({ patch });
  });

  /** Sends a task back to the dump, keeping whatever was written on it. */
  router.post('/:projectId/tasks/:taskId/return', (req, res) => {
    let thoughtId = '';
    const patch = editTask(req, (task, project, tx) => {
      project.tasks = project.tasks.filter((item) => item !== task);
      const checklist = task.subtasks
        .map((subtask) => `${'  '.repeat(subtask.depth)}- [${subtask.done ? 'x' : ' '}] ${subtask.title}`)
        .join('\n');
      const text = [task.title, task.notes.trim(), checklist].filter(Boolean).join('\n');
      const source = task.sourceThoughtId;
      const base: Thought =
        source && tx.hasThought(source)
          ? tx.thought(source)
          : {
              id: newId.thought(), text, importance: null, tags: [], status: 'inbox', snoozedUntil: null,
              reviewedAt: null, promotedTo: null, createdAt: tx.now, updatedAt: tx.now,
              ...(task.sample && { sample: true }),
            };
      Object.assign(base, {
        text, importance: task.importance, tags: task.tags, status: 'inbox', snoozedUntil: null, promotedTo: null,
        reviewedAt: tx.now,
      });
      tx.putThought(base);
      thoughtId = base.id;
    });
    res.json({ patch, id: thoughtId });
  });

  // -------------------------------------------------------------- subtasks

  router.post('/:projectId/tasks/:taskId/subtasks', (req, res) => {
    const input = parse(createSubtask, req.body);
    const subtaskId = input.id ?? newId.subtask();
    const patch = editTask(req, (task) => {
      if (task.subtasks.some((item) => item.id === subtaskId)) return;
      const subtask = { id: subtaskId, title: input.title, done: false, notes: '', depth: input.depth, attachmentIds: [] };
      const after = task.subtasks.findIndex((item) => item.id === input.afterId);
      const at = after < 0 ? task.subtasks.length : endOfBranch(task.subtasks, after);
      task.subtasks = normalizeSubtasks([...task.subtasks.slice(0, at), subtask, ...task.subtasks.slice(at)]);
      delete task.sample;
    });
    res.status(201).json({ patch, id: subtaskId });
  });

  router.put('/:projectId/tasks/:taskId/subtasks', (req, res) => {
    const { items } = parse(arrangement, req.body);
    const patch = editTask(req, (task) => {
      task.subtasks = arrangeSubtasks(task.subtasks, items);
    });
    res.json({ patch });
  });

  router.patch('/:projectId/tasks/:taskId/subtasks/:subtaskId', (req, res) => {
    const { done, attachmentIds, ...fields } = parse(changeSubtask, req.body);
    const patch = editTask(req, (task, project) => {
      const subtask = task.subtasks.find((item) => item.id === req.params.subtaskId);
      if (!subtask) throw notFound('subtask');
      Object.assign(subtask, fields);
      if (attachmentIds) subtask.attachmentIds = knownFiles(project, attachmentIds);
      if (done !== undefined) task.subtasks = setSubtaskDone(task.subtasks, subtask.id, done);
      if (fields.title !== undefined || fields.notes !== undefined) delete task.sample;
    });
    res.json({ patch });
  });

  /** Takes everything nested under it along. */
  router.delete('/:projectId/tasks/:taskId/subtasks/:subtaskId', (req, res) => {
    const patch = editTask(req, (task) => {
      const index = task.subtasks.findIndex((item) => item.id === req.params.subtaskId);
      if (index < 0) throw notFound('subtask');
      const end = endOfBranch(task.subtasks, index);
      task.subtasks = normalizeSubtasks(task.subtasks.filter((_, i) => i < index || i >= end));
    });
    res.json({ patch });
  });

  // -------------------------------------------------------------- log

  router.post('/:projectId/log', (req, res) => {
    const { text } = parse(logText, req.body);
    const entryId = newId.log();
    const patch = edit(req, (project, tx) => {
      project.log.push({ id: entryId, at: tx.now, text, editedAt: null, ...(tx.by && { by: tx.by }) });
    });
    res.status(201).json({ patch, id: entryId });
  });

  router.patch('/:projectId/log/:entryId', (req, res) => {
    const { text } = parse(logText, req.body);
    const patch = edit(req, (project, tx) => {
      const entry = project.log.find((item) => item.id === req.params.entryId);
      if (!entry) throw notFound('log entry');
      Object.assign(entry, { text, editedAt: tx.now });
      delete entry.sample;
    });
    res.json({ patch });
  });

  router.delete('/:projectId/log/:entryId', (req, res) => {
    const patch = edit(req, (project) => {
      const rest = project.log.filter((item) => item.id !== req.params.entryId);
      if (rest.length === project.log.length) throw notFound('log entry');
      project.log = rest;
    });
    res.json({ patch });
  });

  // -------------------------------------------------------------- export

  router.post('/:projectId/export', async (req, res) => {
    const { format } = parse(z.strictObject({ format: z.enum(['md', 'json']).default('md') }), req.body);
    const store = ctx.requireStore();
    const project = store.requireProject(req.params.projectId as string);
    const now = new Date();
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('');
    const name = `${slugify(project.name)}-brief-${toDay(now)}-${time}.${format}`;
    const content =
      format === 'md'
        ? projectBrief(project, now)
        : `${JSON.stringify({ exportedAt: now.toISOString(), project }, null, 2)}\n`;
    res.status(201).json({ name, content });
  });

  return router;
}

