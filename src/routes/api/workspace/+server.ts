import { commandSchema } from '$lib/domain/commands';
import { applyCommand } from '$lib/server/changes';
import { transaction } from '$lib/server/database';
import { findWorkspace, loadWorkspace } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to load your workspace.');
  const day = z.iso.date().safeParse(url.searchParams.get('day'));
  const chosen = z.uuid().safeParse(url.searchParams.get('workspace'));
  return json(await transaction(platform, async (db) => {
    const workspace = await findWorkspace(db, user.id, url.searchParams.get('zone') ?? undefined, chosen.success ? chosen.data : undefined);
    return loadWorkspace(db, workspace, user.id, day.success ? day.data : undefined);
  }));
};

export const POST: RequestHandler = async ({ locals, platform, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to sync changes.');
  const raw = await request.text();
  if (raw.length > 1_000_000) error(413, 'This edit is too large.');
  const input = commandSchema.safeParse(parseJson(raw));
  if (!input.success) error(400, 'Some fields are missing or invalid.');
  const result = await transaction(platform, async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, input.data.workspaceId);
    return applyCommand(db, workspace.id, user.id, input.data);
  });
  return json(result);
};

function parseJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return null; }
}
