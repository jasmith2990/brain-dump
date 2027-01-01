import { useEffect } from 'react';
import { create } from 'zustand';
import { toast } from './ui.ts';

/**
 * Background music. Off until someone switches it on, and each browser remembers its own
 * choice. The file is only downloaded once it is wanted.
 */
const KEY = 'brain-dump-music';
/** The one-file version has no folder to keep a track in. */
export const HAS_MUSIC = import.meta.env.MODE !== 'single';

interface Saved {
  on: boolean;
  /** 0 to 1 */
  volume: number;
}

function saved(): Saved {
  try {
    const { on, volume } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return { on: on === true, volume: typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : 0.5 };
  } catch {
    return { on: false, volume: 0.5 };
  }
}

export const useMusic = create<Saved>(saved);

function change(next: Partial<Saved>): void {
  useMusic.setState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(useMusic.getState()));
  } catch {
    // Storage is full or blocked. Then the choice lasts until the page closes.
  }
}

let audio: HTMLAudioElement | null = null;
/** The app is open and signed in, so there is a button to stop the music with. */
let allowed = false;
/** What this file last asked the player to do. Anything else came from a headset or the phone. */
let asked: 'play' | 'pause' = 'pause';

function player(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio('./music.mp3');
  audio.loop = true;
  audio.addEventListener('pause', () => {
    if (asked === 'play' && isSilent()) change({ on: false });
  });
  return audio;
}

/** Plays or pauses, whichever fits right now. */
function settle(byHand = false): void {
  const { on, volume } = useMusic.getState();
  if (!on || !allowed || document.hidden) {
    asked = 'pause';
    audio?.pause();
    return;
  }
  const music = player();
  music.volume = volume;
  asked = 'play';
  music.play().catch((error: DOMException) => {
    // Browsers keep a page silent until the first click or key. That one tries again, see useMusicPlayer.
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') return;
    audio = null;
    if (!byHand) return;
    change({ on: false });
    toast('The music could not be loaded. Check your connection and try again.', { tone: 'error' });
  });
}

const isSilent = () => !audio || audio.paused;

export function toggleMusic(): void {
  // Switched on earlier, but the browser has not let it start yet: this click is the permission.
  const waiting = useMusic.getState().on && isSilent();
  if (!waiting) change({ on: !useMusic.getState().on });
  settle(true);
}

export function setMusicVolume(volume: number): void {
  change({ volume });
  if (audio) audio.volume = volume;
}

/** iPhones and iPads leave loudness to their own buttons. */
export const canSetVolume = (): boolean => {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
};

/** Music plays while the component that calls this is on the screen, and the tab is the one in front. */
export function useMusicPlayer(): void {
  useEffect(() => {
    if (!HAS_MUSIC) return;
    allowed = true;
    settle();
    const look = () => settle();
    const first = (event: Event) => {
      // The music button decides for itself.
      if (event.target instanceof Element && event.target.closest('[data-music]')) return;
      if (useMusic.getState().on && isSilent()) settle();
    };
    document.addEventListener('visibilitychange', look);
    document.addEventListener('click', first, true);
    document.addEventListener('keydown', first, true);
    return () => {
      allowed = false;
      settle();
      document.removeEventListener('visibilitychange', look);
      document.removeEventListener('click', first, true);
      document.removeEventListener('keydown', first, true);
    };
  }, []);
}
