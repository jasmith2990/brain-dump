import { type ReactNode, useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { isBlocked, isTyping } from '../../lib/hooks.ts';
import { setUi, undoLatest } from '../../lib/ui.ts';
import { openCapture } from '../capture/CaptureBar.tsx';
import { CaptureOverlay } from '../capture/CaptureOverlay.tsx';
import { PromoteDialog } from '../capture/PromoteDialog.tsx';
import { SnoozeDialog } from '../capture/SnoozeDialog.tsx';
import { Footer, TabBar, TopBar } from './Chrome.tsx';
import { HelpDialog } from './HelpDialog.tsx';
import { PAGES } from './nav.ts';
import { SyncBanner } from './SyncBanner.tsx';

function useGlobalKeys(): void {
  const [, navigate] = useLocation();
  const lastG = useRef(0);

  useEffect(() => {
    const use = (event: KeyboardEvent, action: () => void) => {
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        if (key === 'k' && !isBlocked()) use(event, openCapture);
        if (key === 'z' && !isTyping(event.target) && undoLatest()) event.preventDefault();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target) || isBlocked()) return;

      const page = Date.now() - lastG.current < 1500 ? PAGES.find((item) => item.key === key) : undefined;
      lastG.current = 0;
      if (page) use(event, () => navigate(page.path));
      else if (key === 'g') use(event, () => (lastG.current = Date.now()));
      else if (key === 'n') use(event, openCapture);
      else if (key === '?') use(event, () => setUi({ helpOpen: true }));
    };
    // Before the page's own shortcuts, so "G then P" does not also promote something.
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [navigate]);
}

/** Without this, a file dropped on a page that takes none would replace the whole app. */
function useNoStrayDrops(): void {
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, []);
}

export function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  useGlobalKeys();
  useNoStrayDrops();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);

  return (
    <div className="circuits flex min-h-dvh flex-col">
      <a href="#main" className="btn sr-only z-50 focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
        Skip to content
      </a>
      <TopBar />
      <SyncBanner />
      <main id="main" className="flex-1">
        {children}
      </main>
      <Footer />
      <TabBar />
      <CaptureOverlay />
      <PromoteDialog />
      <SnoozeDialog />
      <HelpDialog />
    </div>
  );
}
