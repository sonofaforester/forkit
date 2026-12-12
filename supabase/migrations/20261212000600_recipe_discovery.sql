alter table fork_it.recipe_user_details add column rating integer check (rating between 1 and 5);

create table fork_it.recipe_searches (
  workspace_id uuid not null,
  user_id uuid not null,
  id uuid not null,
  name text not null,
  filters jsonb not null check (jsonb_typeof(filters) = 'object'),
  primary key (workspace_id, user_id, id),
  foreign key (workspace_id, user_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade
);

create table fork_it.custom_meal_slots (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  primary key (workspace_id, name)
);

alter table fork_it.plan_entries drop constraint plan_entries_slot_check;
alter table fork_it.plan_entries add constraint plan_entries_slot_check check (length(slot) between 1 and 40);
