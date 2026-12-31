import { CloudOff, Cloud, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Link } from 'wouter';
import { formatStamp } from '../../lib/format.ts';
import { useApp, useSpace } from '../../lib/store.ts';

/** One line about whether everything typed so far is safely online. */
export function useSaveText(): { text: string; tone: string; state: 'ok' | 'busy' | 'bad' } {
  const sync = useApp((state) => state.sync);
  const connected = useApp((state) => state.connected);
  if (!connected) return { text: 'Offline', tone: 'text-critical', state: 'bad' };
  if (!sync) return { text: '', tone: 'text-muted', state: 'busy' };
  switch (sync.phase) {
    case 'saving':
      return { text: 'Saving…', tone: 'text-muted', state: 'busy' };
    default:
      return { text: sync.lastSavedAt ? `Saved ${formatStamp(sync.lastSavedAt)}` : 'Ready', tone: 'text-muted', state: 'ok' };
  }
}

export function SaveStatus() {
  const { text, tone, state } = useSaveText();
  const connected = useApp((app) => app.connected);
  const space = useSpace();
  const Icon = !connected ? CloudOff : state === 'bad' ? TriangleAlert : state === 'busy' ? LoaderCircle : Cloud;

  return (
    <Popover.Root>
      <Popover.Trigger className={`cut flex h-9 items-center gap-2 px-2 whitespace-nowrap tabular-nums hover:bg-raised pointer-coarse:h-11 ${tone}`} style={{ '--cut': '6px' }}>
        <Icon size={17} className={state === 'busy' ? 'animate-spin' : state === 'ok' ? 'text-volt' : ''} aria-hidden />
        <span className="max-xl:sr-only">{text}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu anim-fade w-88 max-w-[calc(100vw-1.5rem)] p-4!" align="end" sideOffset={6} collisionPadding={10}>
          <p className="font-cond text-lg font-semibold">{text}</p>
          <p className="mt-2 text-muted">{space ? `Everything here is saved online for everyone in ${space.name}.` : 'Everything is saved online. Only your account can open it.'}</p>
          <div className="mt-3 flex gap-2">
            <Popover.Close asChild>
              <Link href="/settings" className="btn btn-small">
                Backups
              </Link>
            </Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
