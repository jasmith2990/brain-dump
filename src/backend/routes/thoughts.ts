import { Router, type Routes } from '../router.ts';
import { z } from 'zod';
import { LIMITS } from '../../../shared/constants.ts';
import { normalizeTags } from '../../../shared/capture.ts';
import { newId } from '../../../shared/ids.ts';
import { detailsOf, importanceRank, titleOf } from '../../../shared/thoughts.ts';
import type { Project, Task, Thought } from '../../../shared/types.ts';
import type { AppContext } from '../context.ts';
import { AppError, badRequest, notFound } from '../errors.ts';
import { defaultPhases, thoughtSchema } from '../schema.ts';
import type { Tx } from '../tx.ts';
import { id, ids, importance, parse, tags, timestamp, title } from '../validate.ts';

const text = z.string().max(LIMITS.thoughtText).refine((value) => value.trim() !== '', 'cannot be empty');

const createSchema = z.strictObject({
  id: id.optional(),
  text,
  importance: importance.nullable().default(null),
  tags: tags.default([]),
  createdAt: timestamp.optional(),
});

const changeSchema = z.strictObject({
  ids,
  text: text.optional(),
  importance: importance.nullable().optional(),
  tags: tags.optional(),
  addTags: tags.optional(),
  status: z.enum(['inbox', 'archived']).optional(),
  snoozedUntil: timestamp.nullable().optional(),
  /** Kept on purpose in Daily Review: restarts the 7-day clock. */
  reviewed: z.literal(true).optional(),
});

const promoteSchema = z.strictObject({
  ids,
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('existing'), projectId: id, phaseId: id.optional() }),
    z.strictObject({ kind: z.literal('new'), name: title }),
    /** The thought itself becomes the project. */
    z.strictObject({ kind: z.literal('convert') }),
  ]),
});

const unpromoteSchema = z.strictObject({ ids, removeProject: id.optional() });
const restoreSchema = z.strictObject({ thoughts: z.array(thoughtSchema).min(1) });

export function newProject(name: string, now: string, over: Partial<Project> = {}): Project {
  return {
    id: newId.project(name), name, notes: '', importance: 'medium', dueDate: null, status: 'active',
    phases: defaultPhases(), tasks: [], log: [], attachments: [], createdAt: now, updatedAt: now, ...over,
  };
}

export function newTask(taskTitle: string, phaseId: string, now: string, over: Partial<Task> = {}): Task {
  return {
    id: newId.task(), phaseId, title: taskTitle, notes: '', importance: null, dueDate: null, tags: [], subtasks: [],
    attachmentIds: [], sourceThoughtId: null, createdAt: now, updatedAt: now, completedAt: null, ...over,
  };
}

/** In a bulk action, thoughts deleted from another window are skipped rather than failing it all. */
function existing(tx: Tx, requested: string[]): Thought[] {
  const found = [...new Set(requested)].filter((item) => tx.hasThought(item)).map((item) => tx.thought(item));
  if (found.length === 0) throw notFound('thought');
  return found;
}

