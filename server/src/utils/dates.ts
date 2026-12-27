import { badRequest } from './errors.ts';
import { dateOnly } from '@pims/shared';

/** Today's date on the office machine's clock, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function mondayOf(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}
export function parseDate(value: unknown): string {
  const result = dateOnly.safeParse(value);
  if (!result.success) throw badRequest('Enter a valid date.');
  return result.data;
}
