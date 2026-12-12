alter table fork_it.recipes add column created_by uuid;
alter table fork_it.recipes add column private_to uuid;
alter table fork_it.recipes add constraint only_creator_owns_private_recipe check (private_to is null or (created_by is not null and private_to = created_by));
