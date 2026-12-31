/** Local calendar day as YYYY-MM-DD. */
export function toDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime()) && toDay(date) === value;
}

/** Whole days from today to `day`. Negative means overdue. */
export function daysUntil(day: string, today: Date): number {
  const target = new Date(`${day}T12:00:00`);
  const noon = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  return Math.round((target.getTime() - noon.getTime()) / 86_400_000);
}
