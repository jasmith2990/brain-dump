import { AlarmClock, Archive, Check, FolderInput, Inbox, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { LIMITS } from '../../../shared/constants.ts';
import type { Thought } from '../../../shared/types.ts';
import { ImportancePicker } from '../../components/Importance.tsx';
import { TagInput } from '../../components/Tags.tsx';
import { archive, remove, setImportance, setTags, setText, unarchive } from '../../lib/actions.ts';
import { useDraft } from '../../lib/hooks.ts';
import { setUi } from '../../lib/ui.ts';

/** Takes the place of a row while its thought is being edited. Saves as you type. */
export function ThoughtEditor({ thought, onDone }: { thought: Thought; onDone: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const ids = [thought.id];
  const draft = useDraft(thought.text, (text) => {
    if (text.trim()) void setText(thought.id, text);
  });

  useEffect(() => {
    const element = field.current;
    element?.focus();
    element?.setSelectionRange(element.value.length, element.value.length);
  }, []);

  /** Closes the editor first, so the text is saved before the thought goes anywhere. */
  const then = (action: () => void) => () => {
    onDone();
    setTimeout(action);
  };

  return (
    <div className="bg-raised px-4 py-4 shadow-[inset_3px_0_0_var(--volt)]">
      <textarea
        ref={field}
        aria-label="Thought"
        className="field grow max-h-[50dvh] min-h-20 text-lg leading-snug"
        maxLength={LIMITS.thoughtText}
        value={draft.value}
        onFocus={draft.onFocus}
        onBlur={draft.onBlur}
        onChange={(event) => draft.set(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
            event.preventDefault();
            onDone();
          }
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <ImportancePicker value={thought.importance} onChange={(level) => void setImportance(ids, level)} />
        <TagInput value={thought.tags} onChange={(tags) => void setTags(thought.id, tags)} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {thought.status === 'inbox' ? (
          <>
            <button type="button" className="btn btn-small" onClick={then(() => setUi({ promoting: ids }))}>
              <FolderInput size={17} aria-hidden /> Promote
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={then(() => setUi({ snoozing: ids }))}>
              <AlarmClock size={17} aria-hidden /> Snooze
            </button>
            <button type="button" className="btn btn-quiet btn-small" onClick={then(() => void archive(ids))}>
              <Archive size={17} aria-hidden /> Archive
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-small" onClick={then(() => void unarchive(ids))}>
            <Inbox size={17} aria-hidden /> Back to inbox
          </button>
        )}
        <button type="button" className="btn btn-quiet btn-small" onClick={then(() => void remove(ids))}>
          <Trash2 size={17} aria-hidden /> Delete
        </button>
        <button type="button" className="btn btn-main btn-small ml-auto" onClick={onDone}>
          <Check size={17} aria-hidden /> Done
        </button>
      </div>
    </div>
  );
}
