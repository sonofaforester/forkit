alter table fork_it.grocery_lists
  add column item_overrides jsonb not null default '{}'::jsonb
  check (jsonb_typeof(item_overrides) = 'object');
