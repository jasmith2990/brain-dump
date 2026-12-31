import { AlarmClock, Archive, ArrowLeft, ArrowRight, CalendarCheck, Check, FolderInput, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { IMPORTANCE, STALE_AFTER_DAYS } from '../../../shared/constants.ts';
import { daysUntil } from '../../../shared/dates.ts';
import { ageInDays, detailsOf, reviewReason, titleOf } from '../../../shared/thoughts.ts';
import type { Project, Task, Thought } from '../../../shared/types.ts';
import { Charge } from '../../components/Charge.tsx';
import { DueLabel } from '../../components/Due.tsx';
import { ImportancePicker, Slashes } from '../../components/Importance.tsx';
import { Formatted } from '../../components/Notes.tsx';
import { Tag } from '../../components/Tags.tsx';
import { archive, keep, remove, setImportance, setTaskDone } from '../../lib/actions.ts';
import { formatDate, plural } from '../../lib/format.ts';
import { useHasKeyboard, useHotkeys, useNow, useTitle } from '../../lib/hooks.ts';
import { useProjects, useThoughts } from '../../lib/store.ts';
import { setUi, useUi } from '../../lib/ui.ts';
import { BrainStage } from '../home/BrainStage.tsx';

export default function ReviewPage() {
  const now = useNow();
  const thoughts = useThoughts();
  const [position, setPosition] = useState(0);
  /** Largest number seen since the page was opened, so progress counts from there. */
  const [total, setTotal] = useState(0);

  const queue = useMemo(
    () =>
      thoughts
        .filter((thought) => reviewReason(thought, now))
        .sort((a, b) => (reviewReason(a, now) === 'woke' ? 0 : 1) - (reviewReason(b, now) === 'woke' ? 0 : 1) || a.createdAt.localeCompare(b.createdAt)),
    [thoughts, now],
  );
  if (queue.length > total) setTotal(queue.length);
  useTitle(queue.length > 0 ? `Review (${queue.length})` : 'Review');

  const index = Math.min(position, Math.max(0, queue.length - 1));
  const thought = queue[index];
  const step = (by: number) => queue.length > 0 && setPosition((index + by + queue.length) % queue.length);

  useHotkeys((key) => {
    if (!thought) return false;
    const ids = [thought.id];
    if (/^[0-5]$/.test(key)) {
      void setImportance(ids, key === '0' ? null : IMPORTANCE[Number(key) - 1]!);
      return true;
    }
    const actions: Record<string, () => unknown> = {
      p: () => setUi({ promoting: ids }),
      s: () => setUi({ snoozing: ids }),
      e: () => archive(ids),
      k: () => keep(ids),
      Delete: () => remove(ids),
      ArrowRight: () => step(1),
      ArrowLeft: () => step(-1),
    };
    if (!actions[key]) return false;
    void actions[key]();
    return true;
  });

  const handled = Math.max(0, total - queue.length);
  return (
    <div className="mx-auto max-w-4xl px-3 pt-8 sm:px-5">
      <h1 className="font-stencil text-3xl tracking-wide">Daily review</h1>
      {thought ? (
        <>
          <p className="mt-1 text-muted">
            {plural(queue.length, 'thought')} waiting for a decision. Anything that sits for more than {STALE_AFTER_DAYS} days ends up here.
          </p>
          <div className="mt-4 flex items-center gap-4">
            <span className="flex-1">
              <Charge percent={total === 0 ? 0 : Math.round((handled / total) * 100)} label="Reviewed" height={12} />
            </span>
            <span className="font-stencil text-lg tabular-nums">
              {handled} / {total}
            </span>
          </div>
          <Decision key={thought.id} thought={thought} now={now} />
          {queue.length > 1 && (
            <div className="mt-3 flex items-center justify-between">
              <button type="button" className="btn btn-quiet" onClick={() => step(-1)}>
                <ArrowLeft size={18} aria-hidden /> Previous
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => step(1)}>
                Decide later <ArrowRight size={18} aria-hidden />
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="cut mt-5 overflow-clip border border-line bg-panel text-center">
          <BrainStage size="small" />
          <div className="px-5 py-8">
            <h2 className="font-stencil text-2xl tracking-wide">All caught up</h2>
            <p className="mt-1 text-muted">Nothing has been sitting in the dump for more than {STALE_AFTER_DAYS} days.</p>
            <Link href="/inbox" className="btn mt-5">
              Go to the inbox
            </Link>
          </div>
        </div>
      )}
      <DueTasks now={now} />
    </div>
  );
}

function Decision({ thought, now }: { thought: Thought; now: number }) {
  const hasKeyboard = useHasKeyboard();
  const zipping = useUi((state) => state.zipping.includes(thought.id));
  const ids = [thought.id];
  const days = ageInDays(thought.createdAt, now);
  const details = detailsOf(thought.text);
  const key = (name: string) => hasKeyboard && <kbd className="kbd">{name}</kbd>;

  return (
    <article className={`plate strip anim-rise mt-5 px-5 py-6 sm:px-8 ${zipping ? 'zipping' : ''}`} style={{ '--cut': '16px' }}>
      <p className="text-high">
        {reviewReason(thought, now) === 'woke' && thought.snoozedUntil
          ? `Back from snooze since ${formatDate(new Date(thought.snoozedUntil))}`
          : `In the dump for ${plural(days, 'day')}`}
      </p>
      <h2 className="mt-2 text-2xl leading-snug font-medium text-balance [overflow-wrap:anywhere] sm:text-3xl sm:leading-snug">{titleOf(thought.text)}</h2>
      {details && (
        <div className="mt-3 max-h-80 overflow-y-auto text-muted">
          <Formatted text={details} />
        </div>
      )}
      {thought.tags.length > 0 && (
        <p className="mt-3 flex flex-wrap gap-x-3">
          {thought.tags.map((tag) => (
            <Tag key={tag} name={tag} />
          ))}
        </p>
      )}
      <div className="mt-5 -ml-2">
        <ImportancePicker value={thought.importance} onChange={(level) => void setImportance(ids, level)} />
      </div>
      <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-5">
        <button type="button" className="btn btn-main" onClick={() => setUi({ promoting: ids })}>
          <FolderInput size={18} aria-hidden /> Promote {hasKeyboard && <kbd className="kbd border-current! text-current!">P</kbd>}
        </button>
        <button type="button" className="btn" onClick={() => void keep(ids)}>
          <Check size={18} aria-hidden /> Keep for a week {key('K')}
        </button>
        <button type="button" className="btn" onClick={() => setUi({ snoozing: ids })}>
          <AlarmClock size={18} aria-hidden /> Snooze {key('S')}
        </button>
        <button type="button" className="btn" onClick={() => void archive(ids)}>
          <Archive size={18} aria-hidden /> Archive {key('E')}
        </button>
        <button type="button" className="btn btn-quiet hover:text-critical!" onClick={() => void remove(ids)}>
          <Trash2 size={18} aria-hidden /> Delete
        </button>
      </div>
    </article>
  );
}

/** Tasks that are late or due within a week, so a review covers projects too. */
function DueTasks({ now }: { now: number }) {
  const projects = useProjects();
  const due = useMemo(() => {
    const today = new Date(now);
    const found: { task: Task; project: Project; day: string }[] = [];
    for (const project of projects) {
      if (project.status !== 'active') continue;
      const done = new Set(project.phases.filter((phase) => phase.isDone).map((phase) => phase.id));
      for (const task of project.tasks) {
        if (task.dueDate && !done.has(task.phaseId) && daysUntil(task.dueDate, today) <= 7) found.push({ task, project, day: task.dueDate });
      }
    }
    return found.sort((a, b) => a.day.localeCompare(b.day));
  }, [projects, now]);

  if (due.length === 0) return null;
  return (
    <section aria-labelledby="due" className="mt-12">
      <h2 id="due" className="flex items-center gap-2.5 font-stencil text-xl tracking-wide">
        <CalendarCheck size={21} className="text-muted" aria-hidden /> Tasks due this week
      </h2>
      <ul className="cut mt-3 divide-y divide-line overflow-clip border border-line bg-panel">
        {due.map(({ task, project, day }) => (
          <li key={task.id} className="flex items-center gap-3 px-4 py-3">
            <button
              type="button"
              className="cut grid size-5 shrink-0 place-items-center border border-line-strong text-transparent hover:border-volt hover:text-volt pointer-coarse:size-7"
              style={{ '--cut': '4px' }}
              aria-label={`Mark ${task.title} as done`}
              onClick={() => void setTaskDone(project, task, true)}
            >
              <Check size={14} strokeWidth={3} />
            </button>
            <Slashes level={task.importance} />
            <Link href={`/projects/${project.id}?task=${task.id}`} className="min-w-0 flex-1 hover:text-volt">
              <span className="block truncate font-medium">{task.title}</span>
              <span className="block truncate text-[0.9375rem] text-muted">{project.name}</span>
            </Link>
            <DueLabel day={day} />
          </li>
        ))}
      </ul>
    </section>
  );
}
