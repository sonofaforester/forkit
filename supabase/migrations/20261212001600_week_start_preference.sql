alter table fork_it.account_preferences
  add column week_starts_on smallint not null default 1
    check (week_starts_on between 0 and 6);
