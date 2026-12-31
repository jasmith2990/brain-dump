import { daysUntil, toDay } from '../../shared/dates.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const thisYear = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const otherYear = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const clockSeconds = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

export function formatDate(date: Date, now = new Date()): string {
  return (date.getFullYear() === now.getFullYear() ? thisYear : otherYear).format(date);
}

/** "just now", "12 min", "3 h", "2 days", then a date. */
export function formatAge(iso: string, now: number): string {
  const age = now - Date.parse(iso);
  if (age < MINUTE) return 'just now';
  if (age < HOUR) return `${Math.floor(age / MINUTE)} min`;
  if (age < DAY) return `${Math.floor(age / HOUR)} h`;
  const days = Math.floor(age / DAY);
  if (days < 31) return days === 1 ? '1 day' : `${days} days`;
  return formatDate(new Date(iso), new Date(now));
}

/** Time alone for today, date and time otherwise. */
export function formatStamp(iso: string, seconds = false): string {
  const date = new Date(iso);
  const now = new Date();
  const time = (seconds ? clockSeconds : clock).format(date);
  return date.toDateString() === now.toDateString() ? time : `${formatDate(date, now)}, ${time}`;
}

/** When a snoozed thought comes back. Time alone for today. */
export function formatWake(iso: string, now: number): string {
  const date = new Date(iso);
  const days = daysUntil(toDay(date), new Date(now));
  return days === 0 ? clock.format(date) : days < 7 ? weekday.format(date) : formatDate(date, new Date(now));
}

export type DueTone = 'late' | 'soon' | 'normal';

export function formatDue(day: string, now: number): { text: string; tone: DueTone } {
  const days = daysUntil(day, new Date(now));
  if (days < -1) return { text: `${-days} days late`, tone: 'late' };
  if (days === -1) return { text: '1 day late', tone: 'late' };
  if (days === 0) return { text: 'Due today', tone: 'soon' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'soon' };
  if (days < 7) return { text: `Due in ${days} days`, tone: 'normal' };
  return { text: `Due ${formatDate(new Date(`${day}T12:00:00`), new Date(now))}`, tone: 'normal' };
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
