# Fork It product requirements

**Tagline** Why subscribe when you can build it?

**Status** Draft for review. [Product brief](PRODUCT-BRIEF.md) records the reference workflows. [Roadmap](ROADMAP.md) defines release gates.

## Product and audience

Help a household turn its own recipes into a meal plan and a reliable grocery list. A home cook can plan the week on desktop, check the plan while cooking, and shop from an iPhone with intermittent connectivity. Ship one responsive web app with a Home Screen installation option and an original interface.

The first release supports a personal workspace and access from multiple devices with the same account. Invitations and separate household sign-ins follow in the next release. Prioritize getting a usable plan and shopping list over breadth of integrations. Keep hosting, storage, database, CI, and external services within their free tiers. Features that require paid services stay pending until a free approach is available or the scope changes.

## First-release requirements

| ID | Workflow | Required behavior |
| --- | --- | --- |
| R1 | Capture and migrate recipes | Create and edit manually, import from a supported recipe URL, and review parsed fields before saving. Keep original ingredient text and the source URL. Import Plan to Eat recipe CSV with row-level preview and errors. Export a documented recipe CSV that can be reimported. Detect exact duplicate source URLs and offer to keep both or skip. |
| R2 | Find and use recipes | Search by name, filter by labels, manage the Queue, and open the recipe from search or a plan. Support photos, ingredient sections, ordered directions, prep notes, personal notes, and duplication. Preview servings and unit display without saving recipe or planner changes. |
| R3 | Plan meals | Show a desktop week and a phone agenda. Add a recipe, an ingredient, a note, or a leftover to a date and meal slot. Set servings, move entries, and copy a week. On a cached plan, add, edit, remove, and mark ordinary meals done offline. Use the selected saved recipe version and recalculate the active grocery list on the device. Append copies after previewing overlaps and leave the source intact. Leftovers and notes contribute zero groceries. |
| R4 | Generate and organize a grocery list | Maintain one active list per workspace with an inclusive date range and presets for today, tomorrow, this week, and the next 7 or 14 days. Reset planned check-offs, skips, and current-range placement overrides on confirmation. Remove manual items only when selected in the reset. Recalculate from planned meals, show each item's contributing meals, and group by store and aisle. Keep user-added items and copied staples independently editable. Support offline ingredient search and filtering by store, with remaining item counts. Use the kitchen’s default store for otherwise unassigned planned items. Remove a store after confirmation and move its groceries and staples to the remaining default store or Unassigned. Preserve purchase state and exact quantities. Let shoppers reorder a store’s aisles and remove an aisle while keeping its items in the store. Quick additions use the selected store or the ingredient’s saved placement, with the kitchen default as a fallback. Add up to 20 items at once using saved placements or a chosen store and aisle. Batch additions work offline. Keep rejected offline batches available for review and retry. Support selecting individuals, aisle groups, or a store to move, remove, or copy groceries to Staples in one update. Move or remove multiple saved staples at once, or copy them into an active grocery list offline. Allow a destination for one trip while retaining the saved placement. Support check-off, skip, and undo. Let shoppers keep purchased items in their aisles, group them at the bottom of each store, or hide them from view. Use one account-wide metric display preference in recipes, Cook Mode, and groceries. Sync offline changes when the device reconnects. |
| R5 | Shop on iPhone | Install from Safari and sign in to the same account. After loading online, reopen the app offline to view the cached plan, previously opened recipes, and the active grocery list. Check or uncheck items, add or edit manual items, change their placement, and undo the latest manual removal offline. Let shoppers opt in to keeping the screen awake on supported devices. Show pending edits, resume syncing on reconnect or app reopen, and explain any edits that need review. |
| R6 | Protect and recover data | Keep each workspace private by default. Scope all reads, writes, and local caches to the current account and workspace. Clearing the app's data or changing devices must still allow recovery of synced records after sign-in. Use original test recipes and let users access or export their own library. |

## Behavior rules

