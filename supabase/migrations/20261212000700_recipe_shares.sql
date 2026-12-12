create table fork_it.content_shares (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  creator_id uuid not null,
  kind text not null check (kind in ('recipe','menu')),
  item_id uuid not null,
  token_hash text not null unique,
  title text not null,
  content jsonb not null,
  expires_at timestamptz not null default (now() + interval '30 days'),
  primary key (workspace_id, creator_id, kind, item_id),
  foreign key (workspace_id, creator_id) references fork_it.workspace_members(workspace_id, user_id) on delete cascade
);
