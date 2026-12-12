create table fork_it.recipe_photos (
  workspace_id uuid not null references fork_it.workspaces(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  digest text not null,
  bytes bytea not null check (octet_length(bytes) between 1 and 262144),
  created_at timestamptz not null default now(),
  primary key (workspace_id, id),
  unique (workspace_id, user_id, digest),
  check (digest ~ '^[a-f0-9]{64}$')
);
