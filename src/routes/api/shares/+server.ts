import { slots, type RecipeContent } from '$lib/domain/model';
import type { SharedContent, SharedMenuEntry } from '$lib/domain/shared-content';
import { transaction, type Connection } from '$lib/server/database';
import { accessToken, tokenHash } from '$lib/server/sharing';
import { findWorkspace, groceryList } from '$lib/server/workspace';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
const inputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), workspace: z.uuid(), kind: z.enum(['recipe','menu']), id: z.uuid() }),
  z.object({ action: z.literal('revoke'), workspace: z.uuid(), kind: z.enum(['recipe','menu']), id: z.uuid() }),
  z.object({ action: z.literal('save-menu'), workspace: z.uuid(), token: tokenSchema })
]);

function shareableRecipe(content: RecipeContent): RecipeContent {
  return content.imageUrl.startsWith('/api/recipe-photo?') ? { ...content, imageUrl: '' } : content;
}

async function lookup(db: Connection, hash: string): Promise<SharedContent> {
  const { rows: [shared] } = await db.query<SharedContent>(`select kind,title,content,coalesce(menu_day_count,7) as days
    from fork_it.content_shares where token_hash=$1 and expires_at>now()`, [hash]);
  if (!shared) error(404, 'This share link expired or was revoked.');
  return shared.kind === 'menu' ? shared : { kind: shared.kind, title: shared.title, content: shared.content };
}

