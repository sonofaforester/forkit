# Database schema and relationships

**Status** Draft logical schema for Supabase PostgreSQL. Store SQL migrations in `supabase/migrations` in GitHub. Apply them from GitHub Actions using a migration credential separate from the restricted Worker runtime role. Test migrations against local or disposable databases in pull requests. [Architecture](ARCHITECTURE.md) · [Product requirements](PRD.md)

The checked-in [SQL migrations](supabase/migrations) are the physical schema. They currently store immutable ingredient sections and steps in the `recipe_revisions.content` document, template entries in `menu_entries`, personal Queue state, ratings and notes in `recipe_user_details`, and ordered aisle names on each `stores` record. Recipe photos are capped JPEG records scoped to the kitchen. This keeps revision reads atomic and avoids provisioning separate object storage for the free-tier deployment.

## Storage conventions

Use UUIDs for stable records and client-created commands, `date` for household calendar days, and `timestamptz` for instants. A workspace stores an IANA time zone. Store explicit decimals or fractions as reduced rational quantities with positive denominators. Normalize units and perform exact scaling and comparison in the grocery module. Round only for display. Preserve the original ingredient text even when parsing produces no numeric quantity.

All workspace-owned tables carry `workspace_id`. Apply composite foreign keys containing `workspace_id` for references across workspace-owned tables. Authorize reads and writes through the request's resolved membership. For soft deletion, use archive or tombstone fields where existing references or pending edits rely on identity.

## First-release tables

| Table | Key fields and constraints |
| --- | --- |
| `users` | `id`, unique `auth_subject`, `display_name`, `created_at`. User identity comes from the auth layer. |
| `workspaces`, `workspace_members` | Workspace `id`, `name`, `time_zone`. Membership has composite key `(workspace_id, user_id)` and role `owner` or `member`. Create the first owner and workspace together. Invitations arrive later. |
| `recipes` | Workspace, `id`, `current_revision_id`, `archived_at`, timestamps. Current revision must belong to this recipe. Archive hides the recipe from new plans. |
| `recipe_revisions` | Workspace, `id`, `recipe_id`, unique `(recipe_id, revision_number)`, title, description, source URL, original servings, yield text, prep notes, optional image key, nullable prep/cook durations. Append immutable versions on recipe save. A client-generated revision UUID lets a pending meal pin the exact offline recipe version before the server receives it. Verify the previous revision and scope each UUID to its recipe and workspace. Enforce positive original servings for scalable recipes. Prompt for the original yield before scheduling a scaled serving count. |
| `recipe_sections`, `recipe_ingredients`, `recipe_steps` | Each belongs to a revision and has a stable position within its parent. An ingredient references its section within that revision, the original text, display name, canonical ingredient ID if resolved, measure kind, optional amount and unit, and optional alternate display data. Steps store text and ordered positions. Preserve section order and support one unnamed section. |
| `recipe_labels`, `recipe_label_assignments` | Labels are unique by normalized name in a workspace. Join assignments by recipe and label. |
| `recipe_queue`, `recipe_personal_notes` | Queue uses `(workspace_id, user_id, recipe_id)` with insertion time. Notes are scoped by the same keys and editable by their author. Prep notes remain part of the recipe revision. |
| `ingredients`, `ingredient_aliases` | Workspace canonical ingredient ID and display name with normalized alias uniqueness. Unit codes and conversions are a versioned application vocabulary. Unknown names keep distinct fallback identities rather than fuzzy-merging. |
| `meal_slots`, `plan_entries` | Slots hold workspace, label, and order. Entries hold workspace, `id`, local day, slot ID, position, row version, and kind `recipe`, `ingredient`, `note`, or `leftover`. A recipe or leftover references a pinned revision. Only recipe entries can contribute recipe ingredients. Ingredient rows carry one ingredient payload. Notes carry text. Constrain required and prohibited fields by kind. |
| `grocery_stores`, `grocery_aisles`, `grocery_preferences` | Stores belong to a workspace. Aisles belong to a store and have display order. Preferences map ingredient identity to a default store and optional aisle. Validate that the aisle belongs to the chosen store. Removing a store atomically moves its grocery placements, manual items, and staples to the surviving default or Unassigned. Move its ingredient preferences to the default when available, otherwise clear them. Update active generated purchase states by source and bump changed manual item versions. Seed an unassigned/default destination during workspace creation. |
| `grocery_placement_overrides` | Optional store and aisle override scoped to a generated contribution. Use the plan entry and source ingredient line as its identity. For a standalone ingredient the plan entry alone identifies the contribution. Reclassifying a generated row updates overrides for its visible contributions together. |
| `account_preferences` | Key by the verified user UUID. Store the account-wide `metric_units` display preference. Default to customary display when no preference exists. |
| `grocery_lists` | One row per workspace with `id`, inclusive `start_day`, `end_day`, an optional `default_store_id` referencing a store in the same workspace, increasing `revision`, and `range_revision` incremented when dates change or the list is reset. A reset clears generated state and placement overrides for entries in the current date range. Enforce `start_day <= end_day`. |
| `grocery_manual_items`, `staples` | Each has its own `id`, displayed ingredient text, quantity and unit where known, and placement. Manual items also carry list ID, checked/skipped state, row version, and removal timestamp. Cache the latest removed item in the authenticated grocery snapshot so the user can undo the removal offline. Copying staples creates independent manual item UUIDs using the selected values and optional trip placement. Apply a group of staple changes only if all selected records still match. Later staple edits leave copied items intact. |
| `grocery_generated_state` | Keyed by workspace, list, `range_revision`, and generated row key. Stores purchased coverage or an unquantified check-off signature, skip signature, and state version. Generated details and contributing meals are derived. Prune inactive range state under the retention policy. |
| `processed_operations` | Unique `(workspace_id, operation_id)`. Store actor, list ID, request fingerprint, result code and minimal result data, and processed time. Write atomically with the mutation outcome. Include prerequisite operation IDs in the fingerprint when present. Apply a dependent edit only if those operations succeeded for the same actor and workspace. Retain results for at least the supported offline retry window. Expired operations require reloading and reviewing the affected items. |

