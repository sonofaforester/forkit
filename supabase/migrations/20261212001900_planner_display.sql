alter table fork_it.account_preferences
  add column planner_display jsonb not null default '{}'::jsonb
    check (jsonb_typeof(planner_display) = 'object');
