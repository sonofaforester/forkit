alter table fork_it.recipe_scan_quota
  drop constraint recipe_scan_quota_scans_check,
  add constraint recipe_scan_quota_scans_check check (scans between 1 and 50);
