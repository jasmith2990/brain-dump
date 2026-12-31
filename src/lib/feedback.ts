import { useApp } from './store.ts';

/**
 * Small mechanical sounds, made on the spot so there are no audio files to load.
 * Everything here stays silent until sound is switched on.
 */
let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): { ctx: AudioContext; hiss: AudioBuffer } | null {
  if (typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  if (!noise) {
    noise = context.createBuffer(1, context.sampleRate / 2, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  return { ctx: context, hiss: noise };
}

function burst(delay: number, length: number, from: number, to: number, volume: number, sharpness = 3): void {
  const engine = audio();
  if (!engine) return;
  const { ctx, hiss } = engine;
  const at = ctx.currentTime + delay;
  const source = ctx.createBufferSource();
  source.buffer = hiss;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = sharpness;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(at, Math.random() * 0.2, length + 0.02);
}

function thump(delay: number, pitch: number, length: number, volume: number): void {
  const engine = audio();
  if (!engine) return;
  const { ctx } = engine;
  const at = ctx.currentTime + delay;
  const tone = ctx.createOscillator();
  tone.frequency.setValueAtTime(pitch, at);
  tone.frequency.exponentialRampToValueAtTime(pitch / 2, at + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  tone.connect(gain).connect(ctx.destination);
  tone.start(at);
  tone.stop(at + length);
}

const SOUNDS = {
  /** A heavy switch closing. */
  dump() {
    burst(0, 0.025, 3200, 1800, 0.35);
    thump(0.004, 150, 0.09, 0.3);
    burst(0.055, 0.02, 2400, 1500, 0.18);
  },
  /** Something shooting down a rail. */
  promote() {
    burst(0, 0.19, 500, 5200, 0.22, 5);
    burst(0.18, 0.03, 2600, 1600, 0.3);
    thump(0.18, 190, 0.07, 0.2);
  },
  tick() {
    burst(0, 0.015, 4200, 3000, 0.16);
  },
  clear() {
    burst(0, 0.05, 1600, 700, 0.14);
  },
};

const BUZZ: Record<keyof typeof SOUNDS, number | number[]> = { dump: 14, promote: [8, 30, 16], tick: 6, clear: 8 };

export function feedback(kind: keyof typeof SOUNDS, force = false): void {
  if (!force && !useApp.getState().data.settings.sound) return;
  try {
    SOUNDS[kind]();
    navigator.vibrate?.(BUZZ[kind]);
  } catch {
    // Sound is decoration. It must never get in the way.
  }
}

const strikes = new Set<() => void>();
/** Lightning from the capture bar into the brain, if the artwork is on screen. */
export const strike = () => strikes.forEach((listener) => listener());
export function onStrike(listener: () => void): () => void {
  strikes.add(listener);
  return () => strikes.delete(listener);
}
