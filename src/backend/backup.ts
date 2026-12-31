import { strFromU8, strToU8, unzip, zip, type AsyncZippable } from 'fflate';
import type { AppData } from '../../shared/types.ts';
import { AppError } from './errors.ts';
import { parseSnapshot, SCHEMA_VERSION, type Snapshot, UnreadableFile } from './schema.ts';

const NOTES = 'brain-dump.json';
export const fileEntry = (projectId: string, id: string) => `files/${projectId}/${id}`;

/** The notes are stored the same way as the PC version's backups, so either can read them. */
export function snapshotText({ thoughts, projects, settings }: AppData, now: Date): string {
  return `${JSON.stringify({ kind: 'snapshot', schemaVersion: SCHEMA_VERSION, createdAt: now.toISOString(), state: { settings, thoughts }, projects }, null, 2)}\n`;
}

export async function packBackup(data: AppData, files: Map<string, Uint8Array>, now: Date): Promise<Blob> {
  const entries: AsyncZippable = { [NOTES]: strToU8(snapshotText(data, now)) };
  // Most attachments are compressed already.
  for (const [name, bytes] of files) entries[name] = [bytes, { level: 0 }];
  const packed = await new Promise<Uint8Array>((resolve, reject) => zip(entries, (error, result) => (error ? reject(error) : resolve(result))));
  return new Blob([packed as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

/** Reads a backup made here (.zip) or one from the PC version's backups folder (.json). */
export async function openBackup(file: Blob): Promise<{ snapshot: Snapshot; files: Map<string, Uint8Array> }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = new Map<string, Uint8Array>();
  let text: string;
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
        unzip(bytes, (error, result) => (error ? reject(error) : resolve(result))),
      );
      if (!entries[NOTES]) throw new UnreadableFile();
      text = strFromU8(entries[NOTES]);
      for (const [name, content] of Object.entries(entries)) if (name.startsWith('files/')) files.set(name, content);
    } else {
      text = new TextDecoder().decode(bytes);
    }
    const snapshot = parseSnapshot(text);
    // An entry without its file would only be a dead end.
    for (const project of snapshot.projects) {
      const here = new Set(project.attachments.filter(({ id }) => files.has(fileEntry(project.id, id))).map(({ id }) => id));
      const keep = (ids: string[]) => ids.filter((id) => here.has(id));
      project.attachments = project.attachments.filter(({ id }) => here.has(id));
      for (const task of project.tasks) {
        task.attachmentIds = keep(task.attachmentIds);
        for (const subtask of task.subtasks) subtask.attachmentIds = keep(subtask.attachmentIds);
      }
    }
    return { snapshot, files };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'not_a_backup', 'That is not a Brain Dump backup, or it is damaged. Nothing was changed.');
  }
}
