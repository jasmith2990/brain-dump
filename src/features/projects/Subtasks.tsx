import { closestCenter, DndContext, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, StickyNote, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { LIMITS, MAX_SUBTASK_DEPTH } from '../../../shared/constants.ts';
import { countSubtasks, endOfBranch } from '../../../shared/progress.ts';
import type { Project, Subtask, Task } from '../../../shared/types.ts';
import { Charge } from '../../components/Charge.tsx';
import { NotesField } from '../../components/Notes.tsx';
import { Tick } from '../../components/Tick.tsx';
import { addSubtask, changeSubtask, deleteSubtask, orderSubtasks } from '../../lib/actions.ts';
import { withinList } from '../../lib/drag.ts';
import { useDraft } from '../../lib/hooks.ts';
import { ClipButton, FilePicker, LinkedFiles } from './FileLinks.tsx';

const INDENT = 28;
type Place = { id: string; depth: number };

const place = ({ id, depth }: Subtask): Place => ({ id, depth });

/** The new order after moving a branch past its neighbour, or null at the edge. */
function shift(list: Subtask[], index: number, up: boolean): Place[] | null {
  const { depth } = list[index]!;
  const end = endOfBranch(list, index);
  const branch = list.slice(index, end);
  if (up) {
    let at = index - 1;
    while (at >= 0 && list[at]!.depth > depth) at--;
    if (at < 0 || list[at]!.depth < depth) return null;
    return [...list.slice(0, at), ...branch, ...list.slice(at, index), ...list.slice(end)].map(place);
  }
  if (end >= list.length || list[end]!.depth < depth) return null;
  const next = endOfBranch(list, end);
  return [...list.slice(0, index), ...list.slice(end, next), ...branch, ...list.slice(next)].map(place);
}

/** Nests a branch one level deeper (1) or less deep (-1), or null if it cannot go there. */
function nest(list: Subtask[], index: number, by: 1 | -1): Place[] | null {
  const { depth } = list[index]!;
  const deepest = index === 0 ? 0 : Math.min(list[index - 1]!.depth + 1, MAX_SUBTASK_DEPTH);
  if (depth + by < 0 || depth + by > deepest) return null;
  const end = endOfBranch(list, index);
  return list.map((item, i) => ({ id: item.id, depth: i >= index && i < end ? item.depth + by : item.depth }));
}

export function Subtasks({ project, task }: { project: Project; task: Task }) {
  const { subtasks } = task;
  const [focusOn, setFocusOn] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; over: string; x: number } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
  );
  const { done, total } = countSubtasks(subtasks);
  const save = (items: Place[] | null) => items && void orderSubtasks(project.id, task.id, items);

  // While a branch is dragged, what is nested under it travels along out of sight.
  const from = drag ? subtasks.findIndex((item) => item.id === drag.id) : -1;
  const children = from >= 0 ? subtasks.slice(from + 1, endOfBranch(subtasks, from)) : [];
  const visible = subtasks.filter((item) => !children.includes(item));

  /** Dragging sideways changes the depth, within what the neighbours allow. */
  const landing = (() => {
    if (!drag || from < 0) return null;
    const active = subtasks[from]!;
    const order = arrayMove(
      visible,
      visible.indexOf(active),
      visible.findIndex((item) => item.id === drag.over),
    );
    const at = order.indexOf(active);
    const highest = at === 0 ? 0 : Math.min(order[at - 1]!.depth + 1, MAX_SUBTASK_DEPTH);
    const lowest = order[at + 1]?.depth ?? 0;
    const depth = Math.max(Math.min(lowest, highest), Math.min(highest, active.depth + Math.round(drag.x / INDENT)));
    return { order, depth, shift: depth - active.depth };
  })();

  const drop = () => {
    if (landing && drag) {
      const items = landing.order.flatMap((item) =>
        item.id === drag.id
          ? [{ id: item.id, depth: landing.depth }, ...children.map(({ id, depth }) => ({ id, depth: depth + landing.shift }))]
          : [place(item)],
      );
      if (items.some((item, i) => item.id !== subtasks[i]?.id || item.depth !== subtasks[i]?.depth)) save(items);
    }
    setDrag(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, index: number, title: string) => {
    if (event.nativeEvent.isComposing) return;
    const subtask = subtasks[index]!;
    const field = event.currentTarget;
    const go = (items: Place[] | null) => {
      if (!items) return;
      event.preventDefault();
      save(items);
      setFocusOn(subtask.id);
    };
    const neighbour = (step: number) => {
      const next = subtasks[index + step];
      if (!next) return;
      event.preventDefault();
      setFocusOn(next.id);
    };

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (title.trim()) setFocusOn(addSubtask(project.id, task.id, subtask.depth, subtask.id));
      else go(nest(subtasks, index, -1));
    } else if (event.key === 'Tab') {
      go(nest(subtasks, index, event.shiftKey ? -1 : 1));
    } else if (event.key === 'Backspace' && title === '') {
      event.preventDefault();
      setFocusOn((subtasks[index - 1] ?? subtasks[index + 1])?.id ?? null);
      void deleteSubtask(project, task, subtask);
    } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      go(shift(subtasks, index, event.key === 'ArrowUp'));
    } else if (event.key === 'ArrowUp' && (field.selectionStart === 0 || field.clientHeight < 44)) {
      neighbour(-1);
    } else if (event.key === 'ArrowDown' && (field.selectionEnd === title.length || field.clientHeight < 44)) {
      neighbour(1);
    } else if (event.key === 'Escape') {
      field.blur();
    }
  };

  return (
    <section aria-labelledby="subtasks">
      <div className="flex items-center gap-4">
        <h3 id="subtasks" className="font-cond text-lg font-semibold">
          Subtasks
        </h3>
        {total > 0 && (
          <>
            <span className="max-w-60 flex-1">
              <Charge percent={Math.round((done / total) * 100)} label="Subtasks done" />
            </span>
            <span className="text-muted tabular-nums">
              {done} of {total}
            </span>
          </>
        )}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[withinList]}
        onDragStart={({ active }) => setDrag({ id: String(active.id), over: String(active.id), x: 0 })}
        onDragMove={({ over, delta }) => setDrag((current) => current && { ...current, over: String(over?.id ?? current.over), x: delta.x })}
        onDragEnd={drop}
        onDragCancel={() => setDrag(null)}
      >
        <SortableContext items={visible.map((item) => item.id)} strategy={verticalListSortingStrategy}>
          <ul className="mt-2">
            {visible.map((subtask) => (
              <Row
                key={subtask.id}
                project={project}
                task={task}
                subtask={subtask}
                depth={drag?.id === subtask.id && landing ? landing.depth : subtask.depth}
                carries={drag?.id === subtask.id ? children.length : 0}
                focus={focusOn === subtask.id}
                onFocused={() => setFocusOn(null)}
                onKeyDown={(event, title) => onKeyDown(event, subtasks.indexOf(subtask), title)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      <button
        type="button"
        className="btn btn-quiet btn-small mt-1 ml-4"
        onClick={() => setFocusOn(addSubtask(project.id, task.id, 0, null))}
      >
        <Plus size={17} aria-hidden /> Add subtask
      </button>
    </section>
  );
}

function Row({
  project,
  task,
  subtask,
  depth,
  carries,
  focus,
  onFocused,
  onKeyDown,
}: {
  project: Project;
  task: Task;
  subtask: Subtask;
  depth: number;
  /** How many nested subtasks are being dragged along. */
  carries: number;
  focus: boolean;
  onFocused: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>, title: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [noting, setNoting] = useState(false);
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: subtask.id });
  const change = (fields: Parameters<typeof changeSubtask>[3]) => void changeSubtask(project.id, task.id, subtask.id, fields);
  const draft = useDraft(subtask.title, (title) => change({ title }));

  useEffect(() => {
    if (!focus) return;
    field.current?.focus();
    onFocused();
  }, [focus, onFocused]);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, paddingLeft: depth * INDENT }}
      className={`group relative ${isDragging ? 'cut z-10 bg-raised shadow-float' : ''}`}
    >
      <div className="flex items-start">
        <button
          ref={setActivatorNodeRef}
          {...listeners}
          type="button"
          tabIndex={-1}
          aria-label="Drag to reorder"
          className="grid h-9 w-6 shrink-0 cursor-grab touch-none place-items-center text-faint opacity-0 group-hover:opacity-100 pointer-coarse:h-11 pointer-coarse:w-8 pointer-coarse:opacity-100"
        >
          <GripVertical size={16} />
        </button>
        <span className="mt-2 px-1">
          <Tick checked={subtask.done} label={`Done: ${subtask.title || 'untitled subtask'}`} onChange={(done) => change({ done })} />
        </span>
        <textarea
          ref={field}
          rows={1}
          aria-label="Subtask"
          placeholder="Subtask"
          data-own-escape
          className={`bare grow min-w-0 flex-1 px-1.5 py-1.5 leading-snug pointer-coarse:py-2.5 ${subtask.done ? 'text-muted line-through decoration-line-strong' : ''}`}
          maxLength={LIMITS.title}
          value={draft.value}
          enterKeyHint="next"
          onFocus={draft.onFocus}
          onBlur={draft.onBlur}
          onChange={(event) => draft.set(event.target.value.replace(/\n/g, ' '))}
          onKeyDown={(event) => onKeyDown(event, draft.value)}
        />
        {carries > 0 && <span className="px-2 py-1.5 text-muted">+{carries}</span>}
        <span className="flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
          <button type="button" className="icon-btn" aria-label="Add a note" title="Add a note" onClick={() => setNoting(true)}>
            <StickyNote size={17} />
          </button>
          <FilePicker project={project} ids={subtask.attachmentIds} onChange={(attachmentIds) => change({ attachmentIds })}>
            <ClipButton label="Link files" />
          </FilePicker>
          <button
            type="button"
            className="icon-btn hover:text-critical!"
            aria-label={`Delete ${subtask.title || 'subtask'}`}
            title="Delete"
            onClick={() => void deleteSubtask(project, task, subtask)}
          >
            <X size={17} />
          </button>
        </span>
      </div>
      {(noting || subtask.notes || subtask.attachmentIds.length > 0) && (
        <div className="mb-2 ml-15 grid gap-1.5 pointer-coarse:ml-19">
          {(noting || subtask.notes) && (
            <NotesField value={subtask.notes} onSave={(notes) => change({ notes })} label="Note" placeholder="Note" autoOpen={noting && !subtask.notes} onClose={() => setNoting(false)} />
          )}
          <LinkedFiles project={project} ids={subtask.attachmentIds} onChange={(attachmentIds) => change({ attachmentIds })} />
        </div>
      )}
    </li>
  );
}
