create schema fork_it;

create table fork_it.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique,
  name text not null default 'My kitchen',
  time_zone text not null default 'UTC',
  created_at timestamptz not null default now()
);

create table fork_it.workspace_members (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('owner', 'member')),
  primary key (workspace_id, user_id)
);

create table fork_it.recipes (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  id uuid not null,
  current_revision_id uuid,
  labels text[] not null default '{}',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

create table fork_it.recipe_revisions (
  workspace_id uuid not null,
  recipe_id uuid not null,
  id uuid not null,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  created_at timestamptz not null default now(),
  primary key (workspace_id, recipe_id, id),
  foreign key (workspace_id, recipe_id) references fork_it.recipes(workspace_id, id) on delete cascade
);

alter table fork_it.recipes add foreign key (workspace_id, id, current_revision_id)
  references fork_it.recipe_revisions(workspace_id, recipe_id, id) deferrable initially deferred;

create table fork_it.recipe_user_details (
  workspace_id uuid not null,
  recipe_id uuid not null,
  user_id uuid not null,
  queued boolean not null default false,
  notes text not null default '',
  primary key (workspace_id, recipe_id, user_id),
  foreign key (workspace_id, recipe_id) references fork_it.recipes(workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade
);

create table fork_it.plan_entries (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  id uuid not null,
  local_day date not null,
  slot text not null check (slot in ('Breakfast', 'Lunch', 'Dinner', 'Snack')),
  kind text not null check (kind in ('recipe', 'ingredient', 'note', 'leftover')),
  title text not null,
  recipe_id uuid,
  revision_id uuid,
  servings jsonb,
  ingredient jsonb,
  version integer not null default 0 check (version >= 0),
  primary key (workspace_id, id),
  foreign key (workspace_id, recipe_id, revision_id) references fork_it.recipe_revisions(workspace_id, recipe_id, id),
  check (
    (kind = 'recipe' and recipe_id is not null and revision_id is not null and ingredient is null)
    or (kind = 'leftover' and recipe_id is not null and revision_id is not null and ingredient is null and servings is null)
    or (kind = 'ingredient' and recipe_id is null and revision_id is null and ingredient is not null and servings is null)
    or (kind = 'note' and recipe_id is null and revision_id is null and ingredient is null and servings is null)
  )
);
create index plan_entries_by_date on fork_it.plan_entries(workspace_id, local_day, slot);

create table fork_it.grocery_lists (
  workspace_id uuid primary key references fork_it.workspaces(id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),
  start_day date not null,
  end_day date not null,
  revision integer not null default 0 check (revision >= 0),
  range_revision integer not null default 0 check (range_revision >= 0),
  check (start_day <= end_day)
);

create table fork_it.grocery_generated_state (
  workspace_id uuid not null references fork_it.grocery_lists(workspace_id) on delete cascade,
  range_revision integer not null,
  row_key text not null,
  state jsonb not null,
  primary key (workspace_id, range_revision, row_key)
);

create table fork_it.grocery_manual_items (
  workspace_id uuid not null references fork_it.grocery_lists(workspace_id) on delete cascade,
  id uuid not null,
  item jsonb not null,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

create table fork_it.stores (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  id uuid not null,
  name text not null,
  aisles text[] not null default '{}',
  primary key (workspace_id, id)
);

create table fork_it.staples (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  id uuid not null,
  name text not null,
  store_id uuid,
  aisle text not null default '',
  primary key (workspace_id, id),
  foreign key (workspace_id, store_id) references fork_it.stores(workspace_id, id)
);

create table fork_it.grocery_preferences (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  ingredient_id text not null,
  store_id uuid not null,
  aisle text not null default '',
  primary key (workspace_id, ingredient_id),
  foreign key (workspace_id, store_id) references fork_it.stores(workspace_id, id) on delete cascade
);

create table fork_it.processed_operations (
  workspace_id uuid not null references fork_it.grocery_lists(workspace_id) on delete cascade,
  operation_id uuid not null,
  actor_id uuid not null,
  fingerprint text not null,
  result jsonb not null,
  processed_at timestamptz not null default now(),
  primary key (workspace_id, operation_id)
);

revoke all on schema fork_it from public;
revoke all on all tables in schema fork_it from public;
