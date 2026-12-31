import { CloudOff } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { plural } from '../../lib/format.ts';
import { useOutbox } from '../../lib/outbox.ts';
import { useApp } from '../../lib/store.ts';

/** True once `on` has held for a moment, so a short hiccup does not flash a warning. */
function useSettled(on: boolean, ms: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!on) return setSettled(false);
    const timer = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return settled;
}

function Bar({ icon, tone, children }: { icon: ReactNode; tone: string; children: ReactNode }) {
  return (
    <div className={`anim-fade border-b border-line bg-raised shadow-[inset_4px_0_0_currentColor] ${tone}`}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-5">
        <span className="shrink-0 self-start pt-0.5">{icon}</span>
        <div className="min-w-60 flex-1 text-ink">{children}</div>
      </div>
    </div>
  );
}

export function SyncBanner() {
  const offline = useSettled(!useApp((state) => state.connected), 1500);
  const unsent = useOutbox((state) => state.items.length);
  if (!offline) return null;
  return (
    <Bar tone="text-critical" icon={<CloudOff size={20} />}>
      <p className="font-semibold">You are offline.</p>
      <p className="text-muted">
        {unsent === 0
          ? 'You can still dump thoughts. They are kept in this browser and saved'
          : `${plural(unsent, 'new thought is', 'new thoughts are')} kept in this browser and will be saved`}{' '}
        as soon as the connection is back. Other changes have to wait until then.
      </p>
    </Bar>
  );
}
