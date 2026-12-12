alter table fork_it.menus add column source_share_hash text;
alter table fork_it.menus add constraint menus_source_share_once unique (workspace_id, source_share_hash);
