create table fork_it.hidden_prep_reminders (
  workspace_id uuid not null,
  meal_id uuid not null,
  reminder_id uuid not null,
  primary key (workspace_id, meal_id, reminder_id),
  foreign key (workspace_id, meal_id) references fork_it.plan_entries(workspace_id, id) on delete cascade
);
