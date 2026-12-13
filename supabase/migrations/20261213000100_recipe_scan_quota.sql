create table if not exists fork_it.recipe_scan_quota (
  account_id uuid primary key,
  scan_day date not null,
  scans integer not null check (scans between 1 and 5)
);

revoke all on fork_it.recipe_scan_quota from public;
