import type { ReactNode } from 'react';

/** A few options side by side, one of them on. With an icon, the label is only read aloud. */
export function Switcher<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (next: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="cut flex border border-line bg-well p-0.5" style={{ '--cut': '8px' }}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={option.icon ? option.label : undefined}
            title={option.icon ? option.label : undefined}
            className={`cut grid min-h-9 min-w-9 place-items-center px-3 font-cond font-semibold tabular-nums pointer-coarse:min-h-10 ${
              option.icon ? 'px-2!' : ''
            } ${on ? 'bg-volt/12 text-volt' : 'text-muted hover:text-ink'}`}
            style={{ '--cut': '6px' }}
            onClick={() => onChange(option.value)}
          >
            {option.icon ?? option.label}
          </button>
        );
      })}
    </div>
  );
}
