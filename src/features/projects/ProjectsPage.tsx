import { Archive, Ellipsis, FolderInput, LayoutGrid, List, Paperclip, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { LIMITS } from '../../../shared/constants.ts';
import { projectProgress } from '../../../shared/progress.ts';
import { importanceRank } from '../../../shared/thoughts.ts';
import type { Project } from '../../../shared/types.ts';
import { Charge } from '../../components/Charge.tsx';
import { DueLabel } from '../../components/Due.tsx';
import { ImportanceBadge, importanceName, Slashes } from '../../components/Importance.tsx';
import { Menu, MenuItem, MenuLine } from '../../components/Menu.tsx';
import { Modal } from '../../components/Overlay.tsx';
import { Switcher } from '../../components/Switcher.tsx';
import { archiveProject, changeProject, changeSettings, createProject, deleteProject } from '../../lib/actions.ts';
import { formatAge, plural } from '../../lib/format.ts';
import { useHotkeys, useNow, useQuery, useTitle } from '../../lib/hooks.ts';
import { useProjects, useSettings } from '../../lib/store.ts';

const byDue = (a: Project, b: Project) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
const byRecent = (a: Project, b: Project) => b.updatedAt.localeCompare(a.updatedAt);
const ORDERS: Record<string, (a: Project, b: Project) => number> = {
  importance: (a, b) => importanceRank(a.importance) - importanceRank(b.importance) || byDue(a, b) || byRecent(a, b),
  due: (a, b) => byDue(a, b) || byRecent(a, b),
  recent: byRecent,
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
};

export default function ProjectsPage() {
  useTitle('Projects');
  const projects = useProjects();
  const { projectsView } = useSettings();
  const query = useQuery();
  const [, navigate] = useLocation();
  const archived = query.get('show') === 'archived';
  const naming = query.get('new') !== '';
  const sort = query.get('sort', 'importance');

  const count = (status: Project['status']) => projects.filter((project) => project.status === status).length;
  const shown = projects
    .filter((project) => project.status === (archived ? 'archived' : 'active'))
    .sort(ORDERS[sort] ?? ORDERS.importance);

  useHotkeys((key) => {
    if (key !== 'c') return false;
    query.set({ new: '1' });
    return true;
  });

  return (
    <div className="mx-auto max-w-7xl px-3 pt-8 sm:px-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-stencil text-3xl tracking-wide">Projects</h1>
        <button type="button" className="btn btn-main" onClick={() => query.set({ new: '1' })}>
          <Plus size={18} strokeWidth={2.6} aria-hidden /> New project
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Switcher
          label="Which projects"
          value={archived ? 'archived' : 'active'}
          options={[
            { value: 'active', label: `Active ${count('active')}` },
            { value: 'archived', label: `Archived ${count('archived')}` },
          ]}
          onChange={(next) => query.set({ show: next === 'archived' ? next : '' })}
        />
        <select aria-label="Sort by" className="field ml-auto w-auto!" value={sort} onChange={(event) => query.set({ sort: event.target.value })}>
          <option value="importance">Most important first</option>
          <option value="due">Due first</option>
          <option value="recent">Recently changed first</option>
          <option value="name">By name</option>
        </select>
        <Switcher
          label="Layout"
          value={projectsView}
          options={[
            { value: 'cards', label: 'Cards', icon: <LayoutGrid size={18} /> },
            { value: 'list', label: 'List', icon: <List size={18} /> },
          ]}
          onChange={(next) => void changeSettings({ projectsView: next })}
        />
      </div>

      {shown.length === 0 ? (
        <div className="py-20 text-center">
          <p className="text-lg text-muted">{archived ? 'No archived projects.' : 'No projects yet. Promote a thought from the inbox, or start one from scratch.'}</p>
        </div>
      ) : projectsView === 'cards' ? (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </ul>
      ) : (
        <ProjectTable projects={shown} />
      )}

      <Modal open={naming} onClose={() => query.set({ new: '' })} title="New project" width="max-w-md">
        <NewProject onCreated={(id) => navigate(`/projects/${id}`)} />
      </Modal>
    </div>
  );
}

function NewProject({ onCreated }: { onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex gap-2 px-5 pb-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        const id = await createProject(name);
        setBusy(false);
        if (id) onCreated(id);
      }}
    >
      <input autoFocus aria-label="Name" placeholder="Name" className="field min-w-0" maxLength={LIMITS.title} value={name} onChange={(event) => setName(event.target.value)} />
      <button type="submit" className="btn btn-main" disabled={busy || !name.trim()}>
        Create
      </button>
    </form>
  );
}

