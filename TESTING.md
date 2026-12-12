# Testing requirements

**Verification commands** Run `npm run check`, `npm test`, `npm run build`, and `npm run test:browser`. Use the [local browser test setup](README.md#development) to apply migrations and start from a disposable database. The [GitHub Actions workflow](.github/workflows/fork-it.yml) runs these checks before any hosted migration or deployment.

## Automated test layers

| Layer | Required coverage |
| --- | --- |
| Unit | Quantity parsing and exact scaling, unit compatibility, identity and grouping, grocery coverage and skips, date-range inclusion, CSV parsing and serialization, and command conflict decisions. Use deterministic clocks and fixtures. |
| PostgreSQL integration | Apply migrations against a disposable PostgreSQL instance. Exercise constraints, workspace isolation, pinned revisions, range changes, consistent snapshots, transaction rollback, concurrent commands, and repeat-operation semantics. Test both clean setup and defined upgrade paths. |
| Browser end-to-end | Use Playwright with seeded accounts and desktop and mobile viewports. Cover first-run setup, recipe import and review, planner edits, shopping, accessibility-critical keyboard flows, offline browser relaunch, account switching, and reconciliation across contexts. Run Chromium and WebKit for the core first-release flows. |
| Accessibility | Scan the planner, recipe library, recipe editor, and groceries in Chromium and iPhone-sized WebKit. Test keyboard access and focus restoration for the recipe editor, accessible names for check-off controls, and visible pending and error text. Verify VoiceOver and larger text on a physical iPhone. |

Use original recipes and a disposable database. Stub external recipe pages and providers with representative fixtures, including import errors. In GitHub Actions, run build, type checking, lint, unit and integration tests, and core browser flows on each pull request using local or disposable services. After staging deployment, smoke-test the Cloudflare Worker, its Supabase connection, and PWA assets. Keep a physical-device release checklist separate from browser automation results.

## First-release regression scenarios

| IDs | Scenario and expected result |
| --- | --- |
| R1–R2 | Capture a structured recipe with two ingredient sections, mixed fractions, and an alternate metric display. Preview at half yield, reopen, and verify saved amounts are unchanged. Assert the alternate display never creates extra grocery demand. Handle missing fields and inaccessible sources with a useful editable fallback. |
| R1 | Import a Plan to Eat CSV with a valid row, a malformed row, a duplicate source URL, and multiline directions. Save only selected valid rows and show row-level errors. Reimport an export and compare recipe fields, sections, and source URLs. |
| R2–R3 | Schedule a recipe, edit its library ingredients, and verify the plan keeps its pinned revision. Apply the newer revision to that meal explicitly and keep its planned servings. Copy a week into a populated destination and verify it appends independent entries. |
| R3–R4 | Plan two rice dishes, scale one, and add a note, leftover, standalone ingredient, staple, and manual item. Assert the displayed demand equals the source contributions. Move one recipe out of range and confirm manual rows survive. Keep volume, weight, and unquantified ingredients distinct when an exact conversion is unavailable. |
| R3–R5 | Schedule a cached recipe offline, change its date and servings, complete the meal, remove a note, and check off the generated amount. Relaunch, reconnect after another device edits the library recipe, and verify that the original pinned version syncs once. Reject a chain of plan edits and the dependent check-off when the first edit conflicts with a newer change. Verify that independent edits still sync. |
| R4–R5 | On a cached list, check two cups of an ingredient offline while desktop raises the same contributions to three cups. Reconnect and show one cup still needed. If the source membership changes during the offline action or the row disappears, require review and leave the new projection intact. A newer action to uncheck or skip must survive an older conflicting edit. |
| R4–R5 | Add a manual item offline, relaunch, retry its command after a simulated lost response, and see one item on both devices. Send concurrent duplicate commands and verify exactly one successful state change. Reuse the command ID with a different payload and expect an error. Switch the list date range during replay and reject stale generated-row commands while keeping independent manual additions. |
| R5–R6 | Simulate missing local storage, session expiry, and two signed-in browser contexts. Verify that cached data and the queue belong to the original account, sync pauses when sign-in expires, and a different user cannot access its snapshots, mutations, or images. Sign-out clears private data after handling pending edits. |

## Service worker upgrades

- Serve a newer worker while the previous app pages are still being served and verify that installation fails without replacing the working offline shell. Then serve the matching pages and verify that the new worker waits. Serve the old script again while the new pages remain available and verify that the old script cannot replace the waiting update. Queue a shopping edit and close all earlier tabs. Relaunch offline, verify that the new shell opens with the pending edit, and check that reconnecting saves it once. Exercise both Chromium and WebKit and repeat the relaunch on a physical iPhone when testing releases.

- Apply a downloaded update from Settings while offline. Verify that the button asks the user to close other Fork It tabs first. With one tab open, verify that the app reloads on the new version and preserves and syncs the pending edit once.

## Follow-on regression scenarios

- Menus create independent entries and honor local dates across time-zone and daylight-saving boundaries. Bulk operations either complete as a whole or leave the source plan intact on failure.
- Print a pinned recipe from the planner. Verify the current portions and units, original directions and source, and no navigation or editing controls in print media. Switch between week and month and verify that each printed plan contains only entries in the displayed range. Confirm that an installed app with no print event points to PDF export. Prepare and download a PDF from the cached grocery list while offline. Verify that a file passed to the share sheet is regenerated when the recipe serving preview changes. Check Safari printing and saving or sharing a PDF from the Home Screen app on a physical iPhone. [Apple’s open iOS 27 printing issue](https://bugs.webkit.org/show_bug.cgi?id=327504)
- Print a plan that schedules the same recipe twice at different yields and schedules a second pinned version. **Unique recipes** prints both versions once at their original yields. **Recipes by date** prints each meal at its planned yield. Verify page breaks, date boundaries, source links, and omission of personal notes. Relaunch offline and download the plan PDF with its recipe pages.
- Switch to metric in Groceries and verify that Recipe Detail, Cook Mode, and a second browser signed in to the same account use it. Turn it off during offline cooking, relaunch Groceries, and check off an item. Verify that both edits sync and that conversion preserves exact purchase coverage.
- Turn on **Keep screen awake** in Groceries and assert the lock is released on backgrounding, opening a dialog, leaving Groceries, or turning it off. Verify foreground recovery, a browser denial, and persistence after an offline relaunch. On a physical iPhone, repeat from the Home Screen with a short Auto-Lock interval.
- Check generated and manual rows offline with purchased items grouped and hidden. Verify keyboard focus moves to a nearby row, skipped rows remain visible, and the selected view survives relaunch. Increase planned demand on a second device and verify the remaining amount reappears on reconnect. Switch views to find and uncheck a purchased item.
- Select a store and search within it. Relaunch offline and select the same store. Check off a planned ingredient, add an item directly to that store, and verify the count. Export only the store’s remaining items even while searching for one item. Reconnect and verify the exact check-off and store assignment.
- Download the grocery CSV while offline. Verify that it includes pending manual items, preserves exact fractions and store and aisle assignments, and exports only the remaining quantities. Check the dates, non-ASCII text, quoted labels, and spreadsheet formula escaping.
- Open a shared grocery link while signed out. Verify exact remaining amounts, group labels, and current dates after list changes. Verify that the response omits private kitchen data and forbids caching. Confirm that replacement, revocation, and household removal invalidate links.
- Import a friend’s shared menu twice by retrying a lost response. Verify one copy, preserved recipe versions and servings, and exclusion of personal notes and private uploads. Revoke the link and verify the recipient can still apply the saved menu while new imports fail.
- Concurrent freezer reservations cannot overbook a batch. Moving a frozen meal updates its thaw reminder, canceling releases its portions, and cooking from inventory contributes zero new recipe ingredients.
- Cook mode restores ingredient and step progress and computes remaining time from saved deadlines after resume. Probe wake-lock availability and keep the flow usable without it.
- Revoked memberships, invitations, and calendar feeds cannot be reused. Private recipes respect visibility rules in direct reads, search, menus, exports, and generated list detail.

## Physical iPhone release check

On the oldest supported iOS version and a current version, install from Safari and launch from the Home Screen. Complete sign-in, recipe viewing, and the desktop-to-offline-shopping scenario in airplane mode. Relaunch while offline, reconnect, and confirm the second device sees the same result. Verify safe areas, VoiceOver, larger text, and account isolation. When cook mode ships, also verify wake lock and timer recovery from backgrounding and lock-screen resume. [iPhone design](UX.md#desktop-to-iphone-workflow) · [Offline behavior](ARCHITECTURE.md#iphone-installation-and-offline-behavior)
