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
