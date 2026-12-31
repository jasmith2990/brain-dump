import {
  closestCorners,
  type CollisionDetection,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Check, Paperclip, Plus, SquareCheckBig, StickyNote } from 'lucide-react';
import { type Ref, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { LIMITS } from '../../../shared/constants.ts';
import { countSubtasks, projectProgress } from '../../../shared/progress.ts';
import type { Phase, Project, Task } from '../../../shared/types.ts';
import { DueLabel } from '../../components/Due.tsx';
import { importanceName, Slashes } from '../../components/Importance.tsx';
import { Tag } from '../../components/Tags.tsx';
import { Tick } from '../../components/Tick.tsx';
import { createTask, moveTask, setTaskDone } from '../../lib/actions.ts';
import { feedback } from '../../lib/feedback.ts';

type Columns = Record<string, string[]>;
type Layout = 'board' | 'list';
interface Spot {
  phaseId: string;
  index: number;
}

const columnsOf = (project: Project): Columns =>
  Object.fromEntries(project.phases.map((phase) => [phase.id, project.tasks.filter((task) => task.phaseId === phase.id).map((task) => task.id)]));

function spotOf(columns: Columns, id: string): Spot | null {
  for (const [phaseId, ids] of Object.entries(columns)) if (ids.includes(id)) return { phaseId, index: ids.indexOf(id) };
  return null;
}

function put(columns: Columns, id: string, { phaseId, index }: Spot): Columns {
  const now = spotOf(columns, id);
  if (now?.phaseId === phaseId && now.index === index) return columns;
  const rest = Object.fromEntries(Object.entries(columns).map(([key, ids]) => [key, ids.filter((item) => item !== id)]));
  const target = rest[phaseId] ?? [];
  return { ...rest, [phaseId]: [...target.slice(0, index), id, ...target.slice(index)] };
}

/** A card lands between the ones whose middles are above and below the pointer, in the nearest phase. */
function spotAt(board: HTMLElement, layout: Layout, point: { x: number; y: number }, dragged: string): Spot | null {
  let nearest: HTMLElement | null = null;
  let distance = Infinity;
  for (const column of board.querySelectorAll<HTMLElement>('[data-phase]')) {
    const box = column.getBoundingClientRect();
    const away = layout === 'board' ? Math.max(box.left - point.x, point.x - box.right, 0) : Math.max(box.top - point.y, point.y - box.bottom, 0);
    if (away < distance) [nearest, distance] = [column, away];
  }
  if (!nearest) return null;
  // Offsets leave out the sliding animation. With it, cards would jitter back and forth.
  const top = nearest.getBoundingClientRect().top;
  const above = [...nearest.querySelectorAll<HTMLElement>('[data-task]')].filter(
    (card) => card.dataset.task !== dragged && top + card.offsetTop + card.offsetHeight / 2 < point.y,
  );
  return { phaseId: nearest.dataset.phase!, index: above.length };
}

/** One step with an arrow key. In the list, going past the end of a phase enters the next one. */
function spotAfterKey(columns: Columns, id: string, code: string, layout: Layout): Spot | null {
  const spot = spotOf(columns, id);
  if (!spot) return null;
  const phases = Object.keys(columns);
  const at = phases.indexOf(spot.phaseId);
  const other = (step: number, index: (length: number) => number): Spot | null => {
    const phaseId = phases[at + step];
    return phaseId ? { phaseId, index: index(columns[phaseId]!.length) } : null;
  };
  switch (code) {
    case 'ArrowUp':
      if (spot.index > 0) return { ...spot, index: spot.index - 1 };
      return layout === 'list' ? other(-1, (length) => length) : null;
    case 'ArrowDown':
      if (spot.index < columns[spot.phaseId]!.length - 1) return { ...spot, index: spot.index + 1 };
      return layout === 'list' ? other(1, () => 0) : null;
    case 'ArrowLeft':
      return other(-1, (length) => Math.min(spot.index, length));
    case 'ArrowRight':
      return other(1, (length) => Math.min(spot.index, length));
    default:
      return null;
  }
}

/** Cards slide to a new place instead of jumping there. */
function useSliding(board: RefObject<HTMLElement | null>, layout: Layout, except: string | null): void {
  const last = useRef<{ size: string; places: Map<string, { x: number; y: number }> }>({ size: '', places: new Map() });
  useLayoutEffect(() => {
    const element = board.current;
    if (!element) return;
    const size = `${layout} ${element.offsetWidth}`;
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const places = new Map<string, { x: number; y: number }>();
    for (const column of element.querySelectorAll<HTMLElement>('[data-phase]')) {
      for (const card of column.querySelectorAll<HTMLElement>('[data-task]')) {
        const id = card.dataset.task!;
        const place = { x: column.offsetLeft + card.offsetLeft, y: column.offsetTop + card.offsetTop };
        places.set(id, place);
        const before = last.current.places.get(id);
        if (isStill || !before || id === except || size !== last.current.size) continue;
        const [x, y] = [before.x - place.x, before.y - place.y];
        if (x === 0 && y === 0) continue;
        card.animate([{ transform: `translate(${x}px, ${y}px)`, zIndex: 1 }, { transform: 'none', zIndex: 1 }], {
          duration: 180,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        });
      }
    }
    last.current = { size, places };
  });
}

export function TaskBoard({
  project,
  layout,
  adding,
  onAdding,
  onOpen,
}: {
  project: Project;
  layout: Layout;
  /** Phase whose "Add task" field is open. */
  adding: string | null;
  onAdding: (phaseId: string | null) => void;
  onOpen: (taskId: string) => void;
}) {
  const board = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<{ id: string; byKeyboard: boolean } | null>(null);
  /** Order while something is being dragged. Otherwise the project itself decides. */
  const [draft, setDraft] = useState<Columns | null>(null);
  const columns = draft ?? columnsOf(project);
  const byId = new Map(project.tasks.map((task) => [task.id, task]));
  const progress = projectProgress(project);
  const active = dragging ? byId.get(dragging.id) : undefined;
  const target = dragging ? spotOf(columns, dragging.id) : null;
  useSliding(board, layout, dragging?.id ?? null);

  const onArrow = useRef((_event: KeyboardEvent) => {});
  useLayoutEffect(() => {
    onArrow.current = (event) => {
      const spot = dragging && spotAfterKey(columns, dragging.id, event.code, layout);
      if (event.code.startsWith('Arrow')) event.preventDefault();
      if (!spot || !dragging) return;
      setDraft(put(columns, dragging.id, spot));
      requestAnimationFrame(() =>
        board.current?.querySelector(`[data-task="${dragging.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }),
      );
    };
  });

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Holding for a moment tells a drag from a scroll.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      // Enter opens the task, so only Space picks it up.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter', 'Tab'] },
      coordinateGetter: (event) => {
        onArrow.current(event);
        return undefined;
      },
    }),
  );

  const watchPointer: CollisionDetection = (args) => {
    pointer.current = args.pointerCoordinates;
    const under = pointerWithin(args);
    return under.length > 0 ? under : closestCorners(args);
  };

  const stop = () => {
    setDragging(null);
    setDraft(null);
  };

  const onDragMove = () => {
    if (!dragging || dragging.byKeyboard || !pointer.current || !board.current) return;
    const spot = spotAt(board.current, layout, pointer.current, dragging.id);
    if (spot) setDraft((current) => current && put(current, dragging.id, spot));
  };

  const onDragEnd = () => {
    const before = dragging && spotOf(columnsOf(project), dragging.id);
    if (dragging && before && target && (before.phaseId !== target.phaseId || before.index !== target.index)) {
      const isDone = project.phases.find((phase) => phase.id === target.phaseId)?.isDone;
      feedback(isDone && before.phaseId !== target.phaseId ? 'dump' : 'tick');
      void moveTask(project.id, dragging.id, target.phaseId, target.index);
    }
    stop();
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={watchPointer}
      onDragStart={({ active: item, activatorEvent }) => {
        setDragging({ id: String(item.id), byKeyboard: activatorEvent instanceof KeyboardEvent });
        setDraft(columnsOf(project));
      }}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={stop}
      accessibility={{
        screenReaderInstructions: { draggable: 'Press Space to pick up the task, use the arrow keys to move it, and press Space again to drop it. Escape cancels.' },
        // The paragraph at the end says where the task is, which is more than these know.
        announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined },
      }}
    >
      <div
        ref={board}
        className={
          layout === 'board'
            ? `no-scrollbar relative -mx-3 flex scroll-px-3 gap-3 overflow-x-auto px-3 pb-4 sm:-mx-5 sm:scroll-px-5 sm:px-5 ${dragging ? '' : 'snap-x'}`
            : 'relative grid gap-6'
        }
      >
        {project.phases.map((phase) => (
          <Column
            key={phase.id}
            project={project}
            phase={phase}
            layout={layout}
            percent={progress.phases.find((item) => item.phase.id === phase.id)?.percent ?? 0}
            tasks={(columns[phase.id] ?? []).flatMap((id) => byId.get(id) ?? [])}
            isTarget={target?.phaseId === phase.id}
            held={dragging?.byKeyboard ? dragging.id : null}
            adding={adding === phase.id}
            onAdding={(open) => onAdding(open ? phase.id : null)}
            onOpen={onOpen}
          />
        ))}
      </div>
      <DragOverlay>{active && !dragging?.byKeyboard && <TaskCard project={project} task={active} layout={layout} lifted onOpen={() => {}} />}</DragOverlay>
      <p className="sr-only" aria-live="assertive">
        {active &&
          target &&
          `${active.title}: ${project.phases.find((phase) => phase.id === target.phaseId)?.name}, place ${target.index + 1} of ${columns[target.phaseId]?.length}`}
      </p>
    </DndContext>
  );
}

function Column({
  project,
  phase,
  tasks,
  layout,
  percent,
  isTarget,
  held,
  adding,
  onAdding,
  onOpen,
}: {
  project: Project;
  phase: Phase;
  tasks: Task[];
  layout: Layout;
  percent: number;
  isTarget: boolean;
  /** Task being moved with the keyboard. It has no floating copy, so the card itself lights up. */
  held: string | null;
  adding: boolean;
  onAdding: (open: boolean) => void;
  onOpen: (taskId: string) => void;
}) {
  const { setNodeRef } = useDroppable({ id: phase.id });
  const board = layout === 'board';
  return (
    <section
      ref={setNodeRef}
      data-phase={phase.id}
      aria-label={phase.name}
      className={
        board
          ? `cut relative flex min-h-64 w-[82vw] shrink-0 snap-center flex-col border bg-panel sm:w-auto sm:min-w-56 sm:flex-1 sm:basis-0 ${isTarget ? 'border-volt-deep' : 'border-line'}`
          : 'relative'
      }
    >
      <div className={`relative flex items-center gap-2 ${board ? 'border-b border-line py-2.5 pr-2 pl-3.5' : 'mb-1.5'}`}>
        <h2 className="flex min-w-0 items-center gap-2 font-cond text-lg font-semibold">
          <span className="min-w-0 truncate">{phase.name}</span>
          <span className="text-muted tabular-nums">{tasks.length}</span>
        </h2>
        {!board && <AddButton phase={phase} onClick={() => onAdding(true)} />}
        {tasks.length > 0 && (
          <span className={`ml-auto font-cond text-[0.9375rem] font-medium tabular-nums ${percent === 100 ? 'text-volt' : 'text-muted'}`} title="How far this phase is">
            {percent}%
          </span>
        )}
        {phase.isDone && <Check size={18} strokeWidth={3} className={`text-volt ${tasks.length > 0 ? '' : 'ml-auto'}`} aria-label="Counts as finished" />}
        {board && tasks.length > 0 && <span className="absolute -bottom-px left-0 h-0.5 bg-volt-deep transition-[width] duration-500" style={{ width: `${percent}%` }} />}
      </div>
      <ul className={board ? 'flex flex-1 flex-col gap-2 p-2' : `cut divide-y divide-line border bg-panel ${isTarget ? 'border-volt-deep' : 'border-line'}`}>
        {tasks.map((task) => (
          <DraggableTask key={task.id} project={project} task={task} layout={layout} held={held === task.id} onOpen={() => onOpen(task.id)} />
        ))}
        {!board && tasks.length === 0 && !adding && <li className="px-4 py-2 text-faint">Nothing here</li>}
        {adding ? (
          <li className={board ? '' : 'p-2'}>
            <AddTask project={project} phase={phase} onClose={() => onAdding(false)} />
          </li>
        ) : (
          board && (
            <li>
              <AddButton phase={phase} wide onClick={() => onAdding(true)} />
            </li>
          )
        )}
      </ul>
    </section>
  );
}

function AddButton({ phase, wide, onClick }: { phase: Phase; wide?: boolean; onClick: () => void }) {
  return wide ? (
    <button type="button" className="btn btn-quiet btn-small w-full justify-start!" onClick={onClick}>
      <Plus size={17} aria-hidden /> Add task
    </button>
  ) : (
    <button type="button" className="icon-btn" aria-label={`Add task to ${phase.name}`} title="Add task" onClick={onClick}>
      <Plus size={19} />
    </button>
  );
}

function AddTask({ project, phase, onClose }: { project: Project; phase: Phase; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const add = () => {
    const text = title.trim();
    if (!text) return;
    setTitle('');
    void createTask(project.id, text, phase.id);
  };
  return (
    <input
      autoFocus
      aria-label={`New task in ${phase.name}`}
      placeholder="What needs doing?"
      className="field"
      value={title}
      maxLength={LIMITS.title}
      enterKeyHint="done"
      onChange={(event) => setTitle(event.target.value)}
      onBlur={() => {
        add();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') add();
        if (event.key === 'Escape') {
          setTitle('');
          onClose();
        }
      }}
    />
  );
}

function DraggableTask({ project, task, layout, held, onOpen }: { project: Project; task: Task; layout: Layout; held: boolean; onOpen: () => void }) {
  const { listeners, attributes, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <li ref={setNodeRef} {...listeners} data-task={task.id} className={`touch-manipulation select-none [-webkit-touch-callout:none] ${isDragging && !held ? 'opacity-35' : ''}`}>
      <TaskCard project={project} task={task} layout={layout} lit={held} onOpen={onOpen} handle={setActivatorNodeRef} describedBy={attributes['aria-describedby']} />
    </li>
  );
}

function TaskCard({
  project,
  task,
  layout,
  lifted,
  lit,
  onOpen,
  handle,
  describedBy,
}: {
  project: Project;
  task: Task;
  layout: Layout;
  /** The copy that follows the pointer. */
  lifted?: boolean;
  lit?: boolean;
  onOpen: () => void;
  handle?: Ref<HTMLButtonElement>;
  describedBy?: string;
}) {
  const isDone = project.phases.find((phase) => phase.id === task.phaseId)?.isDone ?? false;
  const { done, total } = countSubtasks(task.subtasks);
  const board = layout === 'board';
  const meta = (
    <>
      {task.dueDate && <DueLabel day={task.dueDate} done={isDone} />}
      {total > 0 && (
        <span className={`inline-flex items-center gap-1 tabular-nums ${done === total ? 'text-volt' : ''}`} title={`${done} of ${total} subtasks done`}>
          <SquareCheckBig size={15} aria-hidden /> {done}/{total}
        </span>
      )}
      {task.notes && (
        <span title="Has notes">
          <StickyNote size={15} aria-label="Has notes" />
        </span>
      )}
      {task.attachmentIds.length > 0 && (
        <span className="inline-flex items-center gap-1" title="Linked files">
          <Paperclip size={15} aria-hidden /> {task.attachmentIds.length}
        </span>
      )}
      {task.tags.map((tag) => (
        <Tag key={tag} name={tag} />
      ))}
    </>
  );
  const hasMeta = Boolean(task.dueDate || total || task.notes || task.attachmentIds.length || task.tags.length);

  return (
    <div
      className={`group flex cursor-grab items-start gap-2.5 active:cursor-grabbing ${
        board ? 'cut border border-line bg-raised p-3 hover:border-line-strong' : 'px-4 py-2.5 hover:bg-raised'
      } ${lifted ? 'cut rotate-1 border border-volt! bg-raised shadow-float' : ''} ${lit ? 'border-volt! bg-raised shadow-[inset_3px_0_0_var(--volt)]' : ''}`}
      style={{ '--cut': '8px' }}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest('button')) onOpen();
      }}
    >
      <span className="pt-0.5">
        <Tick checked={isDone} label={isDone ? `Reopen ${task.title}` : `Mark ${task.title} as done`} onChange={(next) => void setTaskDone(project, task, next)} />
      </span>
      {!board && (
        <span className="pt-1.25" title={importanceName(task.importance)}>
          <Slashes level={task.importance} />
        </span>
      )}
      <div className={`min-w-0 flex-1 ${board ? '' : 'flex flex-wrap items-center gap-x-4 gap-y-1'}`}>
        <button
          ref={handle}
          type="button"
          aria-describedby={describedBy}
          onClick={onOpen}
          className={`min-w-0 cursor-[inherit] text-left leading-snug font-medium [overflow-wrap:anywhere] ${board ? 'block w-full' : 'flex-1 basis-56'} ${isDone ? 'text-muted' : ''}`}
        >
          {task.title}
        </button>
        {(hasMeta || (board && task.importance)) && (
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] text-muted ${board ? 'mt-1.5' : ''}`}>
            {board && task.importance && (
              <span title={importanceName(task.importance)}>
                <Slashes level={task.importance} />
              </span>
            )}
            {meta}
          </div>
        )}
      </div>
    </div>
  );
}
