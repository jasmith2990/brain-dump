import type { Importance, Patch, Phase, Settings, Task, Thought } from '../../shared/types.ts';
import { AppError } from '../backend/errors.ts';
import * as backend from '../backend/index.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }

  /** The data could not be reached, so trying again later makes sense. */
  get isOffline(): boolean {
    return this.status === 0;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  return own(backend.call(method, path, body) as Promise<T>);
}

/** The screens know one kind of failure. */
async function own<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof AppError) throw new ApiError(error.status, error.code, error.message);
    throw error;
  }
}

export interface Changed {
  patch: Patch;
}
export interface Created extends Changed {
  id: string;
}
export type PromoteTarget =
  | { kind: 'existing'; projectId: string; phaseId?: string }
  | { kind: 'new'; name: string }
  | { kind: 'convert' };
export interface Promoted extends Changed {
  projectId: string;
  created: boolean;
}
export interface ThoughtChange {
  text?: string;
  importance?: Importance | null;
  tags?: string[];
  addTags?: string[];
  status?: 'inbox' | 'archived';
  snoozedUntil?: string | null;
  reviewed?: true;
}
export interface ProjectChange {
  name?: string;
  notes?: string;
  importance?: Importance;
  dueDate?: string | null;
  status?: 'active' | 'archived';
}
export interface TaskChange {
  title?: string;
  notes?: string;
  importance?: Importance | null;
  dueDate?: string | null;
  tags?: string[];
  attachmentIds?: string[];
  phaseId?: string;
  index?: number;
}
export interface SubtaskChange {
  title?: string;
  done?: boolean;
  notes?: string;
  attachmentIds?: string[];
}

const project = (id: string) => `/projects/${id}`;
const task = (projectId: string, id: string) => `${project(projectId)}/tasks/${id}`;

export const api = {
  state: () => own(backend.state()),
  settings: (change: Partial<Settings>) => own(backend.changeSettings(change)),

  createThought: (thought: Pick<Thought, 'id' | 'text' | 'importance' | 'tags' | 'createdAt'>) =>
    request<Created>('POST', '/thoughts', thought),
  changeThoughts: (ids: string[], change: ThoughtChange) => request<Changed>('PATCH', '/thoughts', { ids, ...change }),
  deleteThoughts: (ids: string[]) => request<Changed>('POST', '/thoughts/delete', { ids }),
  restoreThoughts: (thoughts: Thought[]) => request<Changed>('POST', '/thoughts/restore', { thoughts }),
  promote: (ids: string[], target: PromoteTarget) => request<Promoted>('POST', '/thoughts/promote', { ids, target }),
  unpromote: (ids: string[], removeProject?: string) =>
    request<Changed>('POST', '/thoughts/unpromote', { ids, ...(removeProject && { removeProject }) }),

  createProject: (name: string) => request<Created>('POST', '/projects', { name }),
  changeProject: (id: string, change: ProjectChange) => request<Changed>('PATCH', project(id), change),
  deleteProject: (id: string) => own(backend.deleteProject(id)),
  setPhases: (id: string, phases: (Omit<Phase, 'id'> & { id?: string })[]) =>
    request<Changed>('PUT', `${project(id)}/phases`, { phases }),
  exportProject: (id: string, format: 'md' | 'json') =>
    request<{ name: string; content: string }>('POST', `${project(id)}/export`, { format }),

  createTask: (projectId: string, fields: { title: string; phaseId?: string }) =>
    request<Created>('POST', `${project(projectId)}/tasks`, fields),
  changeTask: (projectId: string, id: string, change: TaskChange) =>
    request<Changed>('PATCH', task(projectId, id), change),
  deleteTask: (projectId: string, id: string) => request<Changed>('DELETE', task(projectId, id)),
  restoreTask: (projectId: string, value: Task, index: number) =>
    request<Changed>('PUT', task(projectId, value.id), { task: value, index }),
  returnTask: (projectId: string, id: string) => request<Created>('POST', `${task(projectId, id)}/return`),

  createSubtask: (projectId: string, taskId: string, fields: { id: string; title: string; depth: number; afterId: string | null }) =>
    request<Created>('POST', `${task(projectId, taskId)}/subtasks`, fields),
  changeSubtask: (projectId: string, taskId: string, id: string, change: SubtaskChange) =>
    request<Changed>('PATCH', `${task(projectId, taskId)}/subtasks/${id}`, change),
  deleteSubtask: (projectId: string, taskId: string, id: string) =>
    request<Changed>('DELETE', `${task(projectId, taskId)}/subtasks/${id}`),
  arrangeSubtasks: (projectId: string, taskId: string, items: { id: string; depth: number }[]) =>
    request<Changed>('PUT', `${task(projectId, taskId)}/subtasks`, { items }),

  addLog: (projectId: string, text: string) => request<Created>('POST', `${project(projectId)}/log`, { text }),
  changeLog: (projectId: string, id: string, text: string) =>
    request<Changed>('PATCH', `${project(projectId)}/log/${id}`, { text }),
  deleteLog: (projectId: string, id: string) => request<Changed>('DELETE', `${project(projectId)}/log/${id}`),

  renameFile: (projectId: string, id: string, name: string) => own(backend.renameFile(projectId, id, name)),
  deleteFile: (projectId: string, id: string) => own(backend.deleteFile(projectId, id)),
  uploadFile: (projectId: string, file: File, onProgress: (fraction: number) => void): Promise<Created> =>
    own(backend.attach(projectId, file, onProgress)),

  people: (space: string) => own(backend.people(space)),
  approvePerson: (space: string, name: string, email: string) => own(backend.approvePerson(space, name, email)),
  removePerson: (space: string, email: string) => own(backend.removePerson(space, email)),

  pull: () => own(backend.pull()),
  makeBackup: () => own(backend.makeBackup()),
  restoreBackup: (file: Blob) => own(backend.restoreBackup(file)),
  loadSample: () => own(backend.sample(true)),
  removeSample: () => own(backend.sample(false)),

  signIn: (email: string, password: string) => own(backend.signIn(email, password)),
  signOut: () => own(backend.signOut()),
  changePassword: (password: string) => own(backend.changePassword(password)),
  accountEmail: () => own(backend.accountEmail()),
  sendReset: (email: string) => own(backend.sendReset(email)),
};
