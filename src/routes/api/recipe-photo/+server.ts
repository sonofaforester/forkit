import { transaction } from '$lib/server/database';
import { findWorkspace, groceryList } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';

export const POST: RequestHandler = async ({ locals, platform, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to upload a recipe photo.');
  const id = z.uuid().safeParse(url.searchParams.get('workspace'));
  if (!id.success) error(400, 'Choose a kitchen.');
  if (request.headers.get('content-type') !== 'image/jpeg' || Number(request.headers.get('content-length')) > 262144) error(413, 'Choose a smaller JPEG image.');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length < 4 || bytes.length > 262144 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) error(400, 'The uploaded photo is not a valid-sized JPEG.');
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const photo = await transaction(platform, async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, id.data);
    await groceryList(db, workspace.id, true);
    const { rows: [existing] } = await db.query<{ id: string }>('select id from fork_it.recipe_photos where workspace_id=$1 and user_id=$2 and digest=$3', [workspace.id, user.id, digest]);
    if (existing) return existing.id;
    const { rows: [cap] } = await db.query<{ used: number }>('select count(*)::int as used from fork_it.recipe_photos where workspace_id=$1', [workspace.id]);
    if (cap.used >= 150) error(409, 'This kitchen reached its free photo storage limit. Use an image URL for additional photos.');
    const { rows: [created] } = await db.query<{ id: string }>('insert into fork_it.recipe_photos(workspace_id,user_id,digest,bytes) values($1,$2,$3,$4) returning id', [workspace.id, user.id, digest, Buffer.from(bytes)]);
    return created.id;
  });
  return json({ url: `/api/recipe-photo?${new URLSearchParams({ workspace: id.data, id: photo })}` });
};

export const GET: RequestHandler = async ({ locals, platform, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(404, 'Photo unavailable.');
  const ids = z.object({ workspace: z.uuid(), id: z.uuid() }).safeParse(Object.fromEntries(url.searchParams));
  if (!ids.success) error(404, 'Photo unavailable.');
  const canonical = `/api/recipe-photo?${new URLSearchParams({ workspace: ids.data.workspace, id: ids.data.id })}`;
  const photo = await transaction(platform, async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, ids.data.workspace);
    const { rows: [found] } = await db.query<{ bytes: Buffer }>(`select p.bytes from fork_it.recipe_photos p where p.workspace_id=$1 and p.id=$2
      and (p.user_id=$3 or exists(select 1 from fork_it.recipe_revisions v join fork_it.recipes r on (r.workspace_id,r.id)=(v.workspace_id,v.recipe_id)
        where r.workspace_id=p.workspace_id and (r.private_to is null or r.private_to=$3) and v.content->>'imageUrl'=$4))`, [workspace.id, ids.data.id, user.id, canonical]);
    return found;
  });
  if (!photo) error(404, 'Photo unavailable.');
  return new Response(new Uint8Array(photo.bytes), { headers: { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff' } });
};
