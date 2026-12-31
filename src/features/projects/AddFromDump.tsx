import { FolderInput, Search } from 'lucide-react';
import { useState } from 'react';
import { LIMITS } from '../../../shared/constants.ts';
import { importanceRank, isWaiting, titleOf } from '../../../shared/thoughts.ts';
import type { Project } from '../../../shared/types.ts';
import { importanceName, Slashes } from '../../components/Importance.tsx';
import { Sheet, SheetClose } from '../../components/Overlay.tsx';
import { Tag } from '../../components/Tags.tsx';
import { createTask, promote } from '../../lib/actions.ts';
import { feedback } from '../../lib/feedback.ts';
import { formatAge, plural } from '../../lib/format.ts';
import { useHasKeyboard, useNow } from '../../lib/hooks.ts';
import { useThoughts } from '../../lib/store.ts';

/** Pulls thoughts from the dump into this project, or takes in a new one on the spot. */
export function AddFromDump({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={`Add to ${project.name}`}>
      <Picker project={project} onClose={onClose} />
    </Sheet>
  );
}

function Picker({ project, onClose }: { project: Project; onClose: () => void }) {
  const now = useNow();
  const hasKeyboard = useHasKeyboard();
  const waiting = useThoughts().filter((thought) => isWaiting(thought, now));
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [phaseId, setPhaseId] = useState(project.phases[0]!.id);
  const phase = project.phases.find((item) => item.id === phaseId) ?? project.phases[0]!;

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = waiting
    .filter((thought) => words.every((word) => thought.text.toLowerCase().includes(word) || thought.tags.some((tag) => `#${tag}`.includes(word))))
    .sort((a, b) => importanceRank(a.importance) - importanceRank(b.importance) || b.createdAt.localeCompare(a.createdAt));
  const ids = chosen.filter((id) => waiting.some((thought) => thought.id === id));

  const toggle = (id: string) => setChosen(ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]);

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 sm:px-6">
        <h2 className="font-cond text-xl font-semibold">Add to</h2>
        <select aria-label="Phase" className="field w-auto! min-w-0 py-1.5" value={phase.id} onChange={(event) => setPhaseId(event.target.value)}>
          {project.phases.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <span className="ml-auto" />
        <SheetClose />
      </div>

      <div className="border-b border-line px-4 py-4 sm:px-6">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const text = title.trim();
            if (!text) return;
            setTitle('');
            feedback('dump');
            void createTask(project.id, text, phase.id);
          }}
        >
          <input
            autoFocus={hasKeyboard}
            aria-label="New item"
            placeholder="Something new"
            className="field min-w-0"
            maxLength={LIMITS.title}
            enterKeyHint="done"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <button type="submit" className="btn" disabled={!title.trim()}>
            Add
          </button>
        </form>
      </div>

      {waiting.length > 0 && (
        <div className="flex items-center gap-3 px-4 pt-4 pb-2 sm:px-6">
          <h3 className="font-cond text-lg font-semibold">
            From the dump <span className="text-muted tabular-nums">{waiting.length}</span>
          </h3>
          <div className="relative ml-auto w-1/2 max-w-64">
            <Search size={17} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
            <input type="search" aria-label="Search the dump" placeholder="Search" className="field py-1.5! pl-9!" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </div>
      )}
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 sm:px-4">
        {shown.map((thought) => (
          <li key={thought.id}>
            <label className={`cut flex items-start gap-3 px-2 py-2.5 hover:bg-raised ${ids.includes(thought.id) ? 'bg-[color-mix(in_oklab,var(--volt-deep)_14%,transparent)]' : ''}`}>
              <input type="checkbox" className="mt-0.5" checked={ids.includes(thought.id)} onChange={() => toggle(thought.id)} />
              <span className="pt-1" title={importanceName(thought.importance)}>
                <Slashes level={thought.importance} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="leading-snug font-medium [overflow-wrap:anywhere]">{titleOf(thought.text)}</span>
                <span className="flex flex-wrap gap-x-3 text-[0.9375rem] text-muted">
                  {formatAge(thought.createdAt, now)}
                  {thought.tags.map((tag) => (
                    <Tag key={tag} name={tag} />
                  ))}
                </span>
              </span>
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2 py-4 text-muted">{waiting.length === 0 ? 'The dump is empty right now.' : 'Nothing in the dump matches.'}</li>}
      </ul>

      <div className="flex border-t border-line px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6">
        <button
          type="button"
          className="btn btn-main ml-auto"
          disabled={ids.length === 0}
          onClick={() => {
            onClose();
            void promote(ids, { kind: 'existing', projectId: project.id, phaseId: phase.id });
          }}
        >
          <FolderInput size={18} aria-hidden /> {ids.length === 0 ? 'Add selected' : `Add ${plural(ids.length, 'thought')}`}
        </button>
      </div>
    </>
  );
}
