import { transaction } from '$lib/server/database';
import { accessToken, tokenHash } from '$lib/server/sharing';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('invite'), workspace: z.uuid() }),
  z.object({ action: z.literal('accept'), token: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ action: z.literal('revoke-invites'), workspace: z.uuid() }),
  z.object({ action: z.literal('remove-member'), workspace: z.uuid(), member: z.uuid() }),
  z.object({ action: z.literal('rename'), workspace: z.uuid(), name: z.string().trim().min(1).max(100) })
]);

export const POST: RequestHandler = async ({ locals, platform, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to manage a kitchen.');
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, 'The household request is invalid.');
  const input = parsed.data;
  return json(await transaction(platform, async (db) => {
    if (input.action === 'accept') {
      const hash = await tokenHash(input.token);
      const { rows: [invite] } = await db.query<{ workspace_id: string }>(`update fork_it.workspace_invites set used_at=now()
        where token_hash=$1 and used_at is null and revoked_at is null and expires_at>now() returning workspace_id`, [hash]);
      if (!invite) error(404, 'This invitation has expired, was already used, or was revoked.');
      const label = user.email?.split('@')[0]?.slice(0, 80) ?? 'Household member';
      await db.query(`insert into fork_it.workspace_members(workspace_id,user_id,role,label) values($1,$2,'member',$3) on conflict do nothing`, [invite.workspace_id, user.id, label]);
      return { workspace: invite.workspace_id };
    }

    const { rows: [owned] } = await db.query('select id from fork_it.workspaces where id=$1 and owner_id=$2 for update', [input.workspace, user.id]);
    if (!owned) error(403, 'Only the kitchen owner can change household access.');
    if (input.action === 'invite') {
      const token = accessToken();
      await db.query('insert into fork_it.workspace_invites(workspace_id,token_hash,created_by) values($1,$2,$3)', [input.workspace, await tokenHash(token), user.id]);
      return { url: `${url.origin}/?join=${token}` };
    }
    if (input.action === 'remove-member') {
      await db.query(`delete from fork_it.workspace_members where workspace_id=$1 and user_id=$2 and role='member'`, [input.workspace, input.member]);
    } else if (input.action === 'revoke-invites') {
      await db.query(`update fork_it.workspace_invites set revoked_at=now() where workspace_id=$1 and used_at is null and revoked_at is null`, [input.workspace]);
    } else {
      await db.query('update fork_it.workspaces set name=$2 where id=$1', [input.workspace, input.name]);
    }
    return { updated: true };
  }));
};
