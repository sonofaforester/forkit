create table fork_it.grocery_shares (
  workspace_id uuid not null,
  user_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade
);
