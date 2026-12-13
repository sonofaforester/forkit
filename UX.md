# Screens and workflows

**Status** Interaction draft. Use an original visual design, with shared interaction patterns and data across desktop, browser on iPhone, and installed iPhone. [Product requirements](PRD.md)

Use **Fork It** as the visible app name and Home Screen name. Use **Why subscribe when you can build it?** on the welcome screen.

## Navigation

Use three primary destinations, **Recipes**, **Plan**, and **Groceries**. Desktop uses a persistent top navigation and a work area wide enough for a full week. iPhone uses bottom navigation above the safe area and a planner agenda grouped by day. Link back to the originating meal from a recipe and from each ingredient's source details.

Put **Paste link** and **New recipe** in the library heading and group search and filters below them. In desktop Groceries, put quick add and list controls next to the list. On iPhone, place quick add directly after the shopping dates and stack the list below its controls. Place ingredients and directions side by side on wide recipe screens and stack them on iPhone. Keep the recipe editor's title and save actions visible while the form scrolls.

## First-release screens

| Screen | Main actions and states |
| --- | --- |
| Sign-in and setup | Sign in, select or initialize the workspace and its time zone, and open an empty library with a clear add action. Explain Home Screen installation from Safari on iPhone. |
| Recipe library and Queue | Search, filter by labels, and open a recipe. Add by hand, paste a link, or load a Plan to Eat export. Show an empty state, empty search results, and recoverable load errors. |
| Recipe import preview | Show source, fields, and original text with visible flags for unparsed values. Save after review. CSV preview includes per-row error and duplicate states and counts for selected valid rows. A failed fetch keeps the pasted URL and offers manual entry. |
| Recipe detail | Show yield, numbered directions, ingredient groups, source, prep notes, and personal notes. Provide original and scaled displays with a reset and an **Add to plan** action. Default a new plan entry to the currently previewed servings when known and show that quantity before saving. |
| Planner | Desktop week grid and iPhone agenda. Add recipes, ingredients, notes, and leftovers. Offer **Move** and **Copy week** actions accessible by keyboard and touch. Show selected local date and meal slot when editing. Support ordinary plan edits offline, including adding a cached recipe and updating its servings or date. Show changes in the active grocery list immediately. Freezer reservations and bulk planning actions require a connection. Preview destination overlaps before copying. |
| Grocery list | Show active dates, list by store and aisle, check-off, skip, undo, and add. Use **Shop by store** to select all stores, an individual store, or unassigned items. Each option shows how many items remain. **Find grocery items** searches the current view by name. Set the shared **Default grocery store** in **Stores & staples**. It appears first in Groceries. To remove a store, select it under **Store to edit** and choose **Remove store**. The confirmation shows where its groceries and staples will move. They keep their quantities and check-offs and clear their old aisles. Use the arrow buttons to set the order of a store’s aisles. Review aisle removals when saving the store. The affected items stay in the store under **No aisle assigned** when it has other aisles. Quick add uses the selected store or saved ingredient placement, with the default as a fallback. An item added offline keeps the store visible to the shopper when they added it. Choose **Add multiple items** to enter one item per line. Use saved placements or select a store and optional aisle for the whole batch. If an offline batch needs a new destination, reopen it from **Saved grocery batches**. **Change dates** offers presets and a custom range. **Reset list** confirms the current dates, restores planned items to their default placements, and clears their check-offs and skips. The optional checkbox removes manually added items. Choose **Select items** to select individual rows, aisle groups, or a store. Apply one action to the selection. Removing planned ingredients skips them for their current demand and allows **Restore**. Copying to Staples retains the quantity and placement. The **Purchased items** control keeps checked items in their aisles, groups them at the bottom of each store, or hides them. The device remembers the selected view, including offline. Skipped items stay in their aisles and any quantity still needed returns to its aisle. When a keyboard check-off moves a row, focus moves to a nearby item or back to the purchased-items control. **Keep screen awake** is a device setting for Groceries. It applies offline when the browser supports it and pauses whenever a dialog opens or the shopper leaves the list. Expand generated rows to show contributing meals and any incompatible measurements. Show portions still needed when a formerly checked quantity grows. Choose **Select staples** in **Stores & staples** to work with individual items, a store, or an aisle. Add the selection to the current grocery list using its saved placements or a destination for this trip. Copying works offline. Moving or removing saved staples requires a connection. |
| Settings | Sign out, export recipes, adjust store and aisle preferences, and read installation help. Warn before sign-out or switching accounts if local edits remain pending. |

