import { addDays } from './dates.ts';

type CalendarEntry = { id: string; day: string; slot: string; title: string };

function escapeText(value: string) {
  return value.replaceAll('\\', '\\\\').replace(/\r?\n|\r/g, '\\n').replace(/[,;]/g, '\\$&');
}

function fold(line: string) {
  const encode = new TextEncoder();
  let column = 0;
  let result = '';
  for (const character of line) {
    const length = encode.encode(character).length;
    if (column + length > 75) { result += '\r\n '; column = 1; }
    result += character;
    column += length;
  }
  return result;
}

export function calendarFeed(entries: CalendarEntry[], now: Date): string {
  const date = (day: string) => day.replaceAll('-', '');
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fork It//Meal Planner//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Fork It meal plan'];
  for (const entry of entries) {
    lines.push('BEGIN:VEVENT', `UID:${entry.id}@fork-it`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${date(entry.day)}`,
      `DTEND;VALUE=DATE:${date(addDays(entry.day, 1))}`, `SUMMARY:${escapeText(`${entry.slot}: ${entry.title}`)}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
