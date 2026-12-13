export function localDay(date = new Date(), timeZone?: string): string {
  const fields = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => fields.find((field) => field.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(day: string, offset: number): string {
  const value = new Date(`${day}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

function isCalendarDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith('0000-') && Number.isFinite(Date.parse(day));
}

const dayMilliseconds = 86_400_000;

export function dateRangeLength(start: string, end: string): number | null {
  if (!isCalendarDay(start) || !isCalendarDay(end) || end < start) return null;
  return (Date.parse(end) - Date.parse(start)) / dayMilliseconds + 1;
}

export function matchingDateRange(sourceStart: string, sourceEnd: string, targetStart: string) {
  const length = dateRangeLength(sourceStart, sourceEnd);
  if (length === null || !isCalendarDay(targetStart)) return null;
  const destinationEnd = new Date(Date.parse(targetStart) + (length - 1) * dayMilliseconds);
  if (!Number.isFinite(destinationEnd.getTime()) || destinationEnd.getUTCFullYear() > 9999) return null;
  const targetEnd = destinationEnd.toISOString().slice(0, 10);
  return { targetEnd, overlaps: sourceStart <= targetEnd && targetStart <= sourceEnd };
}

export function addMonths(day: string, offset: number): string {
  const value = new Date(`${day}T00:00:00.000Z`);
  const originalDay = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + offset + 1, 0);
  value.setUTCDate(Math.min(originalDay, value.getUTCDate()));
  return value.toISOString().slice(0, 10);
}

export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const defaultWeekStartsOn = 1;

export function weekOffset(day: string, firstWeekday = defaultWeekStartsOn): number {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return (weekday - firstWeekday + 7) % weekdays.length;
}

export function weekStart(day: string, firstWeekday = defaultWeekStartsOn): string {
  return addDays(day, -weekOffset(day, firstWeekday));
}

export function displayDay(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
}
