create table fork_it.food_log (
  workspace_id uuid not null,
  user_id uuid not null,
  id uuid not null,
  local_day date not null,
  meal_slot text not null,
  label text not null,
  nutrients jsonb not null check (jsonb_typeof(nutrients) = 'object'),
  primary key (workspace_id, user_id, id),
  foreign key (workspace_id, user_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade
);
create index food_log_by_day on fork_it.food_log(workspace_id, user_id, local_day);

create table fork_it.nutrition_goals (
  workspace_id uuid not null,
  user_id uuid not null,
  nutrients jsonb not null check (jsonb_typeof(nutrients) = 'object'),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade
);
