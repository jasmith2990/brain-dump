import { lazy, type ReactNode, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { LIMITS } from '../../shared/constants.ts';
import { useDraft } from '../lib/hooks.ts';

const Markdown = lazy(() => import('./Markdown.tsx'));

export function Formatted({ text }: { text: string }) {
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
      <Markdown text={text} />
    </Suspense>
  );
}

function Foldable({ height, children }: { height: number; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [isLong, setIsLong] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  useLayoutEffect(() => {
    const element = content.current;
    if (!element) return;
    // A little over the limit is not worth folding.
    const observer = new ResizeObserver(() => setIsLong(element.offsetHeight > height * 1.3));
    observer.observe(element);
    return () => observer.disconnect();
  }, [height]);

  const fade = 'linear-gradient(#000 65%, transparent)';
  return (
    <>
      <div style={isLong && !isOpen ? { maxHeight: height, overflow: 'hidden', maskImage: fade, WebkitMaskImage: fade } : undefined}>
        <div ref={content}>{children}</div>
      </div>
      {isLong && (
        <button
          type="button"
          aria-expanded={isOpen}
          className="mt-1 mr-4 font-cond font-semibold text-volt hover:underline"
          onClick={(event) => {
            event.stopPropagation();
            setIsOpen(!isOpen);
          }}
        >
          {isOpen ? 'Show less' : 'Show all'}
        </button>
      )}
    </>
  );
}

/** Reads as formatted Markdown with working links. Click to edit; it saves by itself. */
export function NotesField({
  value,
  onSave,
  label,
  placeholder,
  autoOpen = false,
  foldAt,
  onClose,
}: {
  value: string;
  onSave: (next: string) => void;
  label: string;
  placeholder: string;
  /** Start in the field, ready to type. */
  autoOpen?: boolean;
  /** Fold up anything much taller than this many pixels. */
  foldAt?: number;
  onClose?: () => void;
}) {
  const [editing, setEditing] = useState(autoOpen);
  const draft = useDraft(value, onSave);

  if (editing || !draft.value.trim()) {
    return (
      <textarea
        aria-label={label}
        placeholder={placeholder}
        maxLength={LIMITS.notes}
        autoFocus={editing}
        rows={editing ? 4 : 1}
        value={draft.value}
        className="field grow leading-relaxed"
        onFocus={(event) => {
          draft.onFocus();
          setEditing(true);
          event.target.setSelectionRange(event.target.value.length, event.target.value.length);
        }}
        onBlur={() => {
          draft.onBlur();
          setEditing(false);
          onClose?.();
        }}
        onChange={(event) => draft.set(event.target.value)}
        data-own-escape
        onKeyDown={(event) => event.key === 'Escape' && event.currentTarget.blur()}
      />
    );
  }

  return (
    <div
      className="cut -mx-3 border border-transparent px-3 py-2 hover:border-line"
      onClick={(event) => {
        const isLink = (event.target as HTMLElement).closest('a');
        if (!isLink && !getSelection()?.toString()) setEditing(true);
      }}
    >
      {foldAt ? (
        <Foldable height={foldAt}>
          <Formatted text={draft.value} />
        </Foldable>
      ) : (
        <Formatted text={draft.value} />
      )}
      <button type="button" className="mt-1 font-cond font-semibold text-muted hover:text-volt" onClick={() => setEditing(true)}>
        Edit {label.toLowerCase()}
      </button>
    </div>
  );
}
