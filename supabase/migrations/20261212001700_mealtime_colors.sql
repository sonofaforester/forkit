create table fork_it.meal_slot_colors (
  workspace_id uuid not null,
  user_id uuid not null,
  slot text not null check (length(slot) between 1 and 40),
  color text not null check (color ~ '^#[0-9a-f]{6}$'),
  primary key (workspace_id, user_id, slot),
  foreign key (workspace_id, user_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade
);
