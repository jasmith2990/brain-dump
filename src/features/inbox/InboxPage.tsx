import { AlarmClock, Archive, FolderInput, Inbox as InboxIcon, Search, SlidersHorizontal, Tag as TagIcon, Trash2, X } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { IMPORTANCE, IMPORTANCE_LABEL } from '../../../shared/constants.ts';
import { ageInDays, importanceRank, isSnoozed, titleOf } from '../../../shared/thoughts.ts';
import type { Importance, Thought } from '../../../shared/types.ts';
import { ImportanceMenu, Slashes } from '../../components/Importance.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import { TagInput, useKnownTags } from '../../components/Tags.tsx';
import { addTags, archive, remove, setImportance, unarchive } from '../../lib/actions.ts';
import { plural } from '../../lib/format.ts';
import { useHasKeyboard, useHotkeys, useNow, useQuery, useTitle } from '../../lib/hooks.ts';
import { useUnsent } from '../../lib/outbox.ts';
import { useThoughts } from '../../lib/store.ts';
import { setUi } from '../../lib/ui.ts';
import { openCapture } from '../capture/CaptureBar.tsx';
import { BrainStage } from '../home/BrainStage.tsx';
import { ThoughtEditor } from './ThoughtEditor.tsx';
import { ThoughtRow } from './ThoughtRow.tsx';

