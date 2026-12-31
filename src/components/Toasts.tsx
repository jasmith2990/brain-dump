import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { dismissToast, type ToastItem, useUi } from '../lib/ui.ts';

export function Toasts() {
  const toasts = useUi((state) => state.toasts);
  return (
    <div
      role="status"
      aria-live="polite"
      // A phone has room for the latest one only. More would cover what you are working on.
      className="pointer-events-none fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-60 grid justify-items-center gap-2 max-md:[&>:not(:last-child)]:hidden md:right-auto md:bottom-5 md:left-5 md:justify-items-start"
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

function Toast({ toast }: { toast: ToastItem }) {
  const [held, setHeld] = useState(false);
  const { id, text, tone, undo, actions } = toast;
  const hasActions = undo !== null || actions.length > 0;

  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => dismissToast(id), tone === 'error' || hasActions ? 8000 : 3500);
    return () => clearTimeout(timer);
  }, [id, held, tone, hasActions]);

  const run = (action: () => void) => () => {
    dismissToast(id);
    action();
  };

  return (
    <div
      data-toast
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={`cut anim-rise pointer-events-auto flex max-w-xl items-center gap-1 border bg-raised py-1.5 pr-1.5 pl-4 shadow-float ${
        tone === 'error' ? 'border-critical' : 'border-line-strong'
      } ${actions.length > 0 ? 'max-sm:flex-wrap max-sm:justify-end' : ''}`}
    >
      <p className={`min-w-0 py-1 pr-2 [overflow-wrap:anywhere] ${actions.length > 0 ? 'max-sm:basis-full' : ''}`}>{text}</p>
      {actions.map((action) => (
        <button key={action.label} type="button" className="btn btn-quiet btn-small" onClick={run(action.run)}>
          {action.label}
        </button>
      ))}
      {undo && (
        <button type="button" className="btn btn-quiet btn-small text-volt!" onClick={run(undo)}>
          Undo
        </button>
      )}
      <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismissToast(id)}>
        <X size={18} />
      </button>
    </div>
  );
}
