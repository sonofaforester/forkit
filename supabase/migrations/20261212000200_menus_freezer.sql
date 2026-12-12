alter table fork_it.plan_entries add column completed boolean not null default false;
alter table fork_it.plan_entries drop constraint plan_entries_kind_check;
alter table fork_it.plan_entries add constraint plan_entries_kind_check check (kind in ('recipe', 'ingredient', 'note', 'leftover', 'frozen'));
alter table fork_it.plan_entries drop constraint plan_entries_check;
alter table fork_it.plan_entries add constraint plan_entries_content_check check (
  (kind in ('recipe', 'frozen') and recipe_id is not null and revision_id is not null and ingredient is null)
  or (kind = 'leftover' and recipe_id is not null and revision_id is not null and ingredient is null and servings is null)
  or (kind = 'ingredient' and recipe_id is null and revision_id is null and ingredient is not null and servings is null)
  or (kind = 'note' and recipe_id is null and revision_id is null and ingredient is null and servings is null)
);

create table fork_it.menus (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  id uuid not null,
  name text not null,
  primary key (workspace_id, id)
);

create table fork_it.menu_entries (
  workspace_id uuid not null,
  menu_id uuid not null,
  id uuid not null default gen_random_uuid(),
  day_offset integer not null check (day_offset between 0 and 6),
  slot text not null,
  kind text not null check (kind in ('recipe', 'ingredient', 'note', 'leftover')),
  title text not null,
  recipe_id uuid,
  revision_id uuid,
  servings jsonb,
  ingredient jsonb,
  primary key (workspace_id, menu_id, id),
  foreign key (workspace_id, menu_id) references fork_it.menus(workspace_id, id) on delete cascade,
  foreign key (workspace_id, recipe_id, revision_id) references fork_it.recipe_revisions(workspace_id, recipe_id, id)
);

create table fork_it.freezer_batches (
  workspace_id uuid not null,
  id uuid not null,
  recipe_id uuid not null,
  revision_id uuid not null,
  frozen_day date not null,
  portions integer not null check (portions > 0 and portions <= 10_000),
  primary key (workspace_id, id),
  foreign key (workspace_id, recipe_id, revision_id) references fork_it.recipe_revisions(workspace_id, recipe_id, id)
);

create table fork_it.freezer_reservations (
  workspace_id uuid not null,
  batch_id uuid not null,
  entry_id uuid not null,
  thaw_note_id uuid not null,
  portions integer not null check (portions > 0 and portions <= 10_000),
  primary key (workspace_id, entry_id),
  unique (workspace_id, thaw_note_id),
  foreign key (workspace_id, batch_id) references fork_it.freezer_batches(workspace_id, id),
  foreign key (workspace_id, entry_id) references fork_it.plan_entries(workspace_id, id) on delete cascade,
  foreign key (workspace_id, thaw_note_id) references fork_it.plan_entries(workspace_id, id)
);
