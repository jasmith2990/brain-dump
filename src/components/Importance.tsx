import type { ReactNode } from 'react';
import { IMPORTANCE, IMPORTANCE_LABEL } from '../../shared/constants.ts';
import type { Importance } from '../../shared/types.ts';
import { Menu, MenuItem } from './Menu.tsx';

const LIT: Record<Importance, number> = { critical: 4, high: 3, medium: 2, low: 1, someday: 0 };

export const IMPORTANCE_COLOR: Record<Importance, string> = {
  critical: 'text-critical',
  high: 'text-high',
  medium: 'text-medium',
  low: 'text-low',
  someday: 'text-someday',
};

/** The vents on the title plate: the more of them lit, the more it matters. Someday is hollow, and all dark means not sorted yet. */
export function Slashes({ level, className = '' }: { level: Importance | null; className?: string }) {
  return (
    <svg
      viewBox="0 0 27 14"
      aria-hidden
      className={`h-3.5 w-6.75 shrink-0 ${level ? IMPORTANCE_COLOR[level] : ''} ${className}`}
    >
      {[0, 1, 2, 3].map((index) => (
        <path
          key={index}
          d={`M${index * 6 + 5.3} .7h3.200l-4.300 12.600H${index * 6 + 1}z`}
          fill={level === 'someday' ? 'none' : level && index < LIT[level] ? 'currentColor' : 'var(--line)'}
          stroke={level === 'someday' ? 'currentColor' : 'none'}
          strokeWidth="1"
        />
      ))}
    </svg>
  );
}

/** Spelled out, for places with room. */
export function ImportanceBadge({ level }: { level: Importance }) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-cond text-[0.9375rem] font-semibold ${IMPORTANCE_COLOR[level]}`}>
      <Slashes level={level} /> {IMPORTANCE_LABEL[level]}
    </span>
  );
}

export const importanceName = (level: Importance | null) => (level ? IMPORTANCE_LABEL[level] : 'Not sorted yet');

/** Five toggles in a row. Picking the active one again clears it. */
export function ImportancePicker({
  value,
  onChange,
  keys,
}: {
  value: Importance | null;
  onChange: (next: Importance | null) => void;
  /** Shown in the tooltip, for example "Alt+". */
  keys?: string;
}) {
  return (
    <div role="group" aria-label="Importance" className="flex gap-1">
      {IMPORTANCE.map((level, index) => {
        const active = value === level;
        return (
          <button
            key={level}
            type="button"
            aria-pressed={active}
            aria-label={IMPORTANCE_LABEL[level]}
            title={keys ? `${IMPORTANCE_LABEL[level]} (${keys}${index + 1})` : IMPORTANCE_LABEL[level]}
            onClick={() => onChange(active ? null : level)}
            className={`cut flex h-9 items-center gap-1.5 border px-2 font-cond text-[0.9375rem] font-semibold pointer-coarse:h-11 pointer-coarse:px-2.5 ${
              active ? `border-current bg-raised ${IMPORTANCE_COLOR[level]}` : 'border-transparent text-muted hover:bg-raised hover:text-ink'
            }`}
            style={{ '--cut': '6px' }}
          >
            <Slashes level={level} />
            <span className={active ? '' : 'max-sm:hidden'}>{IMPORTANCE_LABEL[level]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Opens from whatever is given as `children`. */
export function ImportanceMenu({
  value,
  onChange,
  canClear = true,
  children,
}: {
  value: Importance | null;
  onChange: (next: Importance | null) => void;
  canClear?: boolean;
  children: ReactNode;
}) {
  return (
    <Menu trigger={children} align="start">
      {IMPORTANCE.map((level, index) => (
        <MenuItem key={level} onSelect={() => onChange(level)} hint={String(index + 1)} active={value === level}>
          <Slashes level={level} />
          <span className="flex-1">{IMPORTANCE_LABEL[level]}</span>
        </MenuItem>
      ))}
      {canClear && (
        <MenuItem onSelect={() => onChange(null)} hint="0" active={value === null}>
          <Slashes level={null} />
          <span className="flex-1">Not sorted yet</span>
        </MenuItem>
      )}
    </Menu>
  );
}
