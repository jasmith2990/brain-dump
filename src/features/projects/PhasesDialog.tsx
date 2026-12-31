import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { LIMITS } from '../../../shared/constants.ts';
import { newId } from '../../../shared/ids.ts';
import type { Phase, Project } from '../../../shared/types.ts';
import { Modal } from '../../components/Overlay.tsx';
import { attempt } from '../../lib/actions.ts';
import { api } from '../../lib/api.ts';
import { withinList } from '../../lib/drag.ts';
import { plural } from '../../lib/format.ts';
import { send } from '../../lib/store.ts';

export function PhasesDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Phases" width="max-w-xl">
      <PhasesForm project={project} onClose={onClose} />
    </Modal>
  );
}

function PhasesForm({ project, onClose }: { project: Project; onClose: () => void }) {
  const [phases, setPhases] = useState<Phase[]>(project.phases);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const change = (id: string, fields: Partial<Phase>) => setPhases(phases.map((phase) => (phase.id === id ? { ...phase, ...fields } : phase)));
  const homeless = project.tasks.filter((task) => !phases.some((phase) => phase.id === task.phaseId)).length;
  const unnamed = phases.some((phase) => !phase.name.trim());

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const from = phases.findIndex((phase) => phase.id === active.id);
    const to = phases.findIndex((phase) => phase.id === over?.id);
    if (from >= 0 && to >= 0) setPhases(arrayMove(phases, from, to));
  };

  const save = async () => {
    setBusy(true);
    const done = await attempt(send(() => api.setPhases(project.id, phases.map((phase) => ({ ...phase, name: phase.name.trim() })))));
    setBusy(false);
    if (done) onClose();
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        <p className="text-muted">Tick the phases that count as finished. Tasks in them add to the project’s progress in full.</p>
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[withinList]} onDragEnd={onDragEnd}>
          <SortableContext items={phases.map((phase) => phase.id)} strategy={verticalListSortingStrategy}>
            <ul className="mt-3 grid gap-1.5">
              {phases.map((phase) => (
                <PhaseRow
                  key={phase.id}
                  phase={phase}
                  autoFocus={phase.id === added}
                  canDelete={phases.length > 1}
                  onChange={(fields) => change(phase.id, fields)}
                  onDelete={() => setPhases(phases.filter((item) => item.id !== phase.id))}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        {phases.length < LIMITS.phases && (
          <button
            type="button"
            className="btn btn-quiet btn-small mt-2"
            onClick={() => {
              const phase = { id: newId.phase(), name: '', isDone: false };
              setPhases([...phases, phase]);
              setAdded(phase.id);
            }}
          >
            <Plus size={17} aria-hidden /> Add phase
          </button>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-4">
        {homeless > 0 && (
          <p className="mr-auto text-high">
            {plural(homeless, 'task moves', 'tasks move')} to {phases[0]?.name.trim() || 'the first phase'}.
          </p>
        )}
        <button type="button" className="btn btn-quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn-main" disabled={busy || unnamed}>
          Save phases
        </button>
      </div>
    </form>
  );
}

function PhaseRow({
  phase,
  autoFocus,
  canDelete,
  onChange,
  onDelete,
}: {
  phase: Phase;
  autoFocus: boolean;
  canDelete: boolean;
  onChange: (fields: Partial<Phase>) => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: phase.id });
  const name = phase.name.trim() || 'new phase';
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex items-center gap-1 ${isDragging ? 'cut relative z-10 bg-raised shadow-float' : ''}`}
    >
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        type="button"
        aria-label={`Move ${name}`}
        className="grid h-10 w-7 shrink-0 cursor-grab touch-none place-items-center text-faint hover:text-ink pointer-coarse:h-11 pointer-coarse:w-9"
      >
        <GripVertical size={17} />
      </button>
      <input
        autoFocus={autoFocus}
        aria-label="Phase name"
        placeholder="Name"
        className="field min-w-0 flex-1"
        maxLength={LIMITS.phaseName}
        value={phase.name}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <label className="flex min-h-10 shrink-0 items-center gap-2 px-2 pointer-coarse:min-h-11">
        <input type="checkbox" checked={phase.isDone} onChange={(event) => onChange({ isDone: event.target.checked })} />
        Finished
      </label>
      <button type="button" className="icon-btn hover:text-critical!" aria-label={`Remove ${name}`} title="Remove" disabled={!canDelete} onClick={onDelete}>
        <X size={18} />
      </button>
    </li>
  );
}