## Save a menu from any dates

Under **Planning tools → Menus**, enter a name and save the current week, or open **Change menu dates** to select a different range. The menu keeps its length even on days with no meals. When applying it, choose the starting date and review the full destination range and existing meals in the same slots. A shared copy keeps the same dates relative to its start.

## Filter a planner operation

Open **Filter entries** in the copy, move and swap, or menu form. Choose any number of mealtimes and entry types. Leave a group empty to include all its options. The swap uses the same choices in both date ranges.

## Copy planner dates

Select **Copy week** to copy the visible week, or open **Change source dates** to set the first and last dates to copy. Choose the destination start date and select **Preview copy**. Review the destination dates and meal-slot overlaps. Confirm to add independent copies alongside the existing plan. If the plan changes, preview again before confirming.

## Change servings across meals

Under **Planning tools → Change servings**, choose the first and last date, a mealtime if needed, and the new serving amount. Select **Preview servings** to review planned recipes with a saved yield. Clear the checkbox on any meal you want to keep at its current servings. Apply the selection while online. If someone edits the plan, preview it again.

## Remove entries from the planner

Under **Planning tools → Remove entries**, choose dates and optionally filter by mealtime or entry type. Select **Preview removal**, check the entries to remove, then confirm. The confirmation shows how many reserved portions will return to the freezer. To remove a completed freezer meal, undo completion first.

## Move or swap dates

Under **Planning tools**, choose **Move or swap dates**. Select the first and last source dates, then choose the destination start. Review the calculated destination end date. **Move meals** keeps existing meals at the destination. **Swap meals** exchanges the meals across the two ranges. The ranges must be separate and the actions require a connection.

## Plan multiple recipes

Use **Find recipes** and **Recipe collection** for a single meal or a batch. Choose the library, Queue, or a saved search. In a batch, selected meals stay available below the matches as you refine the search.

From **Add to plan**, choose **Plan multiple recipes**. Search the library or choose the Queue, then select recipes. Set one date and choose a mealtime for all selected recipes or a separate mealtime for each. Use the original yield or set servings for each recipe. Select **Plan recipes** to save the selection together.

## Repeat a meal or plan leftovers

Open a planned meal and choose **Duplicate** or **Plan as leftover**. Select the destination date and mealtime. The duplicate starts unchecked with the original servings. Leftovers carry the pinned recipe and add no shopping demand. Both actions work offline on cached meals.

## Prep reminders

In the recipe editor, choose **Add prep reminder** and enter the task and how many days before cooking it is due. Planned recipes show their reminders on the corresponding days. Open a reminder to move or edit it as an independent note, or remove it from that meal.

## Planner display

Open **Planner display** in **Settings** to show recipe photos, hide serving counts, or choose which nutrition facts appear on planned meals. Turn on daily nutrition totals after choosing nutrients. Available cached photos and nutrition remain visible offline.

## Mealtime colors

Open **Mealtime colors** in **Settings** to choose a color for any built-in or custom mealtime. Week entries, mealtime labels, and menu previews show the selected colors alongside their text. Use **Default** for one mealtime or **Reset mealtime colors** for the kitchen.

## First day of the week

Choose **First day of the week** in **Settings**. The calendar and week-based tools use that day, including while offline after the account has loaded. **This week** fills the grocery dates from the preferred day. Save the range to update the shared grocery list.

## Move a meal

In the desktop week view, drag an existing meal to a day and mealtime. The destination highlights while dragging. On touch or with a keyboard, open the meal, change its date or mealtime, and save. Ordinary moves sync after reconnecting.

## Archived recipes