## Grocery identity and integrity

- A contribution identifies the plan entry and source ingredient line. A generated row key encodes ingredient identity, store, and measure family. The source-set signature represents stable contribution IDs, and the demand signature also includes their quantities. Store the coverage quantity in a canonical unit and keep alternate displays outside aggregation.
- Lock the `grocery_lists` row first in all transactions that mutate the active list or its inputs. Check the range revision and command preconditions inside that transaction. Persist any affected rows and the operation result together. Query the active list and its inputs using a consistent snapshot.
- Add indexes for `plan_entries(workspace_id, local_day, meal_slot_id)`, active recipes by workspace, revisions by recipe, and grocery list lookups by workspace and list. Start with case-insensitive title search and measure before adding a search index or projection table.
- Archive a recipe without deleting revisions referenced by the plan. Preserve source IDs across repeated projection. Changing a planned meal to a different recipe revision can change contribution IDs and may require shopping-state review.

## Later migrations

| Area | Records and invariants |
| --- | --- |
| Reusable menus | `menus`, `menu_entries` store entries by relative day and meal slot. Applying a menu creates independent plan entries in one transaction. |
| Grocery links | `grocery_shares` stores one token hash per workspace member. Replacing the hash invalidates the previous link. Removing the member deletes the link. |
| Shared menu copies | `menus.source_share_hash` records the link hash for an imported menu. The combination of kitchen and link hash is unique among retained copies. Manual menus leave the hash empty. |
| Freezer | `freezer_batches` record the recipe revision, prep date, yield, and portions. `freezer_reservations` link a batch and a frozen plan entry. Lock the batch on reserve, release, or consume. Enforce available portions and create or move the thaw reminder with the reservation. |
| Cooking | `cook_sessions` keep recipe revision and optional plan-entry links. Progress tracks completed stable step and ingredient IDs. Named timers persist absolute deadlines. Scope sessions to their user. |
| Sharing and discovery | Invitations, saved searches, ratings, recipe visibility rules, feed credentials, and revocation state arrive with the workflows that use them. Keep public or invite tokens separate from membership. |
| Nutrition and partners | Add attributed recipe-revision nutrients, dated food log entries, and provider-specific handoff records when those workflows are designed. |
