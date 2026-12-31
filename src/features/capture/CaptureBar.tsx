import { CornerDownLeft, FolderInput, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { normalizeTags, parseCapture } from '../../../shared/capture.ts';
import { IMPORTANCE, LIMITS, PERSONAL } from '../../../shared/constants.ts';
import type { Importance } from '../../../shared/types.ts';
import { ImportancePicker } from '../../components/Importance.tsx';
import { useKnownTags } from '../../components/Tags.tsx';
import { feedback, strike } from '../../lib/feedback.ts';
import { plural } from '../../lib/format.ts';
import { useHasKeyboard } from '../../lib/hooks.ts';
import { capture, discard, useOutbox } from '../../lib/outbox.ts';
import { remove } from '../../lib/actions.ts';
import { useApp, useSpace } from '../../lib/store.ts';
import { setUi, toast } from '../../lib/ui.ts';

interface Draft {
  text: string;
  level: Importance | null;
  tags: string[];
}
const EMPTY: Draft = { text: '', level: null, tags: [] };
/** Per space, so a half-typed thought survives moving around but never turns up among other people's. */
const kept = new Map<string, Draft>();

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl';
export const ALT = isMac ? '⌥' : 'Alt';

const BULLET = /^\s*(?:[-*+•]\s+(?:\[[ xX]?\]\s*)?|\d+[.)]\s+)/;

/** The Home page's capture bar, while it is on screen. */
export const homeCapture: { focus: (() => void) | null } = { focus: null };

export function openCapture(): void {
  if (homeCapture.focus) homeCapture.focus();
  else setUi({ captureOpen: true });
}

export function CaptureBar({ home, onDone }: { home?: boolean; onDone?: () => void }) {
  const space = useSpace();
  const place = space?.id ?? PERSONAL;
  const [draft, setDraft] = useState(kept.get(place) ?? EMPTY);
  const field = useRef<HTMLTextAreaElement>(null);
  const hasKeyboard = useHasKeyboard();
  const knownTags = useKnownTags();

  const update = (change: Partial<Draft>) => {
    const next = { ...draft, ...change };
    kept.set(place, next);
    setDraft(next);
  };

  const parsed = parseCapture(draft.text);
  const level = draft.level ?? parsed.importance;
  const tags = normalizeTags([...draft.tags, ...parsed.tags]);
  const lines = draft.text.split('\n').filter((line) => line.replace(BULLET, '').trim());
  // Four fit on one line of a phone.
  const suggestions = knownTags.filter((tag) => !tags.includes(tag)).slice(0, hasKeyboard ? 5 : 4);

  useLayoutEffect(() => {
    if (!home) return;
    homeCapture.focus = () => {
      field.current?.focus();
      field.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    return () => {
      homeCapture.focus = null;
    };
  }, [home]);

  useEffect(() => {
    // On a phone this would pop up the on-screen keyboard before anything was asked for.
    if (!home || hasKeyboard) field.current?.focus({ preventScroll: true });
  }, [home, hasKeyboard]);

  const finish = () => {
    feedback('dump');
    strike();
    update(EMPTY);
    field.current?.focus();
    onDone?.();
  };

  const dump = (andPromote: boolean) => {
    if (!parsed.text) return field.current?.focus();
    const { id, saved } = capture({ text: parsed.text, importance: level, tags });
    finish();
    if (andPromote) {
      void saved.then((ok) => {
        if (useApp.getState().space !== place) return;
        if (ok) setUi({ promoting: [id] });
        else toast('Kept in this browser for now. You can promote it once it has been saved.');
      });
    } else if (!home) {
      toast('In the dump', { undo: () => void takeBack(id) });
    }
  };

  const dumpEachLine = () => {
    for (const line of lines) {
      const each = parseCapture(line.replace(BULLET, ''));
      if (!each.text) continue;
      capture({
        text: each.text,
        importance: draft.level ?? each.importance,
        tags: normalizeTags([...draft.tags, ...each.tags]),
      });
    }
    toast(`${plural(lines.length, 'thought')} in the dump`);
    finish();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      dump(event.ctrlKey || event.metaKey);
    }
    // By position, because Alt + digit types other characters on some keyboards.
    const digit = /^(?:Digit|Numpad)([1-5])$/.exec(event.code)?.[1];
    if (event.altKey && digit) {
      event.preventDefault();
      const next = IMPORTANCE[Number(digit) - 1]!;
      update({ level: level === next ? null : next });
    }
  };

  return (
    <div className="plate strip live-edge shadow-float" style={{ '--cut': '16px' }}>
      <textarea
        ref={field}
        rows={1}
        value={draft.text}
        maxLength={LIMITS.thoughtText}
        aria-label="New thought"
        aria-keyshortcuts="n"
        placeholder={space ? `A thought for ${space.name}` : 'What’s in your head?'}
        enterKeyHint="send"
        className="grow block max-h-[40dvh] w-full bg-transparent px-5 pt-5 pb-3 text-2xl! leading-snug outline-none placeholder:text-faint sm:px-6 sm:pt-6 sm:text-[1.75rem]!"
        onChange={(event) => update({ text: event.target.value })}
        onKeyDown={onKeyDown}
      />
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 px-5 pb-2 font-cond font-semibold sm:px-6">
        {tags.map((tag) => (
          <span key={tag} className="inline-flex items-center text-bronze">
            #{tag}
            {draft.tags.includes(tag) && (
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                className="grid size-6 place-items-center text-faint hover:text-critical pointer-coarse:size-10"
                onClick={() => update({ tags: draft.tags.filter((item) => item !== tag) })}
              >
                <X size={14} />
              </button>
            )}
          </span>
        ))}
        {suggestions.map((tag) => (
          <button
            key={tag}
            type="button"
            className="font-medium text-faint hover:text-bronze pointer-coarse:min-h-10"
            onClick={() => {
              update({ tags: [...draft.tags, tag] });
              field.current?.focus();
            }}
          >
            +{tag}
          </button>
        ))}
        {knownTags.length === 0 && tags.length === 0 && (
          <span className="font-medium text-faint">Type #tags and !high right in the thought</span>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 sm:px-4">
        <ImportancePicker value={level} onChange={(next) => update({ level: next })} keys={`${ALT}+`} />
        <div className="ml-auto flex items-center gap-2 max-sm:w-full">
          {lines.length > 1 ? (
            <button type="button" className="btn btn-quiet max-sm:flex-1" onClick={dumpEachLine}>
              Save as {lines.length} thoughts
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-quiet max-sm:flex-1"
              title={`Dump it and pick a project (${MOD}+Enter)`}
              disabled={!parsed.text}
              onClick={() => dump(true)}
            >
              <FolderInput size={18} aria-hidden /> Dump & promote
            </button>
          )}
          <button type="button" className="btn btn-main font-stencil! text-lg! font-normal! tracking-wide max-sm:flex-1" onClick={() => dump(false)}>
            Dump it <CornerDownLeft size={18} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

async function takeBack(id: string) {
  if (useOutbox.getState().items.some((item) => item.id === id)) discard(id);
  if (useApp.getState().data.thoughts.some((thought) => thought.id === id)) await remove([id]);
}
