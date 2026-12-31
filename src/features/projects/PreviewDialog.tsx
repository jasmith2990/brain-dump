import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useState } from 'react';
import { fileKind, formatSize } from '../../../shared/files.ts';
import type { Attachment, Project } from '../../../shared/types.ts';
import { Formatted } from '../../components/Notes.tsx';
import { useFileLink } from '../../lib/files.ts';
import { setUi, useUi } from '../../lib/ui.ts';

/** Longer text files are cut off here. The whole file is a click away. */
const MAX_TEXT = 400_000;

export function PreviewDialog({ project }: { project: Project }) {
  const preview = useUi((state) => state.preview);
  const files = [...project.attachments].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const index = preview?.projectId === project.id ? files.findIndex((file) => file.id === preview.id) : -1;
  const file = files[index];
  const close = () => setUi({ preview: null });
  const step = (by: number) => setUi({ preview: { projectId: project.id, id: files[(index + by + files.length) % files.length]!.id } });
  useEffect(() => close, []);

  return (
    <Dialog.Root open={file !== undefined} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-50 bg-[rgb(4_7_10/0.88)]" />
        {file && (
          <Dialog.Content
            aria-describedby={undefined}
            className="anim-fade fixed inset-0 z-50 flex flex-col outline-none sm:inset-4"
            onKeyDown={(event) => {
              if (files.length < 2 || (event.target as HTMLElement).closest('video, audio')) return;
              if (event.key === 'ArrowRight') step(1);
              if (event.key === 'ArrowLeft') step(-1);
            }}
          >
            <div className="flex items-center gap-2 border border-line bg-panel px-3 py-2 sm:px-4">
              <Dialog.Title className="min-w-0 flex-1 truncate font-cond text-lg font-semibold">{file.name}</Dialog.Title>
              <span className="shrink-0 text-muted max-sm:hidden">{formatSize(file.size)}</span>
              {files.length > 1 && (
                <>
                  <button type="button" className="icon-btn" aria-label="Previous file" onClick={() => step(-1)}>
                    <ChevronLeft size={21} />
                  </button>
                  <button type="button" className="icon-btn" aria-label="Next file" onClick={() => step(1)}>
                    <ChevronRight size={21} />
                  </button>
                </>
              )}
              <FileLinks key={file.id} project={project} file={file} />
              <Dialog.Close className="icon-btn" aria-label="Close">
                <X size={21} />
              </Dialog.Close>
            </div>
            <div className="grid min-h-0 flex-1 place-items-center overflow-auto border border-t-0 border-line bg-bg">
              <FileView key={file.id} project={project} file={file} />
            </div>
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function FileLinks({ project, file }: { project: Project; file: Attachment }) {
  const link = useFileLink(project.id, file);
  if (!link?.view) return null;
  return (
    <>
      {fileKind(file.name) !== 'other' && (
        <a className="icon-btn" href={link.view} target="_blank" rel="noreferrer" aria-label="Open in a new tab" title="Open in a new tab">
          <ExternalLink size={19} />
        </a>
      )}
      <a className="icon-btn" href={link.download} aria-label="Download" title="Download">
        <Download size={19} />
      </a>
    </>
  );
}

function FileView({ project, file }: { project: Project; file: Attachment }) {
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const link = useFileLink(project.id, file);
  const kind = fileKind(file.name);
  // Without a viewer of its own, a browser would download the PDF as soon as this opens.
  const noViewer = kind === 'pdf' && navigator.pdfViewerEnabled === false;

  if (link && !link.view) return <p className="text-muted">Loading…</p>;
  if (!link || failed || kind === 'other' || noViewer) {
    return (
      <div className="p-8 text-center">
        <p className="text-lg">
          {!link || failed ? 'This file could not be shown.' : noViewer ? 'This browser cannot show PDFs here.' : 'There is no preview for this kind of file.'}
        </p>
        {link && (
          <a className="btn mt-4" href={link.download}>
            <Download size={18} aria-hidden /> Download
          </a>
        )}
      </div>
    );
  }
  const url = link.view;
  switch (kind) {
    case 'image':
      return <img src={url} alt={file.name} draggable={false} className="max-h-full max-w-full object-contain p-2" onError={fail} />;
    case 'pdf':
      return <iframe src={url} title={file.name} className="h-full w-full bg-raised" />;
    case 'video':
      return <video src={url} controls className="max-h-full max-w-full" onError={fail} />;
    case 'audio':
      return <audio src={url} controls className="w-[min(90%,32rem)]" onError={fail} />;
    default:
      return <TextView url={url} size={file.size} isMarkdown={kind === 'markdown'} onFail={fail} />;
  }
}

function TextView({ url, size, isMarkdown, onFail }: { url: string; size: number; isMarkdown: boolean; onFail: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const isCut = size > MAX_TEXT;
  useEffect(() => {
    const abort = new AbortController();
    fetch(url, { signal: abort.signal, ...(isCut && { headers: { Range: `bytes=0-${MAX_TEXT - 1}` } }) })
      .then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
      .then(setText)
      .catch(() => abort.signal.aborted || onFail());
    return () => abort.abort();
  }, [url, isCut, onFail]);

  if (text === null) return <p className="text-muted">Loading…</p>;
  return (
    <div className="h-full w-full max-w-4xl px-4 py-6 sm:px-8">
      {isMarkdown ? <Formatted text={text} /> : <pre className="font-mono text-[0.9375rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</pre>}
      {text === '' && <p className="text-muted">This file is empty.</p>}
      {isCut && <p className="mt-6 pb-6 text-muted">Only the beginning is shown. Download the file to see all of it.</p>}
    </div>
  );
}
