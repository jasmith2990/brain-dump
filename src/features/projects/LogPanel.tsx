import { CornerDownLeft, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import { LIMITS } from '../../../shared/constants.ts';
import type { LogEntry, Project } from '../../../shared/types.ts';
import { Formatted } from '../../components/Notes.tsx';
import { addLog, changeLog, deleteLog } from '../../lib/actions.ts';
import { feedback } from '../../lib/feedback.ts';
import { useHasKeyboard } from '../../lib/hooks.ts';

const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const dayNameWithYear = new Intl.DateTimeFormat(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function nameOfDay(date: Date): string {
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return (date.getFullYear() === now.getFullYear() ? dayName : dayNameWithYear).format(date);
}

/** What is being written, per project. It survives a look at another tab or page. */
const drafts = new Map<string, string>();

/** Running notes with the time next to each one, newest first. */
export function LogPanel({ project }: { project: Project }) {
  const [text, setText] = useState(drafts.get(project.id) ?? '');
  const hasKeyboard = useHasKeyboard();
  const entries = [...project.log].sort((a, b) => b.at.localeCompare(a.at));
  const days = new Map<string, LogEntry[]>();
  for (const entry of entries) {
    const day = new Date(entry.at).toDateString();
    days.set(day, [...(days.get(day) ?? []), entry]);
  }

  const write = (next: string) => {
    setText(next);
    drafts.set(project.id, next);
  };

  const add = async () => {
    const entry = text.trim();
    if (!entry) return;
    write('');
    feedback('dump');
    // Nothing typed gets lost if saving fails.
    if (!(await addLog(project.id, entry)) && !drafts.get(project.id)) write(entry);
  };

  return (
    <div className="max-w-4xl">
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <textarea
          autoFocus={hasKeyboard}
          rows={1}
          aria-label="New log entry"
          placeholder="What happened?"
          className="field grow max-h-[50dvh] min-h-10"
          maxLength={LIMITS.notes}
          value={text}
          onChange={(event) => write(event.target.value)}
          onKeyDown={(event) => {
            // Phone keyboards have no Shift+Enter, so there Enter starts a new line.
            if (event.key !== 'Enter' || event.shiftKey || !hasKeyboard || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void add();
          }}
        />
        <button type="submit" className="btn btn-main" disabled={!text.trim()}>
          Log it {hasKeyboard && <CornerDownLeft size={17} aria-hidden />}
        </button>
      </form>

      {entries.length === 0 && (
        <p className="mt-6 text-muted">Nothing logged yet. Jot down what you tried, what broke and where you stopped. Each entry gets its time.</p>
      )}
      {[...days].map(([day, list]) => (
        <section key={day} className="mt-6">
          <h2 className="border-b border-line pb-1.5 font-cond text-lg font-semibold">{nameOfDay(new Date(list[0]!.at))}</h2>
          <ul className="divide-y divide-line">
            {list.map((entry) => (
              <Entry key={entry.id} project={project} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Entry({ project, entry }: { project: Project; entry: LogEntry }) {
  const [draft, setDraft] = useState<string | null>(null);

  const save = () => {
    const text = draft?.trim();
    setDraft(null);
    if (text && text !== entry.text) void changeLog(project.id, entry.id, text);
  };

  return (
    <li className="group flex gap-4 py-3 max-sm:flex-col max-sm:gap-1">
      <time dateTime={entry.at} title={new Date(entry.at).toLocaleString()} className="w-20 shrink-0 font-cond leading-relaxed font-semibold text-bronze tabular-nums">
        {clock.format(new Date(entry.at))}
      </time>
      {draft === null ? (
        <>
          <div className="min-w-0 flex-1">
            <Formatted text={entry.text} />
            {(entry.by || entry.editedAt) && <p className="mt-1 text-[0.9375rem] text-faint">{[entry.by, entry.editedAt && 'Edited'].filter(Boolean).join(', ')}</p>}
          </div>
          <div className="-my-1 flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-sm:-ml-2 pointer-coarse:opacity-100">
            <button type="button" className="icon-btn" aria-label="Edit entry" title="Edit" onClick={() => setDraft(entry.text)}>
              <Pencil size={17} />
            </button>
            <button type="button" className="icon-btn hover:text-critical!" aria-label="Delete entry" title="Delete" onClick={() => void deleteLog(project.id, entry.id)}>
              <X size={18} />
            </button>
          </div>
        </>
      ) : (
        <div className="min-w-0 flex-1">
          <textarea
            autoFocus
            aria-label="Log entry"
            className="field grow leading-relaxed"
            maxLength={LIMITS.notes}
            value={draft}
            onFocus={(event) => event.target.setSelectionRange(draft.length, draft.length)}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setDraft(null);
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save();
            }}
          />
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn btn-main btn-small" disabled={!draft.trim()} onClick={save}>
              Save
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