- Let the account choose which meal photos, servings, and nutrition facts appear in the planner. Show daily totals for selected nutrients when enabled, and identify days with missing meal nutrition.
- Save dated prep reminders with the recipe version, from cooking day through 31 days before. Planning the recipe puts those reminders on the calendar and its feed without adding groceries. The linked reminders follow the meal until edited into independent notes or removed.
- Let members personalize mealtime colors for each kitchen. Use the selected colors on planner entries, mealtime labels, and menu previews. Sync across the member’s devices and offer a reset to defaults.
- Let each account choose its first weekday. Use the preference in the week and month calendar, printed weeks, week-based planning actions, and the **This week** grocery preset. Sync the preference across devices.
- Duplicate an ordinary plan entry to a new date or mealtime, keeping the original and using its pinned recipe version and servings. Schedule a planned recipe or freezer meal as leftovers without adding grocery demand or reserving freezer portions.
- Plan multiple recipes on one date with a mealtime and servings for each recipe. Use the full recipe library or the Queue to build the selection. Save all meals together and support the same workflow offline with cached recipes.
- In the planner’s week view, drag a meal to another day or mealtime on desktop. The date and mealtime fields support the same move by touch or keyboard. Moving preserves the meal identity, pinned recipe version, and servings.
- Bookmark a recipe from its card or detail while online or offline. Sync individual bookmark changes to the same account after reconnecting. Pick recipes from the personal Queue when adding a meal, including from cached recipes offline. Remove bookmarks for recipes planned in a selected date range or clear the Queue.
- A scheduled recipe pins its saved revision. Editing the library creates a new revision used for future plans. A user can apply the latest revision to a scheduled meal explicitly, retaining its planned serving count. Copying a week preserves the source revisions. Archiving a recipe hides it from new plans and preserves existing plans.
- Add or edit recipe text offline and schedule the version saved on the device. Preserve any version already used by a planned meal. Keep conflicting recipe edits as private drafts for review.
- Quantities scale from the recipe's original servings to the scheduled servings. Merge generated ingredients with the same ingredient identity, compatible measured units, and store assignment. Keep weight and volume distinct unless an explicit ingredient-specific equivalent exists. Keep ambiguous amounts visible. An alternate measurement printed on the same ingredient line represents the same demand.
- A purchased quantity remains covered when generated demand falls to or below it. When demand grows, show the amount still needed. For unquantified ingredients, scope check-off to the exact set of contributing items. A removed generated item drops out of the list, and a late offline check-off cannot bring it back.
- A skip applies to the currently shown demand. If the source contributions or requested quantity change, ask the user to review it again. Manual items and staples retain their own state when the calendar or grocery date range changes.
- Organizing the list updates store and aisle preferences. Users may override an item's placement without changing recipe text. Shopping history and multiple saved lists are open for later scope.

## Later releases

| ID | Scope |
| --- | --- |
| R7 | Reusable menus, month view, custom meal slots, completed meals, planner history, bulk move and swap, saved recipe searches, ratings, and ingredient filters. |
| R8 | Freezer batches, portion reservations, thaw reminders, and cooking from inventory. Reserving a frozen meal contributes zero new recipe ingredients. Canceling it releases the reservation. |
| R9 | Cook mode with an overview, step-by-step navigation, per-recipe progress, named timers, and screen wake lock where supported. |
| R10 | Household invitations with individual accounts, recipe visibility controls, grocery sharing, and a revocable iCalendar feed. A signed-in kitchen member can create a view-only grocery link. Anyone with the link can see the synced remaining items and current dates without an account. Replacing or revoking the link, or removing its creator from the kitchen, disables it. Print the selected recipe with its current serving and unit preview, the visible planner week or month, or the remaining grocery list. Include optional recipe pages with a printed meal plan. Print each pinned version once at its original yield, or print recipes by date using each planned serving count. Download the remaining grocery list as a CSV with quantities, units, stores, aisles, and the active dates. Include pending local changes when exporting offline. Prepare printable PDFs for recipes, meal plans, and groceries on the device, including in the installed iPhone app. |
| R11 | Image and social recipe capture, a desktop clipper, nutrition totals and food logging, friend recipe and menu sharing, and grocery delivery handoff. Sequence these by demand and integration feasibility. |

A signed-in recipient can save a shared menu and its pinned recipe versions as independent copies in their kitchen. Repeating the save from the same link retains a single copy of the menu in that kitchen. Revoking the link blocks new imports and leaves previously saved copies available.

## Release checks and open decisions

Measure whether a new user can save a recipe, schedule it, and reach a usable grocery list. The launch gate includes an installed-iPhone airplane-mode shopping run and a conflicting desktop edit during that run. [Roadmap](ROADMAP.md) · [Testing](TESTING.md)

Confirm minimum iOS version, first authentication provider, and ownership of any household invitations before their phases. Use GitHub for source, GitHub Actions for deployments, Cloudflare for hosting, and Supabase for PostgreSQL. Paste-link import is the iPhone baseline. The reference app's native share extension has a separate integration path from an installed web app. [Plan to Eat mobile import](https://learn.plantoeat.com/help/how-do-i-add-recipes-using-the-app) · [WebKit Share Target status](https://bugs.webkit.org/show_bug.cgi?id=194593)