export function thoughtRoutes(ctx: AppContext): Routes {
  const router = Router();

  router.post('/', (req, res) => {
    const input = parse(createSchema, req.body);
    const store = ctx.requireStore();
    const thoughtId = input.id ?? newId.thought();
    const { patch } = store.update((tx) => {
      // Sent again after a dropped connection: it is already here.
      if (tx.hasThought(thoughtId)) return;
      const createdAt = input.createdAt && input.createdAt < tx.now ? input.createdAt : tx.now;
      tx.putThought({
        id: thoughtId, text: input.text.trim(), importance: input.importance, tags: normalizeTags(input.tags),
        status: 'inbox', snoozedUntil: null, reviewedAt: null, promotedTo: null, createdAt, updatedAt: tx.now, ...(tx.by && { by: tx.by }),
      });
    });
    res.status(201).json({ patch, id: thoughtId });
  });

  router.patch('/', (req, res) => {
    const { ids: requested, ...change } = parse(changeSchema, req.body);
    if (change.text !== undefined && requested.length > 1) throw badRequest('Edit the text of one thought at a time.');
    const { patch } = ctx.requireStore().update((tx) => {
      for (const thought of existing(tx, requested)) {
        if (change.text !== undefined) {
          thought.text = change.text.trim();
          delete thought.sample; // Rewritten by hand, so it is no longer sample data.
        }
        if (change.importance !== undefined) thought.importance = change.importance;
        if (change.tags) thought.tags = normalizeTags(change.tags);
        if (change.addTags) thought.tags = normalizeTags([...thought.tags, ...change.addTags]);
        if (change.snoozedUntil !== undefined) thought.snoozedUntil = change.snoozedUntil;
        if (change.reviewed) thought.reviewedAt = tx.now;
        if (change.status) {
          if (thought.status === 'promoted') {
            throw new AppError(409, 'promoted', 'That thought is already part of a project.');
          }
          thought.status = change.status;
          thought.snoozedUntil = null;
        }
      }
    });
    res.json({ patch });
  });

  router.post('/delete', (req, res) => {
    const input = parse(z.strictObject({ ids }), req.body);
    const { patch } = ctx.requireStore().update((tx) => {
      for (const thought of existing(tx, input.ids)) tx.removeThought(thought.id);
    });
    res.json({ patch });
  });

  /** Undo for delete. */
  router.post('/restore', (req, res) => {
    const input = parse(restoreSchema, req.body);
    const { patch } = ctx.requireStore().update((tx) => {
      for (const thought of input.thoughts as unknown as Thought[]) {
        if (!tx.hasThought(thought.id)) tx.putThought(thought);
      }
    });
    res.json({ patch });
  });

  router.post('/promote', (req, res) => {
    const { ids: requested, target } = parse(promoteSchema, req.body);
    const { result, patch } = ctx.requireStore().update((tx) => {
      const thoughts = existing(tx, requested);
      if (thoughts.some((thought) => thought.status === 'promoted')) {
        throw new AppError(409, 'promoted', 'That thought is already part of a project.');
      }
      const mark = (thought: Thought, projectId: string, taskId: string | null) => {
        thought.status = 'promoted';
        thought.snoozedUntil = null;
        thought.promotedTo = { projectId, taskId, at: tx.now };
      };
      const urgent = thoughts.map((thought) => thought.importance).sort((a, b) => importanceRank(a) - importanceRank(b))[0];

      if (target.kind === 'convert') {
        const [thought] = thoughts;
        if (!thought || thoughts.length > 1) throw badRequest('Turn one thought at a time into a project.');
        const project = newProject(titleOf(thought.text), tx.now, {
          notes: detailsOf(thought.text),
          importance: urgent ?? 'medium',
          ...(thought.sample && { sample: true }),
        });
        tx.putProject(project);
        mark(thought, project.id, null);
        return { projectId: project.id, created: true };
      }

      let project: Project;
      if (target.kind === 'new') {
        project = newProject(target.name, tx.now, { importance: urgent ?? 'medium' });
        tx.putProject(project);
      } else {
        project = tx.project(target.projectId);
      }
      const phaseId = target.kind === 'existing' && target.phaseId ? target.phaseId : project.phases[0]!.id;
      const phase = project.phases.find((item) => item.id === phaseId);
      if (!phase) throw badRequest('That phase no longer exists.');
      for (const thought of thoughts) {
        const task = newTask(titleOf(thought.text), phase.id, tx.now, {
          notes: detailsOf(thought.text),
          importance: thought.importance,
          tags: thought.tags,
          sourceThoughtId: thought.id,
          completedAt: phase.isDone ? tx.now : null,
          ...(thought.sample && { sample: true }),
        });
        project.tasks.push(task);
        mark(thought, project.id, task.id);
      }
      return { projectId: project.id, created: target.kind === 'new' };
    });
    res.json({ patch, ...result });
  });

  /** Undo for promote. A project the promotion created goes too, unless something was added to it. */
  router.post('/unpromote', (req, res) => {
    const input = parse(unpromoteSchema, req.body);
    const { patch } = ctx.requireStore().update((tx) => {
      for (const thought of existing(tx, input.ids)) {
        if (!thought.promotedTo) continue;
        const { projectId, taskId } = thought.promotedTo;
        if (taskId && tx.hasProject(projectId)) {
          const project = tx.project(projectId);
          project.tasks = project.tasks.filter((task) => task.id !== taskId);
        }
        thought.status = 'inbox';
        thought.promotedTo = null;
      }
      if (input.removeProject && tx.hasProject(input.removeProject)) {
        const { tasks, log, attachments } = tx.project(input.removeProject);
        if (tasks.length + log.length + attachments.length === 0) tx.removeProject(input.removeProject);
      }
    });
    res.json({ patch });
  });

  return router;
}

