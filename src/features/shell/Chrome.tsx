import { ChevronDown, Lock, Moon, Music, Plus, Settings, Sun, Users, Volume2, VolumeX } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { PERSONAL, TAGLINE } from '../../../shared/constants.ts';
import { Emblem } from '../../components/Brand.tsx';
import { Menu, MenuItem, Tip } from '../../components/Menu.tsx';
import { changeSettings } from '../../lib/actions.ts';
import { feedback } from '../../lib/feedback.ts';
import { HAS_MUSIC, toggleMusic, useMusic, useMusicPlayer } from '../../lib/music.ts';
import { switchSpace, useApp, useSettings, useSpace } from '../../lib/store.ts';
import { openCapture } from '../capture/CaptureBar.tsx';
import { isActive, PAGES, useCounts } from './nav.ts';
import { SaveStatus, useSaveText } from './SaveStatus.tsx';

/** Says whose notes these are, and switches between them. Only there once a shared space exists. */
function SpaceMenu() {
  const spaces = useApp((state) => state.spaces);
  const space = useSpace();
  const Icon = space ? Users : Lock;
  return (
    <Menu
      align="start"
      label="Whose notes"
      trigger={
        <button
          type="button"
          className={`cut ml-2 flex h-9 min-w-0 items-center gap-2 border px-2.5 font-cond text-[1.0625rem] font-semibold pointer-coarse:h-11 ${space ? 'border-volt-deep text-volt' : 'border-line-strong'}`}
          style={{ '--cut': '7px' }}
          aria-label={`Open space: ${space?.name ?? 'Personal'}. Switch`}
        >
          <Icon size={17} className="shrink-0" aria-hidden />
          <span className="truncate">{space?.name ?? 'Personal'}</span>
          <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden />
        </button>
      }
    >
      <MenuItem active={!space} onSelect={() => void switchSpace(PERSONAL)}>
        <Lock aria-hidden /> Personal
        <span className="ml-auto pl-5 text-[0.9375rem] font-normal text-muted">Only you</span>
      </MenuItem>
      {spaces.map((item) => (
        <MenuItem key={item.id} active={item.id === space?.id} onSelect={() => void switchSpace(item.id)}>
          <Users aria-hidden /> <span className="min-w-0 truncate">{item.name}</span>
          <span className="ml-auto pl-5 text-[0.9375rem] font-normal text-muted">Shared</span>
        </MenuItem>
      ))}
    </Menu>
  );
}

function MusicButton() {
  const on = useMusic((state) => state.on);
  useMusicPlayer();
  if (!HAS_MUSIC) return null;
  return (
    <Tip label={on ? 'Turn music off' : 'Turn music on'} side="bottom">
      <button type="button" data-music className={`icon-btn ${on ? 'text-volt!' : ''}`} aria-label="Music" aria-pressed={on} onClick={toggleMusic}>
        <span className="relative">
          <Music size={20} aria-hidden />
          {!on && <span className="absolute top-1/2 -left-0.5 h-0.5 w-6 -rotate-45 bg-current" aria-hidden />}
        </span>
      </button>
    </Tip>
  );
}

