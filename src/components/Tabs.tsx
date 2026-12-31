export interface TabItem<T extends string> {
  key: T;
  label: string;
  count?: number;
}

/** The line under them belongs to the row they sit in, which may hold more than tabs. */
export function Tabs<T extends string>({ label, value, items, onChange }: { label: string; value: T; items: readonly TabItem<T>[]; onChange: (key: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar flex gap-1 overflow-x-auto">
      {items.map(({ key, label: name, count }) => {
        const on = key === value;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={on}
            className={`relative shrink-0 px-3 py-2 font-cond text-lg font-semibold pointer-coarse:min-h-11 ${on ? 'text-ink' : 'text-muted hover:text-ink'}`}
            onClick={() => onChange(key)}
          >
            {name} {count !== undefined && <span className={`tabular-nums ${on ? 'text-volt' : 'text-faint'}`}>{count}</span>}
            {on && <span className="absolute inset-x-1.5 bottom-0 h-0.5 bg-volt" />}
          </button>
        );
      })}
    </div>
  );
}
