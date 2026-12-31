import { z } from 'zod';
import { DEFAULT_PHASES, IMPORTANCE } from '../../shared/constants.ts';
import { isDay } from '../../shared/dates.ts';
import { isSafeId, newId } from '../../shared/ids.ts';
import { normalizeSubtasks } from '../../shared/progress.ts';
import type { Project, Settings, Thought } from '../../shared/types.ts';
import { AppError } from './errors.ts';

export const SCHEMA_VERSION = 1;

export const DEFAULT_SETTINGS: Settings = { theme: 'dark', sound: false, projectsView: 'cards', workView: 'board' };

/**
 * These schemas read files that a person may have edited by hand. What makes an entry
 * itself (id, text, title) must be right; anything else falls back to a sensible default.
 * Unknown keys are kept, so nothing disappears just because this version does not use it.
 */
const isDate = (value: string) => !Number.isNaN(Date.parse(value));
const timestamp = z.string().refine(isDate).catch(() => new Date().toISOString());
const optionalTimestamp = z.string().refine(isDate).nullable().catch(null);
const optionalDay = z.string().refine(isDay).nullable().catch(null);
const id = z.string().refine(isSafeId, 'is not a valid id');
const optionalImportance = z.enum(IMPORTANCE).nullable().catch(null);
const strings = z.array(z.string()).catch([]);
const sample = z.boolean().optional().catch(undefined);
/** A bare file name. Anything that looks like a path is refused. */
const fileName = z.string().min(1).refine((name) => !/[/\\\u0000]/.test(name) && !/^\.+$/.test(name), 'is not a plain file name');

export const thoughtSchema = z.looseObject({
  id,
  text: z.string(),
  importance: optionalImportance,
  tags: strings,
  status: z.enum(['inbox', 'archived', 'promoted']).catch('inbox'),
  snoozedUntil: optionalTimestamp,
  reviewedAt: optionalTimestamp,
  promotedTo: z
    .looseObject({ projectId: z.string(), taskId: z.string().nullable(), at: timestamp })
    .nullable()
    .catch(null),
  createdAt: timestamp,
  updatedAt: timestamp,
  sample,
});

const phaseSchema = z.looseObject({ id, name: z.string().min(1), isDone: z.boolean().catch(false) });

const subtaskSchema = z.looseObject({
  id,
  title: z.string(),
  done: z.boolean().catch(false),
  notes: z.string().catch(''),
  depth: z.number().int().catch(0),
  attachmentIds: strings,
});

const taskSchema = z.looseObject({
  id,
  phaseId: z.string().catch(''),
  title: z.string(),
  notes: z.string().catch(''),
  importance: optionalImportance,
  dueDate: optionalDay,
  tags: strings,
  subtasks: z.array(subtaskSchema).default([]),
  attachmentIds: strings,
  sourceThoughtId: z.string().nullable().catch(null),
  createdAt: timestamp,
  updatedAt: timestamp,
  completedAt: optionalTimestamp,
  sample,
});

const logSchema = z.looseObject({
  id,
  at: timestamp,
  text: z.string(),
  editedAt: optionalTimestamp,
  sample,
});

const attachmentSchema = z.looseObject({
  id,
  name: z.string().min(1),
  fileName,
  size: z.number().catch(0),
  addedAt: timestamp,
  sample,
});

export const projectSchema = z.looseObject({
  id,
  name: z.string().min(1),
  notes: z.string().catch(''),
  importance: z.enum(IMPORTANCE).catch('medium'),
  dueDate: optionalDay,
  status: z.enum(['active', 'archived']).catch('active'),
  phases: z.array(phaseSchema).default([]),
  tasks: z.array(taskSchema).default([]),
  log: z.array(logSchema).default([]),
  attachments: z.array(attachmentSchema).default([]),
  createdAt: timestamp,
  updatedAt: timestamp,
  sample,
});

const settingsSchema = z
  .looseObject({
    theme: z.enum(['dark', 'light']).catch(DEFAULT_SETTINGS.theme),
    sound: z.boolean().catch(DEFAULT_SETTINGS.sound),
    projectsView: z.enum(['cards', 'list']).catch(DEFAULT_SETTINGS.projectsView),
    workView: z.enum(['board', 'list']).catch(DEFAULT_SETTINGS.workView),
  })
  .catch({ ...DEFAULT_SETTINGS });

const snapshotSchema = z.looseObject({
  kind: z.literal('snapshot'),
  schemaVersion: z.number(),
  createdAt: timestamp,
  state: z.looseObject({ settings: settingsSchema, thoughts: z.array(thoughtSchema) }),
  projects: z.array(projectSchema),
});

export interface StateValue {
  settings: Settings;
  thoughts: Thought[];
}

export interface Snapshot {
  createdAt: string;
  state: StateValue;
  projects: Project[];
}

/** The content is damaged or is not one of our files. Reading errors are not this. */
export class UnreadableFile extends Error {}

function parseWith<T>(schema: z.ZodType<T>, text: string): T {
  let json: unknown;
  try {
    // Notepad may add a byte order mark, which JSON.parse rejects.
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new UnreadableFile(error instanceof Error ? error.message : 'It is not valid JSON.');
  }
  const version = (json as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version === 'number' && version > SCHEMA_VERSION) {
    throw new AppError(
      409,
      'newer_version',
      'This data was saved by a newer version of Brain Dump. Update the app on this computer, then try again.',
    );
  }
  const result = schema.safeParse(json);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue?.path
    .map((part) => (typeof part === 'number' ? `[${part}]` : `.${String(part)}`))
    .join('')
    .replace(/^\./, '');
  throw new UnreadableFile(`${where || 'The file'}: ${issue?.message ?? 'unexpected content'}`);
}

export function parseSnapshot(text: string): Snapshot {
  const { createdAt, state, projects } = parseWith(snapshotSchema, text);
  return {
    createdAt,
    state: state as unknown as StateValue,
    projects: (projects as unknown as Project[]).map(normalizeProject),
  };
}

/** Copying an entry by hand in the JSON leaves two with the same id. Keep both. */
function withUniqueIds<T extends { id: string }>(items: T[], makeId: () => string): T[] {
  const seen = new Set<string>();
  return items.map((item) => {
    const next = seen.has(item.id) ? { ...item, id: makeId() } : item;
    seen.add(next.id);
    return next;
  });
}

export function defaultPhases() {
  return DEFAULT_PHASES.map((phase) => ({ ...phase, id: newId.phase() }));
}

/** Repairs references so the rest of the app never has to doubt them. */
export function normalizeProject(project: Project): Project {
  const phases = project.phases.length > 0 ? withUniqueIds(project.phases, newId.phase) : defaultPhases();
  const phaseIds = new Set(phases.map((phase) => phase.id));
  const attachmentIds = new Set(project.attachments.map((attachment) => attachment.id));
  const known = (ids: string[]) => [...new Set(ids)].filter((item) => attachmentIds.has(item));
  return {
    ...project,
    phases,
    log: withUniqueIds(project.log, newId.log),
    tasks: withUniqueIds(project.tasks, newId.task).map((task) => ({
      ...task,
      phaseId: phaseIds.has(task.phaseId) ? task.phaseId : phases[0]!.id,
      attachmentIds: known(task.attachmentIds),
      subtasks: normalizeSubtasks(
        withUniqueIds(task.subtasks, newId.subtask).map((subtask) => ({
          ...subtask,
          attachmentIds: known(subtask.attachmentIds),
        })),
      ),
    })),
  };
}
