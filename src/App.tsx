import { Tooltip } from 'radix-ui';
import { lazy, Suspense, useEffect } from 'react';
import { Link, Route, Router, Switch } from 'wouter';
import { Loading } from './components/Brand.tsx';
import { ConfirmHost } from './components/Overlay.tsx';
import { Toasts } from './components/Toasts.tsx';
import { HomePage } from './features/home/HomePage.tsx';
import { CrashGuard, NewPasswordScreen, OfflineScreen, SignInScreen } from './features/shell/Screens.tsx';
import { Shell } from './features/shell/Shell.tsx';
import { useHashPath, useHashSearch } from './lib/route.ts';
import { useApp } from './lib/store.ts';

const pages = {
  inbox: () => import('./features/inbox/InboxPage.tsx'),
  review: () => import('./features/review/ReviewPage.tsx'),
  projects: () => import('./features/projects/ProjectsPage.tsx'),
  project: () => import('./features/projects/ProjectPage.tsx'),
  settings: () => import('./features/settings/SettingsPage.tsx'),
  markdown: () => import('./components/Markdown.tsx'),
};
const InboxPage = lazy(pages.inbox);
const ReviewPage = lazy(pages.review);
const ProjectsPage = lazy(pages.projects);
const ProjectPage = lazy(pages.project);
const SettingsPage = lazy(pages.settings);

/** Fetches every page soon after the start, so all of them still open if the connection drops later. */
function useAllPages(): void {
  const isReady = useApp((state) => state.screen === 'ready');
  useEffect(() => {
    if (!isReady) return;
    const timer = setTimeout(() => {
      for (const load of Object.values(pages)) load().catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
  }, [isReady]);
}

function useTheme(): void {
  const theme = useApp((state) => (state.screen === 'ready' ? state.data.settings.theme : null));
  useEffect(() => {
    if (!theme) return; // Until then index.html decides.
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#121820' : '#f2f6f4');
  }, [theme]);
}

function Pages() {
  return (
    <Suspense fallback={null}>
      <Switch>
        <Route path="/" component={HomePage} />
        <Route path="/inbox" component={InboxPage} />
        <Route path="/review" component={ReviewPage} />
        <Route path="/projects" component={ProjectsPage} />
        <Route path="/projects/:id">{({ id }) => <ProjectPage key={id} id={id} />}</Route>
        <Route path="/settings" component={SettingsPage} />
        <Route>
          <div className="px-5 py-20 text-center">
            <h1 className="font-stencil text-2xl">Nothing here</h1>
            <Link href="/" className="btn mt-5">
              Back home
            </Link>
          </div>
        </Route>
      </Switch>
    </Suspense>
  );
}

function Screen() {
  const screen = useApp((state) => state.screen);
  const space = useApp((state) => state.space);
  const switching = useApp((state) => state.switching);
  switch (screen) {
    case 'loading':
      return <Loading />;
    case 'signin':
      return <SignInScreen />;
    case 'newpassword':
      return <NewPasswordScreen />;
    case 'offline':
      return <OfflineScreen />;
    case 'ready':
      return (
        <Shell>
          {/* A new space is a fresh start: nothing on a page may carry over. */}
          {!switching && <Pages key={space} />}
        </Shell>
      );
  }
}

export function App() {
  useTheme();
  useAllPages();
  return (
    <CrashGuard>
      <Router hook={useHashPath} searchHook={useHashSearch}>
        <Tooltip.Provider delayDuration={400}>
          <Screen />
          <ConfirmHost />
          <Toasts />
        </Tooltip.Provider>
      </Router>
    </CrashGuard>
  );
}
