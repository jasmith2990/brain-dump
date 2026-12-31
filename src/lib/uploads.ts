import { create } from 'zustand';
import { formatSize } from '../../shared/files.ts';
import { inSpace } from '../backend/index.ts';
import { api } from './api.ts';
import { feedback } from './feedback.ts';
import { receive, useApp } from './store.ts';
import { toast } from './ui.ts';

export interface Upload {
  id: number;
  projectId: string;
  name: string;
  size: number;
  /** 0 to 1 */
  progress: number;
  error: string | null;
}

/** Lives outside the page, so an upload carries on while you look at something else. */
export const useUploads = create<{ items: Upload[] }>(() => ({ items: [] }));

const change = (id: number, fields: Partial<Upload>) =>
  useUploads.setState(({ items }) => ({ items: items.map((item) => (item.id === id ? { ...item, ...fields } : item)) }));
export const dismissUpload = (id: number) =>
  useUploads.setState(({ items }) => ({ items: items.filter((item) => item.id !== id) }));

const AT_ONCE = 2;
let nextId = 1;
let running = 0;
const waiting: (() => Promise<void>)[] = [];

const warnBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();

function next(): void {
  while (running < AT_ONCE && waiting.length > 0) {
    if (running === 0) window.addEventListener('beforeunload', warnBeforeLeaving);
    running++;
    void waiting.shift()!().finally(() => {
      running--;
      if (running === 0 && waiting.length === 0) window.removeEventListener('beforeunload', warnBeforeLeaving);
      next();
    });
  }
}

export function startUploads(projectId: string, files: File[], onAdded?: (attachmentId: string) => void): void {
  const { maxUploadMb, space } = useApp.getState();
  for (const file of files) {
    if (file.size > maxUploadMb * 1_000_000) {
      toast(`${file.name} is ${formatSize(file.size)}. The limit is ${maxUploadMb} MB.`, { tone: 'error' });
      continue;
    }
    const id = nextId++;
    useUploads.setState(({ items }) => ({
      items: [...items, { id, projectId, name: file.name, size: file.size, progress: 0, error: null }],
    }));
    waiting.push(async () => {
      try {
        const { patch, id: attachmentId } = await inSpace(space, () => api.uploadFile(projectId, file, (progress) => change(id, { progress })));
        receive(patch);
        dismissUpload(id);
        feedback('dump');
        // It links the file to a task, which only works while that task's space is open.
        if (useApp.getState().space === space) onAdded?.(attachmentId);
      } catch (error) {
        change(id, { error: error instanceof Error ? error.message : 'The upload failed.' });
      }
    });
  }
  next();
}

/** Files from a drop. Browsers cannot read folders this way, so those are pointed out. */
export function filesFromDrop(transfer: DataTransfer): File[] {
  const folders = [...transfer.items].flatMap((item) => {
    const entry = item.webkitGetAsEntry?.();
    return entry?.isDirectory ? [entry.name] : [];
  });
  if (folders.length > 0) toast(`${folders.join(', ')}: folders cannot be attached. Zip them first.`, { tone: 'error' });
  return [...transfer.files].filter((file) => !folders.includes(file.name));
}
