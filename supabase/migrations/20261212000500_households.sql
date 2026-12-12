alter table fork_it.workspace_members add column label text not null default '';

create table fork_it.workspace_invites (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_at timestamptz,
  revoked_at timestamptz,
  primary key (workspace_id, token_hash),
  foreign key (workspace_id, created_by) references fork_it.workspace_members(workspace_id, user_id),
  check (token_hash ~ '^[0-9a-f]{64}$')
);
