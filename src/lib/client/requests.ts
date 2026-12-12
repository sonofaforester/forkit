import type { Command, CommandResult } from '$lib/domain/commands';
import type { WorkspaceView } from '$lib/domain/model';

export class RequestFailure extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new RequestFailure(response.status, result?.message ?? 'Fork It could not complete that request.');
  return result as T;
}

export function loadView(day: string) {
  return api<WorkspaceView>(`/api/workspace?${new URLSearchParams({ day, zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}`);
}

export function sendCommand(command: Command) {
  return api<CommandResult>('/api/workspace', 'POST', command);
}
