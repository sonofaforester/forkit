# Implementation roadmap

**Status** Proposed sequence. Dates and staffing are open. [Product requirements](PRD.md) · [Automated testing](TESTING.md)

## Phase 0 — Confirm the technical baseline

- Confirm the oldest supported iPhone and iOS version, runtime versions, and authentication provider. Initialize the GitHub repository and Actions checks. Connect the staging Cloudflare Worker to the staging Supabase project and exercise a migration and deployment through GitHub Actions. Build a small HTTPS app with a manifest, service worker, local persistence, and a database-backed request. Record the decisions in [Architecture](ARCHITECTURE.md).
- Sketch the desktop calendar, iPhone agenda, recipe screen, and grocery list including pending and stale states. Prepare original recipe fixtures and expected list outcomes.
- **Exit gate.** GitHub Actions applies a migration to staging Supabase and deploys the staging Worker. A smoke test verifies the Worker can read through its restricted database role. On a physical iPhone, install from Safari, load the app, disconnect, reopen from the Home Screen, and recover locally persisted test data after relaunch. A fresh environment runs automated checks. Record the minimum iOS version and device matrix.

## Phase 1 — Online recipe-to-grocery workflow

- Implement account and workspace boundaries, recipe entry and revision history, recipe detail, serving previews, Queue, labels, planner entries and copy-week, list projection, purchase coverage, skips, stores and aisles, and Staples.
- **Exit gate.** A new user saves two recipes, schedules them at different yields, and sees the expected grocery list and source meals. Notes and leftovers create no demand. Updating a library recipe leaves the scheduled revision pinned until explicitly applied. Moving a meal or changing its servings yields the expected quantities and preserves manual additions. Keyboard and iPhone touch can both complete the workflow. [PRD R1–R4, R6](PRD.md#first-release-requirements)

## Phase 2 — Migration and iPhone first release

- Add URL import with editable preview, Plan to Eat CSV import and round-trip recipe export. Build the installed iPhone shell, private offline snapshots, and replay for grocery check/uncheck and new manual items. Finish accessibility checks and production recovery setup.
- **Exit gate.** URL and CSV fixtures import with understandable errors, and an exported recipe round-trips with meaningful fields intact. From the installed app, shop in airplane mode, relaunch, and then reconnect while another device edits the plan. The list converges, manual additions appear once, missing rows stay gone, and a bigger need shows the remaining quantity. A second account cannot read or replay the first account's data. Release requires a physical iPhone run in addition to CI. [PRD R1, R5–R6](PRD.md#first-release-requirements)

## Phase 3 — Repeat planning and cooking

- Add reusable menus, month view, searchable history, recipe discovery, bulk plan edits, custom meal slots, freezer inventory, and cook mode.
- **Exit gate.** Applying a menu creates independent calendar entries and rebasing a date range preserves entry order. Freezer reservations prevent overbooking, contribute zero new recipe ingredients, and release on cancellation. Cooking progress survives switching recipes, and a timer recalculates correctly after app resume. [PRD R7–R9](PRD.md#later-releases)

## Phase 4 — Sharing and integrations

- Add household invitations, permissions, sharing, and revocable calendar feeds. Verify printing from recipe detail, the planner week and month, and groceries. Scope photo and social capture, nutrition and food logging, friend sharing, and grocery delivery into independently reviewable increments.
- **Exit gate.** A household member joins under an individual sign-in and sees shared data within its permission scope. Revoking access or a calendar feed blocks subsequent server requests. Printed plans and offline PDFs include the chosen pinned recipe versions and servings when requested. Each optional integration ships only after its own source attribution, failure, and privacy behavior is tested. [PRD R10–R11](PRD.md#later-releases)
