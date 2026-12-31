import { type KeyboardEvent, useMemo, useState } from 'react';
import { toDay } from '../../../shared/dates.ts';
import { Modal } from '../../components/Overlay.tsx';
import { snooze } from '../../lib/actions.ts';
import { formatWake } from '../../lib/format.ts';
import { setUi, useUi } from '../../lib/ui.ts';

/** Moments to come back to, soonest first. */
export function snoozeOptions(now: Date): { label: string; at: Date }[] {
  const at = (days: number, hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);
  const toSaturday = (6 - now.getDay() + 7) % 7 || 7;
  const toMonday = (1 - now.getDay() + 7) % 7 || 7;
  const later = new Date(now.getTime() + 3 * 3_600_000);
  later.setMinutes(0, 0, 0);
  return [
    ...(now.getHours() < 18 ? [{ label: 'Later today', at: later }] : []),
    { label: 'Tomorrow', at: at(1, 8) },
    ...(toSaturday > 1 ? [{ label: 'This weekend', at: at(toSaturday, 9) }] : []),
    ...(toMonday > 1 ? [{ label: 'Next week', at: at(toMonday, 8) }] : []),
    { label: 'In a month', at: new Date(now.getFullYear(), now.getMonth() + 1, now.getDate(), 8) },
  ];
}

export function SnoozeDialog() {
  const ids = useUi((state) => state.snoozing);
  const close = () => setUi({ snoozing: null });
  return (
    <Modal open={ids !== null} onClose={close} title={ids && ids.length > 1 ? `Snooze ${ids.length} thoughts until` : 'Snooze until'} width="max-w-sm">
      {ids && <SnoozeForm ids={ids} onDone={close} />}
    </Modal>
  );
}

function SnoozeForm({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const now = useMemo(() => new Date(), []);
  const [day, setDay] = useState('');
  const options = snoozeOptions(now);
  const choose = (at: Date) => {
    onDone();
    void snooze(ids, at.toISOString());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target instanceof HTMLInputElement) return;
    const option = options[Number(event.key) - 1];
    if (option) return choose(option.at);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('.menu-item')];
    const from = buttons.findIndex((button) => button === event.target);
    buttons[(from + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div className="grid gap-0.5 px-3 pb-4" onKeyDown={onKeyDown}>
      {options.map(({ label, at }, index) => (
        <button key={label} type="button" autoFocus={index === 0} className="menu-item hover:bg-raised focus:bg-raised" onClick={() => choose(at)}>
          <kbd className="kbd">{index + 1}</kbd>
          <span className="flex-1">{label}</span>
          <span className="text-muted">{formatWake(at.toISOString(), now.getTime())}</span>
        </button>
      ))}
      <form
        className="mt-2 flex items-center gap-2 border-t border-line px-2.5 pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          choose(new Date(`${day}T08:00:00`));
        }}
      >
        <input
          type="date"
          required
          aria-label="Another date"
          className="field min-w-0 flex-1"
          min={toDay(new Date(now.getTime() + 86_400_000))}
          value={day}
          onChange={(event) => setDay(event.target.value)}
        />
        <button type="submit" className="btn">
          Snooze
        </button>
      </form>
    </div>
  );
}
