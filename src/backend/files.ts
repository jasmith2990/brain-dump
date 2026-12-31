import type { SupabaseClient } from '@supabase/supabase-js';
import { contentType } from '../../shared/files.ts';
import type { Attachment } from '../../shared/types.ts';
import { SUPABASE_KEY, SUPABASE_URL } from '../config.ts';
import { AppError } from './errors.ts';
import { explain, unreachable } from './remote.ts';

const BUCKET = 'files';
const LINK_SECONDS = 3600;

/** Attached files: private objects at <owner or space>/<project>/<attachment>, opened with links that expire. */
export class Files {
  private readonly links = new Map<string, { url: Promise<string>; until: number }>();
  private readonly client: SupabaseClient;

  /** A shared space. Without one, the files belong to the account. */
  private readonly space: string | undefined;

  constructor(client: SupabaseClient, space?: string) {
    this.client = client;
    this.space = space;
  }

  private async session() {
    const { data } = await this.client.auth.getSession();
    if (!data.session) throw new AppError(401, 'signed_out', 'Sign in again to go on.');
    return data.session;
  }

  private async folder(projectId: string): Promise<string> {
    return `${this.space ?? (await this.session()).user.id}/${projectId}`;
  }

  private async path(projectId: string, id: string): Promise<string> {
    return `${await this.folder(projectId)}/${id}`;
  }

  /** The library cannot report progress, so this uses the older request API. */
  async upload(projectId: string, id: string, name: string, file: Blob, onProgress?: (fraction: number) => void): Promise<void> {
    const { access_token } = await this.session();
    const path = await this.path(projectId, id);
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`);
      xhr.setRequestHeader('apikey', SUPABASE_KEY);
      xhr.setRequestHeader('Authorization', `Bearer ${access_token}`);
      xhr.setRequestHeader('Content-Type', contentType(name));
      xhr.upload.onprogress = (event) => event.lengthComputable && onProgress?.(event.loaded / event.total);
      xhr.onerror = () => reject(unreachable());
      xhr.onload = () => {
        if (xhr.status < 300) return resolve();
        let message = 'The upload failed.';
        try {
          message = (JSON.parse(xhr.responseText) as { message?: string }).message ?? message;
        } catch {
          // The status is all there is.
        }
        reject(explain({ message }, xhr.status));
      };
      xhr.send(file);
    });
  }

  link(projectId: string, id: string): Promise<string> {
    const known = this.links.get(id);
    if (known && known.until > Date.now()) return known.url;
    const url = this.path(projectId, id).then(async (path) => {
      const { data, error } = await this.client.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS);
      if (error) throw error;
      return data.signedUrl;
    });
    this.links.set(id, { url, until: Date.now() + (LINK_SECONDS - 600) * 1000 });
    url.catch(() => this.links.delete(id));
    return url;
  }

  /** null when the file is not there. A new link each time, because Supabase may still hand out old copies on a known one. */
  async read(projectId: string, id: string): Promise<Blob | null> {
    const { data, error } = await this.client.storage.from(BUCKET).createSignedUrl(await this.path(projectId, id), 600);
    if (error) return null;
    const response = await fetch(`${data.signedUrl}&fresh=${Date.now()}`).catch(() => null);
    return response?.ok ? response.blob() : null;
  }

  /** The files a project really has. A download can still succeed from a cache after a file was deleted. */
  async list(projectId: string): Promise<Set<string>> {
    const found = new Set<string>();
    const folder = await this.folder(projectId);
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await this.client.storage.from(BUCKET).list(folder, { limit: 100, offset });
      if (error) throw explain(error, (error as { status?: number }).status);
      for (const { name } of data) found.add(name);
      if (data.length < 100) return found;
    }
  }

  async remove(projectId: string, attachments: Pick<Attachment, 'id'>[]): Promise<void> {
    if (attachments.length === 0) return;
    for (const { id } of attachments) this.links.delete(id);
    const paths = await Promise.all(attachments.map(({ id }) => this.path(projectId, id)));
    const { error } = await this.client.storage.from(BUCKET).remove(paths);
    if (error) throw explain(error, (error as { status?: number }).status);
  }
}
