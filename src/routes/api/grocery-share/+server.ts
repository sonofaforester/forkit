import { transaction } from '$lib/server/database';
import { accessToken, tokenHash } from '$lib/server/sharing';
import { findWorkspace } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestEvent, RequestHandler } from './$types';

const workspaceId = z.uuid();

async function manageShare({ locals, request, url }: RequestEvent, method: 'GET' | 'POST' | 'DELETE') {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to manage your grocery link.');
  const parsed = workspaceId.safeParse(url.searchParams.get('workspace'));
  if (!parsed.success) error(400, 'Choose a kitchen before sharing its groceries.');
  if (method !== 'GET' && request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');

  return json(await transaction(async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, parsed.data);
    const kitchenMember = [workspace.id, user.id];
    if (method === 'GET') {
      const result = await db.query('select 1 from fork_it.grocery_shares where workspace_id=$1 and user_id=$2', kitchenMember);
      return { enabled: !!result.rowCount };
    }
    if (method === 'DELETE') {
      await db.query('delete from fork_it.grocery_shares where workspace_id=$1 and user_id=$2', kitchenMember);
      return { enabled: false };
    }
    const token = accessToken();
    await db.query(`insert into fork_it.grocery_shares(workspace_id,user_id,token_hash) values($1,$2,$3)
      on conflict (workspace_id,user_id) do update set token_hash=excluded.token_hash`, [...kitchenMember, await tokenHash(token)]);
    return { enabled: true, url: `${url.origin}/grocery-share/${token}` };
  }));
}

export const GET: RequestHandler = (event) => manageShare(event, 'GET');
export const POST: RequestHandler = (event) => manageShare(event, 'POST');
export const DELETE: RequestHandler = (event) => manageShare(event, 'DELETE');
