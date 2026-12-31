import { Ellipsis, Inbox, Trash2 } from 'lucide-react';
import { LIMITS } from '../../../shared/constants.ts';
import type { Project, Task } from '../../../shared/types.ts';
import { DueField } from '../../components/Due.tsx';
import { ImportanceMenu, importanceName, Slashes } from '../../components/Importance.tsx';
import { Menu, MenuItem, MenuLine } from '../../components/Menu.tsx';
import { NotesField } from '../../components/Notes.tsx';
import { Sheet, SheetClose } from '../../components/Overlay.tsx';
import { TagInput } from '../../components/Tags.tsx';
import { Tick } from '../../components/Tick.tsx';
import { changeTask, deleteTask, moveTask, returnTask, setTaskDone } from '../../lib/actions.ts';
import { formatStamp } from '../../lib/format.ts';
import { useDraft } from '../../lib/hooks.ts';
import { ClipButton, FilePicker, LinkedFiles } from './FileLinks.tsx';
import { Subtasks } from './Subtasks.tsx';

export function TaskDrawer({ project, task, onClose }: { project: Project; task: Task | undefined; onClose: () => void }) {
  return (
    <Sheet open={task !== undefined} onClose={onClose} title={task?.title ?? 'Task'}>
      {task && <TaskDetails key={task.id} project={project} task={task} onClose={onClose} />}
    </Sheet>
  );
}

function TaskDetails({ project, task, onClose }: { project: Project; task: Task; onClose: () => void }) {
  const change = (fields: Parameters<typeof changeTask>[2]) => void changeTask(project.id, task.id, fields);
  const title = useDraft(task.title, (next) => next.trim() && change({ title: next.trim() }));
  const isDone = project.phases.find((phase) => phase.id === task.phaseId)?.isDone ?? false;

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 sm:px-6">
        <Tick checked={isDone} label={isDone ? 'Reopen this task' : 'Mark as done'} onChange={(done) => void setTaskDone(project, task, done)} />
        <select
          aria-label="Phase"
          className="field ml-1 w-auto! min-w-0 py-1.5"
          value={task.phaseId}
          onChange={(event) => void moveTask(project.id, task.id, event.target.value)}
        >
          {project.phases.map((phase) => (
            <option key={phase.id} value={phase.id}>
              {phase.name}
            </option>
          ))}
        </select>
        <span className="ml-auto" />
        <Menu
          label="Task actions"
          trigger={
            <button type="button" className="icon-btn" aria-label="Task actions">
              <Ellipsis size={20} />
            </button>
          }
        >
          <MenuItem
            onSelect={() => {
              onClose();
              void returnTask(project, task);
            }}
          >
            <Inbox /> Back to the inbox
          </MenuItem>
          <MenuLine />
          <MenuItem
            danger
            onSelect={() => {
              onClose();
              void deleteTask(project, task);
            }}
          >
            <Trash2 /> Delete task
          </MenuItem>
        </Menu>
        <SheetClose />
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <textarea
          aria-label="Task title"
          rows={1}
          data-own-escape
          className="bare grow -mx-2 w-[calc(100%+1rem)]! px-2 py-1 text-2xl leading-snug font-medium"
          maxLength={LIMITS.title}
          value={title.value}
          onFocus={title.onFocus}
          onBlur={() => {
            title.onBlur();
            if (!title.value.trim()) title.set(task.title);
          }}
          onChange={(event) => title.set(event.target.value.replace(/\n/g, ' '))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
        />

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ImportanceMenu value={task.importance} onChange={(importance) => change({ importance })}>
            <button type="button" className="btn btn-small font-normal!">
              <Slashes level={task.importance} />
              <span className={task.importance ? '' : 'text-muted'}>{task.importance ? importanceName(task.importance) : 'Importance'}</span>
            </button>
          </ImportanceMenu>
          <DueField value={task.dueDate} onChange={(dueDate) => change({ dueDate })} />
          <TagInput value={task.tags} onChange={(tags) => change({ tags })} />
        </div>

        <div className="mt-5">
          <NotesField value={task.notes} onSave={(notes) => change({ notes })} label="Notes" placeholder="Notes. Markdown works here." />
        </div>

        <div className="mt-7">
          <Subtasks project={project} task={task} />
        </div>

        <section aria-labelledby="task-files" className="mt-7">
          <div className="flex items-center gap-1">
            <h3 id="task-files" className="font-cond text-lg font-semibold">
              Linked files
            </h3>
            <FilePicker project={project} ids={task.attachmentIds} onChange={(attachmentIds) => change({ attachmentIds })}>
              <ClipButton label="Link files" />
            </FilePicker>
          </div>
          <div className="mt-1.5">
            {task.attachmentIds.length > 0 ? (
              <LinkedFiles project={project} ids={task.attachmentIds} onChange={(attachmentIds) => change({ attachmentIds })} />
            ) : (
              <p className="text-muted">Link files from this project that belong to this task.</p>
            )}
          </div>
        </section>
      </div>

      <p className="border-t border-line px-4 py-2.5 text-[0.9375rem] text-muted sm:px-6">
        {task.sourceThoughtId ? 'Promoted from the dump' : 'Added'} {formatStamp(task.createdAt)}
        {task.completedAt && `, finished ${formatStamp(task.completedAt)}`}
      </p>
    </>
  );
}
