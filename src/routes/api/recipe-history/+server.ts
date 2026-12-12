import { transaction } from '$lib/server/database';
import { findWorkspace } from '$lib/server/workspace';
import type { RecipeVersion, RecipeVersionPreview } from '$lib/domain/recipe-history';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const pageSize = 10;
const parameters = z.object({ workspace: z.uuid(), recipe: z.uuid(), revision: z.uuid().optional(), before: z.uuid().optional() });
const scopedVersions = `from fork_it.recipes r join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id)=(r.workspace_id,r.id)
  where r.workspace_id=$1 and r.id=$2 and r.archived_at is null and (r.private_to is null or r.private_to=$3)`;
const summary = `v.id, v.content->>'title' as title, v.created_at as "createdAt", v.id=r.current_revision_id as "current"`;

export const GET: RequestHandler = async ({ locals, url }) => {
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to see recipe versions.');
  const input = parameters.safeParse(Object.fromEntries(url.searchParams));
  if (!input.success || (input.data.revision && input.data.before)) error(400, 'Choose a recipe or version.');
  const { workspace, recipe, revision, before } = input.data;
  return json(await transaction(async (db) => {
    const kitchen = await findWorkspace(db, user.id, undefined, workspace);
    const scope = [kitchen.id, recipe, user.id];
    if (revision) {
      const { rows: [version] } = await db.query<RecipeVersionPreview>(`select ${summary}, v.content, r.current_revision_id as "currentRevision"
        ${scopedVersions} and v.id=$4`, [...scope, revision]);
      if (!version) error(404, 'That recipe version is unavailable.');
      return version;
    }
    const { rows } = await db.query<RecipeVersion>(`select ${summary} ${scopedVersions}
      and ($4::uuid is null or (v.created_at,v.id) < (select prior.created_at,prior.id from fork_it.recipe_revisions prior
        where (prior.workspace_id,prior.recipe_id,prior.id)=(r.workspace_id,r.id,$4)))
      order by v.created_at desc, v.id desc limit $5`, [...scope, before ?? null, pageSize + 1]);
    if (!rows.length) error(404, 'Recipe versions are unavailable.');
    const versions = rows.slice(0, pageSize);
    return { versions, next: rows.length > pageSize ? versions[pageSize - 1].id : null };
  }));
};
