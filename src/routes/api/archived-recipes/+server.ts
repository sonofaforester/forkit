import type { ArchivedRecipe, ArchivedRecipePage } from '$lib/domain/model';
import { transaction } from '$lib/server/database';
import { findWorkspace } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const pageSize = 24;
const parameters = z.object({ workspace: z.uuid(), before: z.iso.datetime().optional(), beforeId: z.uuid().optional() })
  .refine(({ before, beforeId }) => !!before === !!beforeId);

export const GET: RequestHandler = async ({ locals, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to see archived recipes.');
  const input = parameters.safeParse(Object.fromEntries(url.searchParams));
  if (!input.success) error(400, 'Choose a kitchen and a valid archive page.');
  const { workspace, before, beforeId } = input.data;
  return json(await transaction<ArchivedRecipePage>(async (db) => {
    const kitchen = await findWorkspace(db, user.id, undefined, workspace);
    const { rows } = await db.query<ArchivedRecipe>(`select r.id,r.current_revision_id as "revisionId", v.content->>'title' as title,
      to_char(r.archived_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "archivedAt"
      from fork_it.recipes r join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(r.workspace_id,r.id,r.current_revision_id)
      where r.workspace_id=$1 and r.archived_at is not null and (r.private_to is null or r.private_to=$2)
      and ($3::timestamptz is null or (r.archived_at,r.id)<($3::timestamptz,$4::uuid))
      order by r.archived_at desc,r.id desc limit $5`, [kitchen.id, user.id, before ?? null, beforeId ?? null, pageSize + 1]);
    const recipes = rows.slice(0, pageSize);
    const last = recipes[recipes.length - 1];
    return { recipes, next: rows.length > pageSize ? { id: last.id, archivedAt: last.archivedAt } : null };
  }));
};
