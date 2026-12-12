create table fork_it.account_preferences (
  user_id uuid primary key,
  metric_units boolean not null default false
);
