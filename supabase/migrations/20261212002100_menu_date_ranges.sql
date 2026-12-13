alter table fork_it.menus
  add column day_count integer not null default 7 check (day_count > 0);

alter table fork_it.menu_entries
  drop constraint menu_entries_day_offset_check,
  add constraint menu_entries_day_offset_check check (day_offset >= 0);

alter table fork_it.content_shares
  add column menu_day_count integer check (menu_day_count is null or (kind = 'menu' and menu_day_count > 0));