const TABS = [
  { key: 'waiting', label: 'Waiting', empty: 'The dump is empty', hint: 'Everything has been sorted. Enjoy the quiet, or dump the next thought.' },
  { key: 'snoozed', label: 'Snoozed', empty: 'Nothing is snoozed', hint: 'Snoozed thoughts leave the inbox and come back when you ask them to.' },
  { key: 'archived', label: 'Archived', empty: 'Nothing is archived', hint: 'Archived thoughts stay here until you delete them.' },
  { key: 'promoted', label: 'Promoted', empty: 'Nothing has been promoted yet', hint: 'Thoughts that became part of a project are listed here.' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const AGES: Record<string, { label: string; test: (days: number) => boolean }> = {
  today: { label: 'Last 24 hours', test: (days) => days < 1 },
  week: { label: 'Last 7 days', test: (days) => days < 7 },
  stale: { label: 'Older than 7 days', test: (days) => days >= 7 },
  month: { label: 'Older than 30 days', test: (days) => days >= 30 },
};
const PAGE = 100;

function tabOf(thought: Thought, now: number): Tab {
  if (thought.status !== 'inbox') return thought.status;
  return isSnoozed(thought, now) ? 'snoozed' : 'waiting';
}

export default function InboxPage() {
  const now = useNow();
  const thoughts = useThoughts();
  const unsent = useUnsent();
  const knownTags = useKnownTags();
  const hasKeyboard = useHasKeyboard();
  const query = useQuery();
  const tab = (TABS.find((item) => item.key === query.get('tab')) ?? TABS[0]).key;
  const search = query.get('q');
  const level = query.get('importance');
  const tag = query.get('tag');
  const age = query.get('age');
  const sort = query.get('sort');
  const isFiltered = Boolean(search || level || tag || age);

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  /** Only matters on a phone. Anywhere else the filters are always there. */
  const [showFilters, setShowFilters] = useState(false);
  const searchField = useRef<HTMLInputElement>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const anchor = useRef<string | null>(null);

  const counts = useMemo(() => {
    const result: Record<Tab, number> = { waiting: unsent.length, snoozed: 0, archived: 0, promoted: 0 };
    for (const thought of thoughts) result[tabOf(thought, now)]++;
    return result;
  }, [thoughts, unsent, now]);
  useTitle(counts.waiting > 0 ? `Inbox (${counts.waiting})` : 'Inbox');

  const items = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const list = [...(tab === 'waiting' ? unsent : []), ...thoughts.filter((thought) => tabOf(thought, now) === tab)].filter(
      (thought) =>
        words.every((word) => thought.text.toLowerCase().includes(word) || thought.tags.some((item) => `#${item}`.includes(word))) &&
        (!level || (thought.importance ?? 'none') === level) &&
        (!tag || thought.tags.includes(tag)) &&
        (!age || (AGES[age]?.test(ageInDays(thought.createdAt, now)) ?? true)),
    );
    const newest = (a: Thought, b: Thought) => b.createdAt.localeCompare(a.createdAt);
    const orders: Record<string, (a: Thought, b: Thought) => number> = {
      oldest: (a, b) => -newest(a, b),
      importance: (a, b) => importanceRank(a.importance) - importanceRank(b.importance) || newest(a, b),
    };
    const usual: Record<Tab, (a: Thought, b: Thought) => number> = {
      waiting: newest,
      snoozed: (a, b) => (a.snoozedUntil ?? '').localeCompare(b.snoozedUntil ?? ''),
      archived: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      promoted: (a, b) => (b.promotedTo?.at ?? '').localeCompare(a.promotedTo?.at ?? ''),
    };
    return list.sort(orders[sort] ?? usual[tab]);
  }, [thoughts, unsent, now, tab, search, level, tag, age, sort]);

  // When the current thought leaves the list, the one that takes its place becomes current.
  const lastIndex = useRef(0);
  const found = items.findIndex((thought) => thought.id === cursor);
  const index = found >= 0 ? found : Math.min(lastIndex.current, items.length - 1);
  const current = items[index];
  useEffect(() => {
    lastIndex.current = Math.max(0, index);
  });

  const rowHadFocus = useRef(false);
  useEffect(() => {
    if (current && rowHadFocus.current && document.activeElement === document.body) rows.current.get(current.id)?.focus();
  }, [current]);

  const chosen = items.filter((thought) => selected.has(thought.id)).map((thought) => thought.id);
  const targets = chosen.length > 0 ? chosen : current ? [current.id] : [];

  const goTo = (tabKey: Tab) => {
    query.set({ tab: tabKey === 'waiting' ? '' : tabKey });
    setSelected(new Set());
    setCursor(null);
    setEditing(null);
    setLimit(PAGE);
    lastIndex.current = 0;
  };

  const focusRow = (id: string) => {
    const row = rows.current.get(id);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  };

  const move = (step: number, extend: boolean) => {
    const next = items[Math.max(0, Math.min(items.length - 1, index + step))];
    if (!next) return;
    if (extend && current) setSelected(new Set([...selected, current.id, next.id]));
    setCursor(next.id);
    // Right away, because a later focus could pull the cursor out of an editor opened since.
    if (index + step < limit) return focusRow(next.id);
    setLimit(limit + PAGE);
    requestAnimationFrame(() => focusRow(next.id));
  };

  const toggle = (id: string, range = false) => {
    const next = new Set(selected);
    const from = items.findIndex((thought) => thought.id === anchor.current);
    const to = items.findIndex((thought) => thought.id === id);
    if (range && from >= 0) {
      for (const thought of items.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(thought.id);
    } else if (!next.delete(id)) {
      next.add(id);
    }
    anchor.current = id;
    setSelected(next);
    setCursor(id);
  };

  const allSelected = items.length > 0 && chosen.length === items.length;
  const selectAll = () => setSelected(allSelected ? new Set() : new Set(items.map((thought) => thought.id)));
  const act = (action: (ids: string[]) => unknown) => {
    if (targets.length > 0) action(targets);
  };
  const edit = (id: string | null) => {
    const thought = items.find((item) => item.id === id);
    if (thought && (thought.status === 'promoted' || unsent.includes(thought))) return;
    if (id) setCursor(id);
    else if (editing) requestAnimationFrame(() => document.activeElement === document.body && rows.current.get(editing)?.focus());
    setEditing(id);
  };

  useHotkeys((key, event) => {
    if (/^[0-5]$/.test(key)) {
      if (tab === 'promoted' || targets.length === 0) return false;
      void setImportance(targets, key === '0' ? null : IMPORTANCE[Number(key) - 1]!);
      return true;
    }
    switch (key) {
      case 'ArrowDown':
      case 'j':
        move(1, event.shiftKey);
        return true;
      case 'ArrowUp':
      case 'k':
        move(-1, event.shiftKey);
        return true;
      case 'x':
        if (current) toggle(current.id);
        return true;
      case 'a':
        selectAll();
        return true;
      case 'Escape':
        setSelected(new Set());
        return true;
      case '/':
        searchField.current?.focus();
        return true;
      case 'Enter':
        if (current) edit(current.id);
        return true;
      case 'p':
        if (tab === 'waiting' || tab === 'snoozed') act((ids) => setUi({ promoting: ids }));
        return true;
      case 's':
        if (tab === 'waiting' || tab === 'snoozed') act((ids) => setUi({ snoozing: ids }));
        return true;
      case 'e':
        if (tab !== 'promoted') act(tab === 'archived' ? unarchive : archive);
        return true;
      case 'Delete':
        act(remove);
        return true;
    }
    return false;
  });

  const filter = (name: string, label: string, value: string, options: [string, string][]) => (
    <select
      aria-label={label}
      className={`field min-w-0 sm:w-auto! ${value ? 'border-volt-deep! text-volt' : ''}`}
      value={value}
      onChange={(event) => query.set({ [name]: event.target.value })}
    >
      <option value="">{label}</option>
      {options.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  );

  const active = TABS.find((item) => item.key === tab)!;
  return (
    <div className="mx-auto max-w-5xl px-3 pt-8 sm:px-5">
      <h1 className="font-stencil text-3xl tracking-wide">Inbox</h1>

      <div className="mt-4 border-b border-line">
        <Tabs label="Which thoughts" value={tab} items={TABS.map(({ key, label }) => ({ key, label, count: counts[key] }))} onChange={goTo} />
      </div>

      <div className={`mt-4 flex-wrap gap-2 ${items.length > 0 || isFiltered ? 'flex' : 'hidden'}`}>
        <div className="relative min-w-0 flex-1 sm:min-w-52">
          <Search size={18} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            ref={searchField}
            type="search"
            aria-label="Search thoughts"
            placeholder="Search"
            className="field pl-10!"
            value={search}
            onChange={(event) => query.set({ q: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Escape' || event.key === 'Enter' || event.key === 'ArrowDown') {
                event.preventDefault();
                if (event.key === 'Escape') query.set({ q: '' });
                event.currentTarget.blur();
              }
            }}
          />
          {hasKeyboard && !search && <kbd className="kbd pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">/</kbd>}
        </div>
        <button
          type="button"
          className={`btn px-3.5! sm:hidden ${level || tag || age || sort ? 'border-volt-deep! text-volt!' : ''}`}
          aria-label="Filter and sort"
          aria-expanded={showFilters}
          aria-controls="inbox-filters"
          onClick={() => setShowFilters(!showFilters)}
        >
          <SlidersHorizontal size={19} />
        </button>
        <div id="inbox-filters" className={`w-full grid-cols-2 gap-2 sm:contents ${showFilters ? 'grid' : 'hidden'}`}>
          {filter('importance', 'Importance', level, [...IMPORTANCE.map((item): [string, string] => [item, IMPORTANCE_LABEL[item]]), ['none', 'Not sorted yet']])}
          {filter('tag', 'Tag', tag, [...new Set([...knownTags, ...(tag ? [tag] : [])])].map((item) => [item, `#${item}`]))}
          {filter('age', 'Age', age, Object.entries(AGES).map(([key, item]) => [key, item.label]))}
        {filter('sort', tab === 'snoozed' ? 'Next up first' : 'Newest first', sort, [['oldest', 'Oldest first'], ['importance', 'Most important first']])}
        </div>
      </div>

      {items.length > 0 ? (
        <>
          <div
            className={`mt-3 flex min-h-12 flex-wrap items-center px-3 sm:gap-1 sm:px-4 ${
              chosen.length > 0 ? 'cut sticky top-14 z-20 border border-volt-deep bg-raised py-1' : ''
            }`}
          >
            <Check checked={allSelected} mixed={chosen.length > 0 && !allSelected} label="Select all" onClick={selectAll} />
            {chosen.length === 0 ? (
              <span className="ml-1 text-muted">{isFiltered ? `${plural(items.length, 'match', 'matches')}` : 'Select all'}</span>
            ) : (
              <BulkBar ids={chosen} tab={tab} onClear={() => setSelected(new Set())} />
            )}
          </div>

          <ul className="cut mt-1 divide-y divide-line overflow-clip border border-line bg-panel">
            {items.slice(0, limit).map((thought) => (
              <li
                key={thought.id}
                ref={(element) => {
                  if (element) rows.current.set(thought.id, element);
                  else rows.current.delete(thought.id);
                }}
                tabIndex={thought === current ? 0 : -1}
                aria-current={hasKeyboard && thought === current ? true : undefined}
                // With a keyboard, the bar on the current row already shows where the focus is.
                className={hasKeyboard ? 'outline-none' : '-outline-offset-2'}
                onFocus={(event) => {
                  rowHadFocus.current = true;
                  if (event.target === event.currentTarget) setCursor(thought.id);
                }}
              >
                {editing === thought.id ? (
                  <ThoughtEditor thought={thought} onDone={() => edit(null)} />
                ) : (
                  <ThoughtRow
                    thought={thought}
                    now={now}
                    unsent={unsent.includes(thought)}
                    current={hasKeyboard && thought === current}
                    selected={selected.has(thought.id)}
                    leading={
                      <Check
                        checked={selected.has(thought.id)}
                        label={`Select ${titleOf(thought.text)}`}
                        onClick={(range) => toggle(thought.id, range)}
                      />
                    }
                    onEdit={() => edit(thought.id)}
                    onTag={(name) => query.set({ tag: name === tag ? '' : name })}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('button, a') || getSelection()?.toString()) return;
                      if (event.shiftKey) toggle(thought.id, true);
                      else edit(thought.id);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          {items.length > limit && (
            <button type="button" className="btn mx-auto mt-4 flex" onClick={() => setLimit(limit + PAGE)}>
              Show {Math.min(PAGE, items.length - limit)} more
            </button>
          )}
          {hasKeyboard && tab !== 'promoted' && <KeyHints archived={tab === 'archived'} />}
        </>
      ) : isFiltered ? (
        <div className="py-16 text-center">
          <p className="text-lg">Nothing matches.</p>
          <button type="button" className="btn mt-4" onClick={() => query.set({ q: '', importance: '', tag: '', age: '' })}>
            Clear filters
          </button>
        </div>
      ) : (
        <div className="cut mt-5 overflow-clip border border-line bg-panel text-center">
          {tab === 'waiting' && <BrainStage size="small" />}
          <div className="px-5 py-8">
            <h2 className="font-stencil text-2xl tracking-wide">{active.empty}</h2>
            <p className="mt-1 text-muted">{active.hint}</p>
            {tab === 'waiting' && (
              <button type="button" className="btn btn-main mt-5" onClick={openCapture}>
                Dump a thought
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Check({ checked, mixed = false, label, onClick }: { checked: boolean; mixed?: boolean; label: string; onClick: (range: boolean) => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? 'mixed' : checked}
      aria-label={label}
      className="-m-2 grid size-9 shrink-0 place-items-center pointer-coarse:size-11"
      onClick={(event) => {
        event.stopPropagation();
        onClick(event.shiftKey);
      }}
    >
      <span
        className={`cut grid size-4.5 place-items-center border ${checked || mixed ? 'border-volt bg-[var(--action)] text-[var(--on-action)]' : 'border-line-strong'}`}
        style={{ '--cut': '4px' }}
      >
        {(checked || mixed) && (
          <svg viewBox="0 0 12 12" className="size-3" aria-hidden>
            <path d={mixed ? 'M2.500 6h7' : 'M2 6.500 5 9.200 10 3'} fill="none" stroke="currentColor" strokeWidth="2.200" />
          </svg>
        )}
      </span>
    </button>
  );
}

function BulkBar({ ids, tab, onClear }: { ids: string[]; tab: Tab; onClear: () => void }) {
  const isInInbox = tab === 'waiting' || tab === 'snoozed';
  const label = 'max-md:sr-only';
  return (
    <>
      <span className="mr-auto ml-1 font-semibold tabular-nums">
        {ids.length}
        <span className="max-sm:sr-only"> selected</span>
      </span>
      {tab !== 'promoted' && (
        <>
          <ImportanceMenu value={null} onChange={(next: Importance | null) => void setImportance(ids, next)}>
            <button type="button" className="btn btn-quiet btn-small">
              <Slashes level="high" /> <span className={label}>Importance</span>
            </button>
          </ImportanceMenu>
          <Popover.Root>
            <Popover.Trigger className="btn btn-quiet btn-small">
              <TagIcon size={17} aria-hidden /> <span className={label}>Tag</span>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content className="menu anim-fade p-3!" sideOffset={6} collisionPadding={10} aria-label="Add a tag">
                <TagInput value={[]} onChange={(tags) => void addTags(ids, tags)} placeholder="Type, then Enter" />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </>
      )}
      {isInInbox && (
        <>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setUi({ promoting: ids })}>
            <FolderInput size={18} aria-hidden /> <span className={label}>Promote</span>
          </button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setUi({ snoozing: ids })}>
            <AlarmClock size={17} aria-hidden /> <span className={label}>Snooze</span>
          </button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => void archive(ids)}>
            <Archive size={17} aria-hidden /> <span className={label}>Archive</span>
          </button>
        </>
      )}
      {tab === 'archived' && (
        <button type="button" className="btn btn-quiet btn-small" onClick={() => void unarchive(ids)}>
          <InboxIcon size={17} aria-hidden /> <span className={label}>Back to inbox</span>
        </button>
      )}
      <button type="button" className="btn btn-quiet btn-small hover:text-critical!" onClick={() => void remove(ids)}>
        <Trash2 size={17} aria-hidden /> <span className={label}>Delete</span>
      </button>
      <button type="button" className="icon-btn" aria-label="Clear selection" onClick={onClear}>
        <X size={18} />
      </button>
    </>
  );
}

function KeyHints({ archived }: { archived: boolean }) {
  const hints: [string, string][] = [
    ['↑↓', 'move'],
    ['1–5', 'importance'],
    ...(archived
      ? ([['E', 'back to inbox']] as [string, string][])
      : ([
          ['P', 'promote'],
          ['S', 'snooze'],
          ['E', 'archive'],
        ] as [string, string][])),
    ['X', 'select'],
    ['Enter', 'edit'],
    ['?', 'all shortcuts'],
  ];
  return (
    <p className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1 text-[0.9375rem] text-muted">
      {hints.map(([key, text]) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          <kbd className="kbd">{key}</kbd> {text}
        </span>
      ))}
    </p>
  );
}
