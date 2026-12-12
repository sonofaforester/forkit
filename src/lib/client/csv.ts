import { downloadFile } from './download.ts';

export function csvLine(cells: string[]): string {
  return cells.map((value) => {
    const safe = /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(',');
}

export function downloadCsv(filename: string, content: string) {
  downloadFile(filename, new Blob([content], { type: 'text/csv;charset=utf-8' }));
}
