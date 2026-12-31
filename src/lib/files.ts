import { useEffect, useState } from 'react';
import { files } from '../backend/index.ts';
import type { Attachment } from '../../shared/types.ts';

/** Links to a private file. They expire, so they are asked for when needed. Empty until then, null if that failed. */
export function useFileLink(projectId: string, { id, name }: Attachment): { view: string; download: string } | null {
  const [url, setUrl] = useState<string | null>('');
  useEffect(() => {
    let current = true;
    setUrl('');
    files.link(projectId, id).then(
      (link) => current && setUrl(link),
      () => current && setUrl(null),
    );
    return () => {
      current = false;
    };
  }, [projectId, id]);
  if (url === null) return null;
  return { view: url, download: url && `${url}&download=${encodeURIComponent(name)}` };
}