function ProjectMenu({ project }: { project: Project }) {
  const [, navigate] = useLocation();
  return (
    <Menu
      label={`Actions for ${project.name}`}
      trigger={
        <button type="button" className="icon-btn relative z-10" aria-label={`Actions for ${project.name}`}>
          <Ellipsis size={20} />
        </button>
      }
    >
      <MenuItem onSelect={() => navigate(`/projects/${project.id}?add=1`)}>
        <FolderInput /> Add from the dump
      </MenuItem>
      {project.status === 'active' ? (
        <MenuItem onSelect={() => void archiveProject(project)}>
          <Archive /> Archive
        </MenuItem>
      ) : (
        <MenuItem onSelect={() => void changeProject(project.id, { status: 'active' })}>
          <RotateCcw /> Make active again
        </MenuItem>
      )}
      <MenuLine />
      <MenuItem danger onSelect={() => void deleteProject(project)}>
        <Trash2 /> Delete
      </MenuItem>
    </Menu>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const { percent, doneTasks, totalTasks, phases } = projectProgress(project);
  return (
    <li className="cut group relative flex flex-col border border-line bg-panel p-5 hover:border-volt-deep" style={{ '--cut': '14px' }}>
      <div className="-mt-1.5 -mr-2 flex items-center justify-between">
        <ImportanceBadge level={project.importance} />
        <ProjectMenu project={project} />
      </div>
      <div>
        <h2 className="font-cond text-xl leading-tight font-semibold [overflow-wrap:anywhere]">
          {/* The link covers the whole card, except for the menu. */}
          <Link href={`/projects/${project.id}`} className="outline-none before:absolute before:inset-0 before:z-1 focus-visible:before:outline-2 focus-visible:before:outline-volt">
            {project.name}
          </Link>
        </h2>
      </div>

      <div className="mt-4 flex items-end gap-4">
        <span className="font-stencil text-4xl leading-none tabular-nums">{percent}%</span>
        <span className="min-w-0 flex-1 pb-0.5 text-right text-muted">
          {project.dueDate && <DueLabel day={project.dueDate} done={percent === 100} />}
        </span>
      </div>
      <div className="mt-3">
        <Charge percent={percent} label={`${project.name}: overall progress`} height={12} />
      </div>

      <dl className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[0.9375rem]">
        {phases
          .filter(({ tasks }) => tasks > 0)
          .map(({ phase, tasks }) => (
            <div key={phase.id} className="flex gap-1.5">
              <dt className="text-muted">{phase.name}</dt>
              <dd className={`font-semibold tabular-nums ${phase.isDone ? 'text-volt' : ''}`}>{tasks}</dd>
            </div>
          ))}
        {totalTasks === 0 && <span className="text-muted">No tasks yet</span>}
      </dl>
      <p className="mt-auto flex items-center gap-4 pt-3 text-[0.9375rem] text-muted">
        {totalTasks > 0 && (
          <span>
            {doneTasks} of {plural(totalTasks, 'task')} done
          </span>
        )}
        {project.attachments.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <Paperclip size={15} aria-hidden /> {project.attachments.length}
          </span>
        )}
      </p>
    </li>
  );
}

function ProjectTable({ projects }: { projects: Project[] }) {
  const now = useNow();
  return (
    <ul className="cut mt-5 divide-y divide-line overflow-clip border border-line bg-panel">
      {projects.map((project) => {
        const { percent, doneTasks, totalTasks } = projectProgress(project);
        return (
          <li key={project.id} className="relative flex items-center gap-4 px-4 py-3 hover:bg-raised">
            <span title={importanceName(project.importance)}>
              <Slashes level={project.importance} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-cond text-lg leading-tight font-semibold">
                <Link href={`/projects/${project.id}`} className="outline-none before:absolute before:inset-0 before:z-1 focus-visible:before:outline-2 focus-visible:before:-outline-offset-2 focus-visible:before:outline-volt">
                  {project.name}
                </Link>
              </h2>
              <p className="text-[0.9375rem] text-muted">
                {totalTasks === 0 ? 'No tasks yet' : `${doneTasks} of ${plural(totalTasks, 'task')} done`}
                <span className="max-sm:hidden">, changed {formatAge(project.updatedAt, now)}{formatAge(project.updatedAt, now) === 'just now' ? '' : ' ago'}</span>
              </p>
            </div>
            <span className="max-md:hidden">{project.dueDate && <DueLabel day={project.dueDate} done={percent === 100} />}</span>
            <span className="w-40 max-sm:w-16">
              <Charge percent={percent} label={`${project.name}: overall progress`} />
            </span>
            <span className="w-14 text-right font-stencil text-lg tabular-nums">{percent}%</span>
            <ProjectMenu project={project} />
          </li>
        );
      })}
    </ul>
  );
}
