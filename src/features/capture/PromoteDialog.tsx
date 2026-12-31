import { CornerDownLeft, FolderPlus, Lightbulb } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { LIMITS } from '../../../shared/constants.ts';
import { projectProgress } from '../../../shared/progress.ts';
import { titleOf } from '../../../shared/thoughts.ts';
import type { Project } from '../../../shared/types.ts';
import { Slashes } from '../../components/Importance.tsx';
import { Modal } from '../../components/Overlay.tsx';
import type { PromoteTarget } from '../../lib/api.ts';
import { promote } from '../../lib/actions.ts';
import { plural } from '../../lib/format.ts';
import { useProjects, useThoughts } from '../../lib/store.ts';
import { setUi, useUi } from '../../lib/ui.ts';

export function PromoteDialog() {
  const ids = useUi((state) => state.promoting);
  const close = () => setUi({ promoting: null });
  return (
    <Modal open={ids !== null} onClose={close} title={ids && ids.length > 1 ? `Promote ${ids.length} thoughts` : 'Promote thought'} width="max-w-xl">
      {ids && <PromoteForm ids={ids} onDone={close} />}
    </Modal>
  );
}

interface Option {
  key: string;
  icon: ReactNode;
  label: ReactNode;
  detail: string;
  project?: Project;
  target: PromoteTarget;
}

function PromoteForm({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const thoughts = useThoughts().filter((thought) => ids.includes(thought.id));
  const projects = useProjects();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [phaseId, setPhaseId] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const options = useMemo(() => {
    const wanted = query.trim();
    const words = wanted.toLowerCase().split(/\s+/);
    const matches = projects
      .filter((project) => project.status === 'active' && words.every((word) => project.name.toLowerCase().includes(word)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const existing = matches.map(
      (project): Option => ({
        key: project.id,
        icon: <Slashes level={project.importance} />,
        label: project.name,
        detail: `${plural(project.tasks.length, 'task')}, ${projectProgress(project).percent}%`,
        project,
        target: { kind: 'existing', projectId: project.id },
      }),
    );
    const extra: Option[] = [];
    if (wanted && !matches.some((project) => project.name.toLowerCase() === wanted.toLowerCase())) {
      extra.push({
        key: 'new',
        icon: <FolderPlus size={19} />,
        label: <>Create “{wanted}”</>,
        detail: ids.length > 1 ? 'with these as tasks' : 'with this as a task',
        target: { kind: 'new', name: wanted.slice(0, LIMITS.title) },
      });
    }
    if (ids.length === 1 && !wanted) {
      extra.push({
        key: 'convert',
        icon: <Lightbulb size={19} />,
        label: 'Make this thought its own project',
        detail: 'the thought becomes the title',
        target: { kind: 'convert' },
      });
    }
    return [...existing, ...extra];
  }, [projects, query, ids.length]);

  const index = Math.min(active, options.length - 1);
  const current = options[index];
  const phases = current?.project?.phases ?? [];
  const phase = phases.find((item) => item.id === phaseId) ?? phases[0];

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const go = (option: Option | undefined) => {
    if (!option) return;
    const { target } = option;
    onDone();
    void promote(ids, target.kind === 'existing' && option === current && phase ? { ...target, phaseId: phase.id } : target);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0 && options.length > 0) {
      event.preventDefault();
      setActive((index + step + options.length) % options.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(current);
    }
  };

  const [first] = thoughts;
  return (
    <div className="flex min-h-0 flex-col px-5 pb-5">
      {thoughts.length === 1 && first && <p className="mb-3 line-clamp-2 text-muted [overflow-wrap:anywhere]">{titleOf(first.text)}</p>}
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="promote-options"
        aria-activedescendant={current ? `promote-${current.key}` : undefined}
        aria-label="Find a project or name a new one"
        placeholder="Find a project or name a new one"
        className="field text-lg"
        value={query}
        maxLength={LIMITS.title}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul ref={list} id="promote-options" role="listbox" aria-label="Projects" className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {options.map((option, i) => (
          <li
            key={option.key}
            id={`promote-${option.key}`}
            role="option"
            aria-selected={i === index}
            className="menu-item py-2.5!"
            onMouseMove={() => i !== index && setActive(i)}
            onClick={() => go(option)}
          >
            <span className="grid w-7 shrink-0 place-items-center text-muted">{option.icon}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{option.label}</span>
            <span className="shrink-0 text-[0.9375rem] text-muted max-sm:hidden">{option.detail}</span>
          </li>
        ))}
        {options.length === 0 && <li className="px-2.5 py-3 text-muted">No projects yet. Type a name to create the first one.</li>}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {phase && (
          <label className="flex items-center gap-2 text-muted">
            Phase
            <select className="field w-auto! py-1.5" value={phase.id} onChange={(event) => setPhaseId(event.target.value)}>
              {phases.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="btn btn-main ml-auto" disabled={!current} onClick={() => go(current)}>
          Promote <CornerDownLeft size={17} aria-hidden />
        </button>
      </div>
    </div>
  );
}
