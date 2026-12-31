import {
  Archive, ArrowLeft, Columns3, Ellipsis, FileBraces, FileText, FolderInput, List, RotateCcw, SlidersHorizontal, Trash2, Upload,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { LIMITS } from '../../../shared/constants.ts';
import { projectProgress } from '../../../shared/progress.ts';
import type { Project } from '../../../shared/types.ts';
import { Charge } from '../../components/Charge.tsx';
import { DueField } from '../../components/Due.tsx';
import { ImportanceMenu, importanceName, Slashes } from '../../components/Importance.tsx';
import { Menu, MenuItem, MenuLine } from '../../components/Menu.tsx';
import { NotesField } from '../../components/Notes.tsx';
import { Switcher } from '../../components/Switcher.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import { archiveProject, changeProject, changeSettings, changeTask, deleteProject } from '../../lib/actions.ts';
import { plural } from '../../lib/format.ts';
import { isTyping, useDraft, useHotkeys, useQuery, useTitle } from '../../lib/hooks.ts';
import { useApp, useProject, useSettings } from '../../lib/store.ts';
import { filesFromDrop, startUploads } from '../../lib/uploads.ts';
import { AddFromDump } from './AddFromDump.tsx';
import { exportBrief } from './brief.ts';
import { FilesPanel } from './FilesPanel.tsx';
import { LogPanel } from './LogPanel.tsx';
import { PhasesDialog } from './PhasesDialog.tsx';
import { PreviewDialog } from './PreviewDialog.tsx';
import { TaskBoard } from './TaskBoard.tsx';
import { TaskDrawer } from './TaskDrawer.tsx';

export default function ProjectPage({ id }: { id: string }) {
  const project = useProject(id);
  useTitle(project?.name ?? 'Project');
  if (project) return <Workspace project={project} />;
  return (
    <div className="px-5 py-20 text-center">
      <h1 className="font-stencil text-2xl">This project is gone</h1>
      <p className="mt-2 text-muted">It may have been deleted. Backups in Settings can bring it back.</p>
      <Link href="/projects" className="btn mt-5">
        All projects
      </Link>
    </div>
  );
}

function Workspace({ project }: { project: Project }) {
  const query = useQuery();
  const [, navigate] = useLocation();
  const { workView } = useSettings();
  const [adding, setAdding] = useState<string | null>(null);
  const [editingPhases, setEditingPhases] = useState(false);

  const view = query.get('view', 'work') as 'work' | 'files' | 'log';
  const taskId = query.get('task');
  const task = project.tasks.find((item) => item.id === taskId);

  // Files dropped or pasted while a task is open get linked to it as well.
  const attach = (files: File[]) => {
    startUploads(project.id, files, (attachmentId) => {
      if (!taskId) return;
      const current = useApp.getState().data.projects.find((item) => item.id === project.id)?.tasks.find((item) => item.id === taskId);
      if (current) void changeTask(project.id, taskId, { attachmentIds: [...current.attachmentIds, attachmentId] });
    });
    if (!task) query.set({ view: 'files' });
  };
  const dropping = useIncomingFiles(attach);

  useHotkeys((key) => {
    if (key === 'c') {
      query.set({ view: '' });
      setAdding(project.phases[0]!.id);
    } else if (key === 'd') query.set({ add: '1' });
    else if (key === 'v') void changeSettings({ workView: workView === 'board' ? 'list' : 'board' });
    else return false;
    return true;
  });

  return (
    <div className="mx-auto max-w-7xl px-3 pt-5 sm:px-5">
      <Link href="/projects" className="inline-flex min-h-9 items-center gap-1.5 font-cond font-semibold text-muted hover:text-volt pointer-coarse:min-h-11">
        <ArrowLeft size={17} aria-hidden /> Projects
      </Link>
      <Header project={project} onDeleted={() => navigate('/projects')} />

      <div className="mt-6 flex flex-wrap items-end gap-x-4 gap-y-3 sm:min-h-12.75 sm:border-b sm:border-line">
        <div className="min-w-0 flex-1 max-sm:border-b max-sm:border-line">
          <Tabs
            label="Parts of the project"
            value={view}
            items={[
              { key: 'work', label: 'Work', count: project.tasks.length },
              { key: 'files', label: 'Files', count: project.attachments.length },
              { key: 'log', label: 'Log', count: project.log.length },
            ]}
            onChange={(next) => query.set({ view: next === 'work' ? '' : next })}
          />
        </div>
        {view === 'work' && (
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full sm:pb-2">
            <button type="button" className="btn btn-main max-sm:flex-1" onClick={() => query.set({ add: '1' })}>
              <FolderInput size={18} aria-hidden /> Add from dump
            </button>
            <button type="button" className="btn" onClick={() => setEditingPhases(true)}>
              <SlidersHorizontal size={17} aria-hidden /> Phases
            </button>
            <Switcher
              label="Layout"
              value={workView}
              options={[
                { value: 'board', label: 'Board', icon: <Columns3 size={18} /> },
                { value: 'list', label: 'List', icon: <List size={18} /> },
              ]}
              onChange={(next) => void changeSettings({ workView: next })}
            />
          </div>
        )}
      </div>

      <div className="mt-4">
        {view === 'files' ? (
          <FilesPanel project={project} />
        ) : view === 'log' ? (
          <LogPanel project={project} />
        ) : (
          <TaskBoard project={project} layout={workView} adding={adding} onAdding={setAdding} onOpen={(next) => query.set({ task: next })} />
        )}
      </div>

      <TaskDrawer project={project} task={task} onClose={() => query.set({ task: '' })} />
      <AddFromDump project={project} open={query.get('add') !== ''} onClose={() => query.set({ add: '' })} />
      <PhasesDialog project={project} open={editingPhases} onClose={() => setEditingPhases(false)} />
      <PreviewDialog project={project} />
      {dropping && (
        <div className="anim-fade pointer-events-none fixed inset-0 z-60 grid place-items-center bg-[rgb(4_7_10/0.82)] p-6">
          <p className="cut grid justify-items-center gap-3 border-2 border-dashed border-[#00ff88] bg-[#0d1117] px-12 py-10 text-center font-cond text-2xl font-semibold text-[#e9f1ed]">
            <Upload size={40} className="text-[#00ff88]" aria-hidden />
            {task ? 'Drop to attach and link to this task' : `Drop to attach to ${project.name}`}
          </p>
        </div>
      )}
    </div>
  );
}

function Header({ project, onDeleted }: { project: Project; onDeleted: () => void }) {
  const { percent, doneTasks, totalTasks } = projectProgress(project);
  const change = (fields: Parameters<typeof changeProject>[1]) => void changeProject(project.id, fields);
  const name = useDraft(project.name, (next) => next.trim() && change({ name: next.trim() }));

  return (
    <header>
      {project.status === 'archived' && (
        <p className="cut mt-2 flex flex-wrap items-center gap-3 border border-line-strong px-4 py-2">
          <Archive size={18} className="text-muted" aria-hidden /> This project is archived.
          <button type="button" className="btn btn-small ml-auto" onClick={() => change({ status: 'active' })}>
            Make active again
          </button>
        </p>
      )}
      <div className="flex items-start gap-3">
        <h1 className="min-w-0 flex-1">
          <textarea
            aria-label="Project name"
            rows={1}
            className="bare grow -mx-2 w-[calc(100%+1rem)]! px-2 py-0.5 font-cond text-3xl leading-tight font-semibold sm:text-4xl"
            maxLength={LIMITS.title}
            value={name.value}
            onFocus={name.onFocus}
            onBlur={() => {
              name.onBlur();
              if (!name.value.trim()) name.set(project.name);
            }}
            onChange={(event) => name.set(event.target.value.replace(/\n/g, ' '))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== 'Escape') return;
              event.preventDefault();
              event.currentTarget.blur();
            }}
          />
        </h1>
        <div className="flex shrink-0 items-center gap-1 pt-1">
          <button type="button" className="btn max-sm:hidden" onClick={() => void exportBrief(project)}>
            <FileText size={18} aria-hidden /> Export brief
          </button>
          <Menu
            label="Project actions"
            trigger={
              <button type="button" className="icon-btn" aria-label="Project actions">
                <Ellipsis size={21} />
              </button>
            }
          >
            <MenuItem onSelect={() => void exportBrief(project)}>
              <FileText /> Export brief as Markdown
            </MenuItem>
            <MenuItem onSelect={() => void exportBrief(project, 'json')}>
              <FileBraces /> Export everything as JSON
            </MenuItem>
            <MenuLine />
            {project.status === 'active' ? (
              <MenuItem onSelect={() => void archiveProject(project)}>
                <Archive /> Archive
              </MenuItem>
            ) : (
              <MenuItem onSelect={() => change({ status: 'active' })}>
                <RotateCcw /> Make active again
              </MenuItem>
            )}
            <MenuItem danger onSelect={() => void deleteProject(project).then((done) => done && onDeleted())}>
              <Trash2 /> Delete
            </MenuItem>
          </Menu>
        </div>
      </div>

      <div className="mt-3 grid gap-x-12 gap-y-4 lg:grid-cols-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <ImportanceMenu value={project.importance} canClear={false} onChange={(importance) => importance && change({ importance })}>
              <button type="button" className="btn btn-small font-normal!" aria-label={`Priority: ${importanceName(project.importance)}`}>
                <Slashes level={project.importance} /> {importanceName(project.importance)}
              </button>
            </ImportanceMenu>
            <DueField value={project.dueDate} onChange={(dueDate) => change({ dueDate })} />
          </div>
          <div className="mt-4 flex items-center gap-4 sm:gap-5">
            <span className="font-stencil text-5xl leading-none tabular-nums sm:text-6xl">{percent}%</span>
            <div className="min-w-0 flex-1">
              <Charge percent={percent} label="Overall progress" height={18} />
              <p className="mt-1.5 text-muted">{totalTasks === 0 ? 'No tasks yet' : `${doneTasks} of ${plural(totalTasks, 'task')} done`}</p>
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <NotesField
            value={project.notes}
            onSave={(notes) => change({ notes })}
            label="Project notes"
            placeholder="What is this project about? Markdown works here."
            foldAt={96}
          />
        </div>
      </div>
    </header>
  );
}

/** Files coming in by drag and drop or from the clipboard, anywhere on the page. True while some hover over it. */
function useIncomingFiles(onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);

  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = 'copy';
      setOver(true);
    };
    const onDragLeave = (event: DragEvent) => {
      // Only leaving the window counts, not moving from one element to the next.
      if (event.relatedTarget === null) setOver(false);
    };
    const onDrop = (event: DragEvent) => {
      setOver(false);
      if (!hasFiles(event)) return;
      event.preventDefault();
      const files = filesFromDrop(event.dataTransfer!);
      if (files.length > 0) onFiles(files);
    };
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])];
      // Copying from Word or Excel puts a picture next to the text. While typing, the text is meant.
      if (files.length === 0 || (isTyping(event.target) && event.clipboardData?.types.includes('text/plain'))) return;
      event.preventDefault();
      onFiles(files.map(withUsefulName));
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  });

  return over;
}

/** Browsers call every pasted screenshot "image.png". */
function withUsefulName(file: File): File {
  const [, extension] = /^image\.(\w+)$/.exec(file.name) ?? [];
  if (!extension) return file;
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-');
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('');
  return new File([file], `Screenshot ${day} ${time}.${extension}`, { type: file.type });
}
