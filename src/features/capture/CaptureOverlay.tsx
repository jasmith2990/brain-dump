import { Dialog } from 'radix-ui';
import { setUi, useUi } from '../../lib/ui.ts';
import { CaptureBar } from './CaptureBar.tsx';

/** The same capture bar, reachable from every page. */
export function CaptureOverlay() {
  const open = useUi((state) => state.captureOpen);
  const close = () => setUi({ captureOpen: false });
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-40 bg-[rgb(4_7_10/0.74)]" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="anim-rise fixed inset-x-0 top-[max(1rem,16dvh)] z-40 mx-auto w-[calc(100%-1.5rem)] max-w-4xl outline-none"
        >
          <Dialog.Title className="sr-only">Dump a thought</Dialog.Title>
          <CaptureBar onDone={close} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
