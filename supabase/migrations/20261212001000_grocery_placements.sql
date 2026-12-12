create table fork_it.grocery_placements (
  workspace_id uuid not null,
  plan_entry_id uuid not null,
  ingredient_line_id uuid not null,
  store_id uuid,
  aisle text not null default '',
  primary key (workspace_id, plan_entry_id, ingredient_line_id),
  foreign key (workspace_id, plan_entry_id) references fork_it.plan_entries(workspace_id, id) on delete cascade,
  foreign key (workspace_id, store_id) references fork_it.stores(workspace_id, id),
  check (store_id is not null or aisle = '')
);

-- Previously grocery keys omitted the aisle. Carry check-offs into the current default aisle.
update fork_it.grocery_generated_state g
set row_key = left(g.row_key, -1) || ',' || to_json(p.aisle)::text || ']'
from fork_it.grocery_preferences p
where g.workspace_id = p.workspace_id and p.aisle <> ''
  and g.row_key::jsonb ->> 0 = p.store_id::text
  and g.row_key::jsonb ->> 1 = p.ingredient_id
  and jsonb_array_length(g.row_key::jsonb) = 3;
