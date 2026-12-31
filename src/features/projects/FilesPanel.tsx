import { CloudOff, Download, Ellipsis, Pencil, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fileKind, formatSize } from '../../../shared/files.ts';
import type { Attachment, Project } from '../../../shared/types.ts';
import { Menu, MenuItem, MenuLine } from '../../components/Menu.tsx';
import { attempt } from '../../lib/actions.ts';
import { api } from '../../lib/api.ts';
import { formatDate, plural } from '../../lib/format.ts';
import { useFileLink } from '../../lib/files.ts';
import { send, useApp } from '../../lib/store.ts';
import { ask, setUi, toast } from '../../lib/ui.ts';
import { dismissUpload, startUploads, useUploads } from '../../lib/uploads.ts';
import { FileIcon } from './FileLinks.tsx';

export async function deleteFile(project: Project, file: Attachment): Promise<boolean> {
  const uses = linksTo(project, file.id);
  const yes = await ask({
    title: `Delete ${file.name}?`,
    body: `${uses > 0 ? `It is also unlinked from ${plural(uses, 'task')}. ` : ''}This cannot be undone.`,
    action: 'Delete file',
  });
  if (!yes) return false;
  const done = await attempt(send(() => api.deleteFile(project.id, file.id)));
  if (done) toast(`Deleted ${file.name}`);
  return done !== null;
}

const linksTo = (project: Project, id: string) =>
  project.tasks.filter((task) => task.attachmentIds.includes(id) || task.subtasks.some((subtask) => subtask.attachmentIds.includes(id))).length;

export function FilesPanel({ project }: { project: Project }) {
  const input = useRef<HTMLInputElement>(null);
  const uploads = useUploads((state) => state.items).filter((upload) => upload.projectId === project.id);
  const maxUploadMb = useApp((state) => state.maxUploadMb);
  const files = [...project.attachments].sort((a, b) => b.addedAt.localeCompare(a.addedAt));

  return (
    <div>
      <button
        type="button"
        className="cut flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 border border-dashed border-line-strong px-4 py-6 text-muted hover:border-volt-deep hover:text-ink"
        onClick={() => input.current?.click()}
      >
        <Upload size={22} aria-hidden />
        <span>
          <span className="font-cond text-lg font-semibold text-volt">Choose files</span>
          <span className="pointer-coarse:hidden"> or drop them anywhere on this page. Pasting a screenshot works too.</span>
        </span>
        <span className="text-[0.9375rem] text-faint">Up to {maxUploadMb} MB each</span>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(event) => {
          startUploads(project.id, [...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />

      {uploads.length > 0 && (
        <ul className="mt-4 grid gap-2" aria-label="Uploads">
          {uploads.map((upload) => (
            <li key={upload.id} className="cut border border-line bg-panel px-4 py-2.5">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate">{upload.name}</span>
                {upload.error ? (
                  <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismissUpload(upload.id)}>
                    <X size={17} />
                  </button>
                ) : (
                  <span className="text-muted tabular-nums">
                    {Math.round(upload.progress * 100)}% of {formatSize(upload.size)}
                  </span>
                )}
              </div>
              {upload.error ? (
                <p className="text-critical">{upload.error}</p>
              ) : (
                <span className="charge mt-1.5" style={{ '--charge-height': '6px' }}>
                  <span style={{ width: `${upload.progress * 100}%` }} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {files.map((file) => (
            <FileCard key={file.id} project={project} file={file} />
          ))}
        </ul>
      )}
    </div>
  );
}

function FileCard({ project, file }: { project: Project; file: Attachment }) {
  const [renaming, setRenaming] = useState(false);
  const uses = linksTo(project, file.id);
  const link = useFileLink(project.id, file);

  return (
    <li className="cut group relative flex flex-col overflow-clip border border-line bg-panel hover:border-line-strong">
      <button
        type="button"
        aria-label={`Preview ${file.name}`}
        className="grid aspect-[4/3] w-full place-items-center overflow-hidden border-b border-line bg-well"
        onClick={() => setUi({ preview: { projectId: project.id, id: file.id } })}
      >
        {link === null ? (
          <CloudOff size={32} className="text-high" aria-hidden />
        ) : fileKind(file.name) === 'image' && link.view ? (
          <img src={link.view} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
        ) : /^(text|markdown)$/.test(fileKind(file.name)) ? (
          <FirstLines url={link.view} file={file} />
        ) : (
          <FileIcon name={file.name} size={38} />
        )}
      </button>
      <div className="flex flex-1 items-start gap-1 py-2 pr-1 pl-3">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <RenameField project={project} file={file} onDone={() => setRenaming(false)} />
          ) : (
            <p className="leading-snug font-medium [overflow-wrap:anywhere]">{file.name}</p>
          )}
          <p className={`mt-0.5 text-[0.9375rem] ${link ? 'text-muted' : 'text-high'}`}>
            {link ? `${formatSize(file.size)}, ${formatDate(new Date(file.addedAt))}` : 'This file cannot be reached right now.'}
          </p>
          {uses > 0 && <p className="text-[0.9375rem] text-muted">Linked to {plural(uses, 'task')}</p>}
        </div>
        <Menu
          label={`Actions for ${file.name}`}
          trigger={
            <button type="button" className="icon-btn" aria-label={`Actions for ${file.name}`}>
              <Ellipsis size={19} />
            </button>
          }
        >
          {link?.download && (
            <>
              <MenuItem onSelect={() => window.location.assign(link.download)}>
                <Download /> Download
              </MenuItem>
              <MenuItem onSelect={() => setTimeout(() => setRenaming(true), 50)}>
                <Pencil /> Rename
              </MenuItem>
              <MenuLine />
            </>
          )}
          <MenuItem danger onSelect={() => void deleteFile(project, file)}>
            <Trash2 /> Delete
          </MenuItem>
        </Menu>
      </div>
    </li>
  );
}

const PEEK = 700;

function FirstLines({ url, file }: { url: string; file: Attachment }) {
  const [text, setText] = useState('');
  const isLong = file.size > PEEK;
  useEffect(() => {
    if (!url) return;
    let current = true;
    fetch(url, isLong ? { headers: { Range: `bytes=0-${PEEK - 1}` } } : {})
      .then((response) => (response.ok ? response.text() : ''))
      .then((start) => current && setText(start), () => {});
    return () => {
      current = false;
    };
  }, [url, isLong]);

  if (!text.trim()) return <FileIcon name={file.name} size={38} />;
  return <span className="h-full w-full overflow-hidden px-3 py-2 text-left font-mono text-[0.6875rem] leading-relaxed whitespace-pre text-muted">{text}</span>;
}

function RenameField({ project, file, onDone }: { project: Project; file: Attachment; onDone: () => void }) {
  const [name, setName] = useState(file.name);
  const save = async () => {
    onDone();
    if (name.trim() && name !== file.name) await attempt(send(() => api.renameFile(project.id, file.id, name)));
  };
  return (
    <input
      autoFocus
      aria-label="File name"
      className="field px-2 py-1"
      value={name}
      onFocus={(event) => {
        // Everything but the extension, like a file manager does.
        const dot = file.name.lastIndexOf('.');
        event.target.setSelectionRange(0, dot > 0 ? dot : file.name.length);
      }}
      onChange={(event) => setName(event.target.value)}
      onBlur={() => void save()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') onDone();
      }}
    />
  );
}