Open **Archived recipes** from the library to see recent archives or load older ones. Choose **Restore** to return a recipe to the library. **Back to recipes** returns to the library with its filters.

## Recipe version history

Open **Version history** from recipe detail while online. Select a saved version to preview its ingredients and directions. **Back to versions** returns to the same page of history. **Restore this version** brings that content back as the current version and returns to recipe detail.

## Scan a recipe

Open **Scan recipe** in the library. Choose **Take photo** to use the rear camera on a compatible phone, or **Choose photos** to select up to three pages of one recipe. Signed-in U.S. users can choose **Read with Gemini** when configured, after confirming they can share photos with Google. Review the resulting ingredients and directions, check any unreadable fields, and use **Save recipe**. Choose **Read on this device** to keep the scan local and review the recognized text first.

## Use the desktop recipe companion

Load the companion once in desktop Edge or Chrome. Choose **Paste link** and **Import link** in Fork It. For supported publishers, the companion opens the page in a browser tab and brings its recipe back into the review screen. See the [desktop setup](README.md#desktop-recipe-companion).

## Import multiple recipe links

In **Paste link**, choose **Import multiple links**, paste one URL per line, and select **Find recipes**. Review the pages in order. Choose a recipe when a page offers several and select which drafts to save. A duplicate starts deselected. Use **Retry failed links** to retry those pages while keeping the successful drafts. Keep the review open while the links are being read.

## Sample recipes

In **Recipes**, open **Sample recipes** and choose **Review recipe** to open an editable draft. Cancel to leave the library as it was. Save the recipe to add it to your library and use it in the planner. The collection also works in a kitchen loaded on this device while offline.

## Recipe filter limits

Under **Recipe categories** and **Recipe labels**, select one or more options in each group. Each choice has a remove button. Separate ingredients with commas in **Include all ingredients**, **Include any ingredient**, or **Exclude ingredients**. Choose **Most ingredients matched** to rank recipes by how many of the alternatives they use.

Open **Recipe categories** in the editor to enter a course, cuisine, or main ingredient. The fields suggest values from your library. Under **Filters**, combine those categories with your other criteria and save the result as a named search.

Expand **Planning history** to choose a minimum planning count, a last-planned cutoff, or **Never planned**. You can also hide recipes from the past two weeks and upcoming meals. Sort by **Most planned** to put frequently scheduled recipes first.

Open **Filters** to set a total time range, maximum prep time, or ingredient limit. Expand **Nutrition per serving** for optional minimum and maximum values. Active limits appear above the results. **Clear filters** removes the limits, and saved searches restore them.

## Recipe Queue

Use the bookmark in the upper-right corner of a recipe card or the Queue action in recipe detail. A filled bookmark shows that the recipe is in the Queue. Both controls work offline for recipes on this device.

In the planner’s **Add to plan** form, use **Recipe collection** to choose from the Queue. In the library’s Queue view, **Manage Queue** clears bookmarks by scheduled date range or clears the entire Queue after confirmation.

## Editing planned grocery items

Open the sources for a planned item and choose **Edit list item**. Enter a shopping name, quantity, or unit. Compatible items in the same aisle combine. Select **Use plan details** to restore the planned values. Quantity or unit changes clear purchase coverage for the edited item so it can be checked again.

## Combining manual grocery items

In Groceries, choose **Select items**, select duplicate manual rows, and choose **Combine manual items**. Review the combined amount before applying it. The action is available offline for manual rows.

## Desktop to iPhone workflow

1. Add a recipe and preview a different yield. Plan it for a chosen day and confirm servings, then add a leftover to a subsequent day.
2. On desktop, open Groceries and select the date range. Expand an ingredient to review why it is there, add staples, and set store or aisle placement.
3. On the installed iPhone, open the active list while online. During an offline session, show the cached range and last sync time. Offer check-off, uncheck, and manual add or edit. Use **Undo removal** to restore the latest removed manual item, including after an offline relaunch. Display pending changes after a relaunch.
4. On reconnect, replay pending changes and load the current list. Show the changed row and a short reason if an edit needs review. Keep independent manual additions visible. For a missing offline snapshot, show a reconnect prompt and retain any queued edits belonging to that account.

## Interaction and accessibility

- Use a rounded dialog with the desktop scrollbar inset from its side and bottom edges. On phones, show short tasks such as **Shopping dates** and **Reset grocery list** in bottom sheets. Open recipe editing and other longer flows as full-screen views with the title and Close button above the content. Keep **Save recipe** and **Cancel** in a fixed footer while the form scrolls. On phones, start **Recipe details**, **Timing and yield**, and **Notes and nutrition** collapsed. The recipe name, servings, ingredients, and directions remain visible in the form.
- Use semantic controls with a visible keyboard focus order, and provide button or menu equivalents for dragging and gestures. Announce sync failures and meaningful list updates through accessible status text. Use text and icons for checked, skipped, pending, and review states.
- Preserve focus when lists update. Keep item names readable at larger iPhone text sizes and avoid horizontal scrolling in the agenda and grocery list. Support VoiceOver for recipe scaling, meal placement, and grocery check-off. Verify physical-device layouts in both Safari and standalone mode.
- Keep labels close to the affected content. For date-range changes, make the new range obvious and preserve manual items. For stale checks, show **Still needed** or **Review change** where the issue occurs.

## App updates

- When a downloaded update is ready, show **Apply app update** on sign-in and in Settings. If another Fork It tab is open, tell the user to close it before trying again. Reload the app after activation and keep queued shopping edits on the device.

## Follow-on screens

- **Menus and history.** Preview a menu against destination dates before applying it. Add month browsing and history search without changing the existing week and agenda flows.
- **Freezer.** Open Freezer from Recipes or Planning tools. Search the inventory by recipe, and see each batch’s date and available, reserved, or used portions. Choose an individual batch to schedule a meal or adjust stock. Older batches appear first within each recipe. Turn on the filter for batches with no portions left to include them. From a planned recipe, choose **Prep for freezer** and enter the extra portions to cook. The preview shows total servings for the meal and prep together. Saving adds a separate prep entry at the meal’s date and time and records the batch under Freezer. From **Add to plan**, choose **Plan frozen meal** to search batches for the selected date. Choose a batch and review the date, mealtime, and portions before saving. Scheduling a frozen meal creates a linked thaw reminder. Show the consequence of cancellation before returning the reserved portions.
- **Cook mode.** Offer overview and step view, keep ingredients nearby, and carry step and ingredient progress when switching between recipes. Show named timers and their current status after app resume.
- **Sharing.** Invite household members by individual account, manage access, and allow users to revoke a calendar feed. In Groceries, share the selected store’s remaining items as text, print them, or select **Download CSV** to open them in a spreadsheet. With **All stores** selected, these actions include every store. The search field helps locate items on screen. The view-only link includes the entire synced list. **View-only link** explains who can see the current synced list. Copy the link when creating it, or replace or revoke it from the same controls. [Roadmap](ROADMAP.md)
- **Offline recipes.** Use **New recipe** and **Edit** to save recipe text while offline. After reconnecting, review or discard conflicting changes under **Offline recipe drafts**. Upload photos and import links while connected.
- **Measurements.** Use **Show metric amounts** in recipes, Cook Mode, groceries, or Settings. This setting follows the signed-in account and applies to printouts and exports. A view-only grocery link uses its creator's synced setting.
- **Printing.** Open the system print dialog from recipe detail, the planner week or month, or groceries. Recipe pages retain ingredient sections, current portions and units, directions, notes, and the source. Printed plans group the selected dates by day and show each meal slot, title, and planned servings when present. Under **Recipes in printout**, choose **Meal plan only**, **Unique recipes** for each pinned version at its original yield, or **Recipes by date** for each scheduled meal with its planned servings. Each recipe starts on a new page. Use **Prepare PDF** to generate the same content on the device. When the file is ready, use **Share PDF** if the system supports file sharing, or **Download PDF** to save it. If the installed app does not open the print sheet, point to the PDF option.