export const GET: RequestHandler = async ({ locals, url }) => {
  if (!await locals.getVerifiedUser()) error(401, 'Sign in to review a shared recipe or menu.');
  const token = tokenSchema.safeParse(url.searchParams.get('token'));
  if (!token.success) error(404, 'This share link is not valid.');
  const hash = await tokenHash(token.data);
  return json(await transaction((db) => lookup(db, hash)));
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const user = await locals.getVerifiedUser();
  if (!user) error(401, 'Sign in to share a recipe or menu.');
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, 'The share request is invalid.');
  const input = parsed.data;
  return json(await transaction(async (db) => {
    const workspace = await findWorkspace(db, user.id, undefined, input.workspace);
    if (input.action === 'save-menu') {
      const hash = await tokenHash(input.token);
      const shared = await lookup(db, hash);
      if (shared.kind !== 'menu') error(400, 'This link contains a recipe, not a menu.');
      await groceryList(db, workspace.id, true);
      const menuId = crypto.randomUUID();
      const inserted = await db.query(`insert into fork_it.menus(workspace_id,id,name,source_share_hash,day_count) values($1,$2,$3,$4,$5)
        on conflict (workspace_id,source_share_hash) do nothing`, [workspace.id, menuId, shared.title, hash, shared.days ?? 7]);
      if (!inserted.rowCount) return { saved: true };
      const recipes = new Map<string, { id: string; revision: string; content: RecipeContent }>();
      for (const entry of shared.content) if (entry.revision_id && entry.recipe && !recipes.has(entry.revision_id)) {
        recipes.set(entry.revision_id, { id: crypto.randomUUID(), revision: crypto.randomUUID(), content: entry.recipe });
      }
      const copies = JSON.stringify([...recipes.values()]);
      await db.query(`insert into fork_it.recipes(workspace_id,id,current_revision_id,created_by)
        select $1,id,revision,$3 from jsonb_to_recordset($2::jsonb) as x(id uuid, revision uuid, content jsonb)`, [workspace.id, copies, user.id]);
      await db.query(`insert into fork_it.recipe_revisions(workspace_id,recipe_id,id,content)
        select $1,id,revision,content from jsonb_to_recordset($2::jsonb) as x(id uuid, revision uuid, content jsonb)`, [workspace.id, copies]);
      const entries = shared.content.map((entry) => {
        const copy = entry.revision_id ? recipes.get(entry.revision_id) : undefined;
        return { day_offset: entry.day_offset, slot: entry.slot, kind: entry.kind, title: entry.title, servings: entry.servings,
          ingredient: entry.ingredient, recipe_id: copy?.id, revision_id: copy?.revision };
      });
      const customSlots = [...new Set(entries.map((entry) => entry.slot))].filter((slot) => !slots.some((standard) => standard === slot));
      await db.query('insert into fork_it.custom_meal_slots(workspace_id,name) select $1, unnest($2::text[]) on conflict do nothing', [workspace.id, customSlots]);
      await db.query(`insert into fork_it.menu_entries(workspace_id,menu_id,day_offset,slot,kind,title,recipe_id,revision_id,servings,ingredient)
        select $1,$2,day_offset,slot,kind,title,recipe_id,revision_id,servings,ingredient
        from rows from (jsonb_to_recordset($3::jsonb) as (day_offset int,slot text,kind text,title text,recipe_id uuid,revision_id uuid,servings jsonb,ingredient jsonb))
        with ordinality order by ordinality`, [workspace.id, menuId, JSON.stringify(entries)]);
      await db.query('update fork_it.grocery_lists set revision=revision+1 where workspace_id=$1', [workspace.id]);
      return { saved: true };
    }
    if (input.action === 'revoke') {
      await db.query('delete from fork_it.content_shares where workspace_id=$1 and creator_id=$2 and kind=$3 and item_id=$4', [workspace.id, user.id, input.kind, input.id]);
      return { revoked: true };
    }
    await groceryList(db, workspace.id, true);
    let shared: SharedContent;
    if (input.kind === 'recipe') {
      const { rows: [recipe] } = await db.query<{ title: string; content: RecipeContent }>(`select v.content->>'title' as title,v.content from fork_it.recipes r
        join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(r.workspace_id,r.id,r.current_revision_id)
        where r.workspace_id=$1 and r.id=$2 and r.archived_at is null and r.private_to is null`, [workspace.id, input.id]);
      if (!recipe) error(404, 'This recipe is unavailable.');
      shared = { kind: 'recipe', title: recipe.title, content: shareableRecipe(recipe.content) };
    } else {
      const { rows: [menu] } = await db.query<{ name: string; days: number }>(
        'select name,day_count as days from fork_it.menus where workspace_id=$1 and id=$2', [workspace.id, input.id]);
      if (!menu) error(404, 'This menu is unavailable.');
      const { rows: entries } = await db.query<SharedMenuEntry>(`select m.day_offset,m.slot,m.kind,m.title,m.servings,m.ingredient,m.revision_id,v.content as recipe
        from fork_it.menu_entries m left join fork_it.recipe_revisions v on (v.workspace_id,v.recipe_id,v.id)=(m.workspace_id,m.recipe_id,m.revision_id)
        where m.workspace_id=$1 and m.menu_id=$2 order by m.day_offset,m.display_order limit 101`, [workspace.id, input.id]);
      if (!entries.length || entries.length > 100) error(400, 'Share a menu with 1 to 100 entries.');
      shared = { kind: 'menu', title: menu.name, days: menu.days, content: entries.map((entry) => ({ ...entry, recipe: entry.recipe ? shareableRecipe(entry.recipe) : null })) };
    }
    const token = accessToken();
    await db.query(`insert into fork_it.content_shares(workspace_id,creator_id,kind,item_id,token_hash,title,content,menu_day_count)
      values($1,$2,$3,$4,$5,$6,$7::jsonb,$8) on conflict (workspace_id,creator_id,kind,item_id) do update
      set token_hash=excluded.token_hash,title=excluded.title,content=excluded.content,menu_day_count=excluded.menu_day_count,expires_at=now()+interval '30 days'`,
      [workspace.id, user.id, shared.kind, input.id, await tokenHash(token), shared.title, JSON.stringify(shared.content), shared.kind === 'menu' ? shared.days : null]);
    return { url: `${url.origin}/?share=${token}` };
  }));
};
