import { X } from 'lucide-react';
import { AlertDialog, Dialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { useUi } from '../lib/ui.ts';

const SHADE = 'anim-fade fixed inset-0 z-40 bg-[rgb(4_7_10/0.74)]';

/** Fields marked data-own-escape use Escape themselves, so the dialog around them stays open. */
const leaveEscapeToField = (event: KeyboardEvent) => {
  if (event.target instanceof Element && event.target.closest('[data-own-escape]')) event.preventDefault();
};

/**
 * Clicking Undo on a toast should not close the dialog it was about. By the time this runs
 * the toast may be gone from the page, so the mark is on the toast and not on its container.
 */
const ignoreToasts = (event: Event) => {
  const { target } = (event as CustomEvent<{ originalEvent: Event }>).detail.originalEvent;
  if (target instanceof Element && target.closest('[data-toast]')) event.preventDefault();
};

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={SHADE} />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={leaveEscapeToField}
          onInteractOutside={ignoreToasts}
          className={`plate strip anim-rise fixed inset-x-0 top-[max(1rem,9dvh)] z-40 mx-auto flex max-h-[min(82dvh,52rem)] w-[calc(100%-1.5rem)] flex-col shadow-float outline-none ${width}`}
        >
          <div className="flex items-start gap-3 px-5 pt-4 pb-2">
            <Dialog.Title className="min-w-0 flex-1 font-cond text-xl leading-tight font-semibold [overflow-wrap:anywhere]">{title}</Dialog.Title>
            <Dialog.Close className="icon-btn -mt-1 -mr-2" aria-label="Close">
              <X size={20} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Slides in from the right. Fills the screen on a phone. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={SHADE} />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={leaveEscapeToField}
          onInteractOutside={ignoreToasts}
          onOpenAutoFocus={(event) => {
            // Focusing the first field would open the keyboard on a phone right away.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          className="anim-slide fixed inset-y-0 right-0 z-40 flex w-full max-w-2xl flex-col border-l border-line-strong bg-panel shadow-float outline-none"
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const SheetClose = () => (
  <Dialog.Close className="icon-btn" aria-label="Close">
    <X size={20} />
  </Dialog.Close>
);

/** Shows whatever `ask()` was called with. */
export function ConfirmHost() {
  const question = useUi((state) => state.question);
  return (
    <AlertDialog.Root open={question !== null} onOpenChange={(next) => !next && question?.answer(false)}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={`${SHADE} z-50!`} />
        {question && (
          <AlertDialog.Content className="plate strip anim-rise fixed inset-x-0 top-[20dvh] z-50 mx-auto w-[calc(100%-1.5rem)] max-w-md p-5 shadow-float outline-none">
            <AlertDialog.Title className="font-cond text-xl leading-tight font-semibold [overflow-wrap:anywhere]">{question.title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-muted">{question.body}</AlertDialog.Description>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <AlertDialog.Cancel className="btn btn-quiet">Cancel</AlertDialog.Cancel>
              <AlertDialog.Action className={`btn ${question.danger ? 'btn-danger' : 'btn-main'}`} onClick={() => question.answer(true)}>
                {question.action}
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        )}
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
