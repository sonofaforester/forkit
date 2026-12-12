alter table fork_it.grocery_lists
  add column default_store_id uuid,
  add constraint grocery_lists_default_store_fk
    foreign key (workspace_id, default_store_id) references fork_it.stores(workspace_id, id)
    on delete set null (default_store_id);
