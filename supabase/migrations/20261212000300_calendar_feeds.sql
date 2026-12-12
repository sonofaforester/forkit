create table fork_it.calendar_feeds (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  user_id uuid not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade,
  check (token_hash ~ '^[0-9a-f]{64}$')
);
