import { ArrowRight, History } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'wouter';
import { STALE_AFTER_DAYS } from '../../../shared/constants.ts';
import { projectProgress } from '../../../shared/progress.ts';
import { importanceRank, isWaiting, reviewReason } from '../../../shared/thoughts.ts';
import type { Project } from '../../../shared/types.ts';
import { Charge } from '../../components/Charge.tsx';
import { DueLabel } from '../../components/Due.tsx';
import { Slashes } from '../../components/Importance.tsx';
import { attempt } from '../../lib/actions.ts';
import { api } from '../../lib/api.ts';
import { plural } from '../../lib/format.ts';
import { isBlocked, isTyping, useNow, useTitle } from '../../lib/hooks.ts';
import { useUnsent } from '../../lib/outbox.ts';
import { send, useApp, useSpace } from '../../lib/store.ts';
import { CaptureBar, homeCapture } from '../capture/CaptureBar.tsx';
import { ThoughtRow } from '../inbox/ThoughtRow.tsx';
import { BrainStage } from './BrainStage.tsx';

export function HomePage() {
  useTitle('');
  const now = useNow();
  const { thoughts, projects } = useApp((state) => state.data);
  const unsent = useUnsent();
  const [params, setParams] = useSearchParams();

  const waiting = [...unsent, ...thoughts.filter((thought) => isWaiting(thought, now))].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const stale = thoughts.filter((thought) => reviewReason(thought, now) === 'stale').length;
  const active = projects
    .filter((project) => project.status === 'active')
    .sort((a, b) => importanceRank(a.importance) - importanceRank(b.importance) || b.updatedAt.localeCompare(a.updatedAt));
  const isEmpty = waiting.length === 0 && thoughts.length === 0 && projects.length === 0;

  // The app icon's "Dump a thought" shortcut opens /?capture.
  useEffect(() => {
    if (!params.has('capture')) return;
    homeCapture.focus?.();
    setParams({}, { replace: true });
  }, [params, setParams]);

  // Typing anywhere on this page lands in the capture bar.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === ' ') return;
      if (!isTyping(event.target) && !isBlocked()) homeCapture.focus?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <h1 className="sr-only">Brain Dump</h1>
      <BrainStage size={isEmpty ? 'large' : 'normal'} overlap />
      <div className="relative z-10 mx-auto -mt-16 w-[calc(100%-1.5rem)] max-w-4xl">
        <CaptureBar home />
      </div>

      {isEmpty ? (
        <Welcome />
      ) : (
        <div className="mx-auto mt-10 grid max-w-7xl gap-x-10 gap-y-10 px-3 sm:px-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-labelledby="fresh">
            <SectionHead id="fresh" title="Fresh in the dump" link={waiting.length > 0 && { href: '/inbox', label: `Sort all ${waiting.length}` }} />
            {stale > 0 && (
              <Link href="/review" className="cut mb-3 flex items-center gap-3 border border-high/45 px-4 py-2.5 hover:border-high">
                <History size={20} className="shrink-0 text-high" aria-hidden />
                <span className="min-w-0 flex-1">
                  {plural(stale, 'thought has', 'thoughts have')} been sitting here for more than {STALE_AFTER_DAYS} days.
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 font-cond font-semibold text-high">
                  Review <ArrowRight size={17} aria-hidden />
                </span>
              </Link>
            )}
            {waiting.length > 0 ? (
              <div className="cut divide-y divide-line overflow-clip border border-line bg-panel">
                {waiting.slice(0, 6).map((thought) => (
                  <ThoughtRow key={thought.id} thought={thought} now={now} unsent={unsent.includes(thought)} />
                ))}
              </div>
            ) : (
              <p className="py-4 text-muted">The dump is empty. Everything has been sorted.</p>
            )}
          </section>

          <section aria-labelledby="projects">
            <SectionHead id="projects" title="Projects" link={active.length > 0 && { href: '/projects', label: active.length > 5 ? `See all ${active.length}` : 'See all' }} />
            {active.length > 0 ? (
              <ul className="grid gap-3">
                {active.slice(0, 5).map((project) => (
                  <ProjectLine key={project.id} project={project} />
                ))}
              </ul>
            ) : (
              <p className="py-4 text-muted">
                No projects yet. Promote a thought to start one, or <Link href="/projects?new=1" className="text-volt underline underline-offset-2">create one</Link>.
              </p>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function SectionHead({ id, title, link }: { id: string; title: string; link: { href: string; label: string } | false }): ReactNode {
  return (
    <div className="mb-3 flex items-baseline gap-4">
      <h2 id={id} className="font-stencil text-xl tracking-wide">
        {title}
      </h2>
      {link && (
        <Link href={link.href} className="ml-auto inline-flex items-center gap-1 font-cond text-[1.0625rem] font-semibold text-volt hover:underline pointer-coarse:py-2.5">
          {link.label} <ArrowRight size={17} aria-hidden />
        </Link>
      )}
    </div>
  );
}

function ProjectLine({ project }: { project: Project }) {
  const { percent, doneTasks, totalTasks } = projectProgress(project);
  return (
    <li>
      <Link href={`/projects/${project.id}`} className="cut block border border-line bg-panel px-4 py-3 hover:border-volt-deep">
        <span className="flex items-center gap-3">
          <Slashes level={project.importance} />
          <span className="min-w-0 flex-1 truncate font-cond text-lg font-semibold">{project.name}</span>
          <span className="font-stencil text-xl tabular-nums">{percent}%</span>
        </span>
        <span className="mt-2 block">
          <Charge percent={percent} label={`${project.name}: overall progress`} height={8} />
        </span>
        <span className="mt-2 flex justify-between gap-4 text-[0.9375rem] text-muted">
          <span>{totalTasks === 0 ? 'No tasks yet' : `${doneTasks} of ${plural(totalTasks, 'task')} done`}</span>
          {project.dueDate && <DueLabel day={project.dueDate} done={percent === 100} />}
        </span>
      </Link>
    </li>
  );
}

function Welcome() {
  const space = useSpace();
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto mt-10 max-w-xl px-5 text-center">
      <p className="text-lg text-muted">
        Get it out of your head and press Enter. Sort it later in the inbox, then promote what matters to a project.
      </p>
      {!space && (
        <>
          <button
            type="button"
            className="btn mt-5"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await attempt(send(api.loadSample));
              setBusy(false);
            }}
          >
            Show me with sample data
          </button>
          <p className="mt-2 text-[0.9375rem] text-faint">You can remove the samples in Settings at any time.</p>
        </>
      )}
    </div>
  );
}
