import { File, FileArchive, FileAudio, FileImage, FileText, FileVideo, Paperclip, Upload, X } from 'lucide-react';
import { Popover } from 'radix-ui';
import { type ReactNode, useRef } from 'react';
import { extensionOf, fileKind } from '../../../shared/files.ts';
import type { Project } from '../../../shared/types.ts';
import { startUploads } from '../../lib/uploads.ts';
import { setUi } from '../../lib/ui.ts';

export function FileIcon({ name, size = 18 }: { name: string; size?: number }) {
  const icons = { image: FileImage, pdf: FileText, markdown: FileText, text: FileText, video: FileVideo, audio: FileAudio, other: File };
  const Icon = /^(zip|7z|rar|gz|tar)$/.test(extensionOf(name)) ? FileArchive : icons[fileKind(name)];
  return <Icon size={size} aria-hidden className="shrink-0 text-steel" />;
}

/** Files of the project that a task or subtask refers to. */
export function LinkedFiles({ project, ids, onChange }: { project: Project; ids: string[]; onChange: (ids: string[]) => void }) {
  const files = project.attachments.filter((attachment) => ids.includes(attachment.id));
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {files.map((file) => (
        <li key={file.id} className="cut flex max-w-full items-center border border-line bg-well pl-2" style={{ '--cut': '5px' }}>
          <button
            type="button"
            className="flex min-w-0 items-center gap-1.5 py-1 hover:text-volt"
            onClick={() => setUi({ preview: { projectId: project.id, id: file.id } })}
          >
            <FileIcon name={file.name} size={16} />
            <span className="truncate">{file.name}</span>
          </button>
          <button
            type="button"
            aria-label={`Unlink ${file.name}`}
            title="Unlink. The file stays in the project."
            className="grid size-7 shrink-0 place-items-center text-faint hover:text-critical pointer-coarse:size-10"
            onClick={() => onChange(ids.filter((id) => id !== file.id))}
          >
            <X size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Pick from the project's files, or add a new one and link it in the same step. */
export function FilePicker({ project, ids, onChange, children }: { project: Project; ids: string[]; onChange: (ids: string[]) => void; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu anim-fade w-80 max-w-[calc(100vw-1.5rem)]" align="end" sideOffset={6} collisionPadding={10} aria-label="Link files">
          {project.attachments.length === 0 && <p className="px-2.5 py-2 text-muted">This project has no files yet.</p>}
          {project.attachments.map((file) => (
            <label key={file.id} className="menu-item hover:bg-panel">
              <input
                type="checkbox"
                checked={ids.includes(file.id)}
                onChange={(event) => onChange(event.target.checked ? [...ids, file.id] : ids.filter((id) => id !== file.id))}
              />
              <FileIcon name={file.name} />
              <span className="min-w-0 truncate">{file.name}</span>
            </label>
          ))}
          <button type="button" className="menu-item mt-1 border-t border-line hover:bg-panel" onClick={() => input.current?.click()}>
            <Upload size={18} aria-hidden /> Add a new file
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const added: string[] = [];
              startUploads(project.id, [...(event.target.files ?? [])], (id) => {
                added.push(id);
                onChange([...ids, ...added]);
              });
              event.target.value = '';
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export const ClipButton = ({ label, ...props }: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" className="icon-btn" aria-label={label} title={label} {...props}>
    <Paperclip size={17} />
  </button>
);
