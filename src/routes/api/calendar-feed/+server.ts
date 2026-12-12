import { transaction } from '$lib/server/database';
import { accessToken, tokenHash } from '$lib/server/sharing';
import { findWorkspace } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

function workspaceFrom(url: URL) {
  const value = z.uuid().safeParse(url.searchParams.get('workspace'));
  return value.success ? value.data : undefined;
}

export const GET: RequestHandler = async ({ locals, platform, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to manage your calendar feed.');
  const enabled = await transaction(platform, async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, workspaceFrom(url));
    const result = await db.query('select 1 from fork_it.calendar_feeds where workspace_id=$1 and user_id=$2', [workspace.id, user.id]);
    return !!result.rowCount;
  });
  return json({ enabled });
};

export const POST: RequestHandler = async ({ locals, platform, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to share your calendar.');
  const token = accessToken();
  const hash = await tokenHash(token);
  await transaction(platform, async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, workspaceFrom(url));
    await db.query(`insert into fork_it.calendar_feeds(workspace_id,user_id,token_hash) values($1,$2,$3)
      on conflict (workspace_id,user_id) do update set token_hash=excluded.token_hash,created_at=now()`, [workspace.id, user.id, hash]);
  });
  return json({ url: `${url.origin}/calendar/${token}` });
};

export const DELETE: RequestHandler = async ({ locals, platform, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to revoke your calendar feed.');
  await transaction(platform, async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, workspaceFrom(url));
    await db.query('delete from fork_it.calendar_feeds where workspace_id=$1 and user_id=$2', [workspace.id, user.id]);
  });
  return json({ enabled: false });
};