export function TopBar() {
  const hasSpaces = useApp((state) => state.spaces.length > 0);
  const [location] = useLocation();
  const counts = useCounts();
  const { theme, sound } = useSettings();

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-3 sm:px-5">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Brain Dump, home">
          <Emblem size={40} />
          <span className={`font-stencil text-xl tracking-wide max-sm:text-lg ${hasSpaces ? 'max-lg:hidden' : ''}`}>Brain Dump</span>
        </Link>
        {hasSpaces && <SpaceMenu />}
        <nav aria-label="Main" className={`${hasSpaces ? 'ml-2' : 'ml-5'} flex h-full max-md:hidden`}>
          {PAGES.map(({ path, label }) => {
            const active = isActive(path, location);
            return (
              <Link
                key={path}
                href={path}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center gap-2 px-3.5 font-cond text-lg font-semibold ${active ? 'text-ink' : 'text-muted hover:text-ink'}`}
              >
                {label}
                {(counts[path] ?? 0) > 0 && (
                  <span className={`tabular-nums ${path === '/review' ? 'text-high' : active ? 'text-volt' : ''}`}>{counts[path]}</span>
                )}
                {active && <span className="absolute inset-x-2 bottom-0 h-0.75 bg-volt shadow-[0_0_12px_var(--volt)]" />}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <SaveStatus />
          <MusicButton />
          <Tip label={sound ? 'Turn sounds off' : 'Turn sounds on'} side="bottom">
            <button
              type="button"
              className="icon-btn max-sm:hidden"
              aria-label="Sounds"
              aria-pressed={sound}
              onClick={() => {
                if (!sound) feedback('dump', true);
                void changeSettings({ sound: !sound });
              }}
            >
              {sound ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </button>
          </Tip>
          <Tip label={theme === 'dark' ? 'Light theme' : 'Dark theme'} side="bottom">
            <button
              type="button"
              // A phone needs the room to say whose notes are open. The theme is in Settings too.
              className={`icon-btn ${hasSpaces ? 'max-sm:hidden' : ''}`}
              aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
              onClick={() => void changeSettings({ theme: theme === 'dark' ? 'light' : 'dark' })}
            >
              {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
            </button>
          </Tip>
          <Tip label="Settings" side="bottom">
            <Link href="/settings" className="icon-btn" aria-label="Settings" aria-current={location === '/settings' ? 'page' : undefined}>
              <Settings size={20} />
            </Link>
          </Tip>
          {location !== '/' && (
            <Tip label="Dump a thought" keys="N" side="bottom">
              <button type="button" className="btn btn-main ml-2 font-stencil! font-normal! max-md:hidden" onClick={openCapture}>
                <Plus size={18} strokeWidth={3} aria-hidden /> Dump
              </button>
            </Tip>
          )}
        </div>
      </div>
    </header>
  );
}

/** Phone navigation, with capture in the middle where a thumb reaches it. */
export function TabBar() {
  const [location] = useLocation();
  const counts = useCounts();
  const [home, inbox, review, projects] = PAGES;

  const tab = ({ path, label, icon: Icon }: (typeof PAGES)[number]) => {
    const active = isActive(path, location);
    return (
      <Link
        key={path}
        href={path}
        aria-current={active ? 'page' : undefined}
        className={`relative grid flex-1 justify-items-center gap-0.5 pt-2 pb-1.5 font-cond text-[0.875rem] font-semibold ${active ? 'text-volt' : 'text-muted'}`}
      >
        <span className="relative">
          <Icon size={23} aria-hidden />
          {(counts[path] ?? 0) > 0 && (
            <span className={`absolute -top-1.5 left-full -ml-1 text-[0.8125rem] leading-4 tabular-nums ${path === '/review' ? 'text-high' : 'text-ink'}`}>
              {counts[path]}
            </span>
          )}
        </span>
        {label}
      </Link>
    );
  };

  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line-strong bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
      {tab(home)}
      {tab(inbox)}
      <div className="grid w-20 place-items-center">
        <button
          type="button"
          aria-label="Dump a thought"
          className="cut -mt-6 grid size-15 place-items-center bg-[var(--action)] text-[var(--on-action)] shadow-[0_0_24px_-4px_var(--volt)]"
          style={{ '--cut': '16px' }}
          onClick={openCapture}
        >
          <Plus size={32} strokeWidth={2.6} />
        </button>
      </div>
      {tab(review)}
      {tab(projects)}
    </nav>
  );
}

export function Footer() {
  const { text, tone } = useSaveText();
  return (
    <footer className="mt-16 border-t border-line pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-3 px-3 py-5 text-[0.9375rem] sm:px-5">
        <p className="flex items-center gap-3">
          <Emblem size={34} />
          <span className="font-cond font-medium text-muted">{TAGLINE}</span>
        </p>
        <p className="flex min-w-0 flex-wrap gap-x-3 text-muted md:ml-auto">
          <span className={`tabular-nums ${tone}`}>{text}</span>
        </p>
      </div>
    </footer>
  );
}
