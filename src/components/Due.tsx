import { CalendarDays, X } from 'lucide-react';
import { type DueTone, formatDue } from '../lib/format.ts';
import { useNow } from '../lib/hooks.ts';

const TONE: Record<DueTone, string> = { late: 'text-critical', soon: 'text-high', normal: 'text-muted' };

export function DueLabel({ day, done = false }: { day: string; done?: boolean }) {
  const { text, tone } = formatDue(day, useNow());
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${done ? 'text-faint' : TONE[tone]}`}>
      <CalendarDays size={15} aria-hidden />
      {text}
    </span>
  );
}

/** A label with the real date input lying invisibly on top, so every device shows its own picker. */
export function DueField({ value, onChange }: { value: string | null; onChange: (day: string | null) => void }) {
  return (
    <span className="inline-flex items-center">
      <span className="btn btn-small relative font-normal! has-focus-visible:border-volt">
        {value ? (
          <DueLabel day={value} />
        ) : (
          <span className="inline-flex items-center gap-1.5 text-muted">
            <CalendarDays size={16} aria-hidden /> Due date
          </span>
        )}
        <input
          type="date"
          aria-label="Due date"
          value={value ?? ''}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          onChange={(event) => onChange(event.target.value || null)}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker();
            } catch {
              // Older browsers open their picker by themselves.
            }
          }}
        />
      </span>
      {value && (
        <button type="button" className="icon-btn" aria-label="Remove due date" onClick={() => onChange(null)}>
          <X size={16} />
        </button>
      )}
    </span>
  );
}
