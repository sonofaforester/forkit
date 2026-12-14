# Fork It

**Why subscribe when you can build it?**

Fork It is a recipe book, meal planner, and grocery list with an installable iPhone experience. The app runs on Cloudflare Workers and stores account data in Supabase PostgreSQL.

## Development

Install dependencies with `npm ci`. Put local Worker settings in `.dev.vars` using [.env.example](.env.example) as a reference. Use a local Supabase project or another authorized test project. Apply the SQL files in `supabase/migrations` in order before signing in.

Use Node 24.22 or newer within the Node 24 release line for the Cloudflare deployment tools. The app supports recipe link, CSV, text, and photo capture, a shared meal calendar, saved menus, freezer batches, cook mode, and a nutrition log. Recipe capture from a public social link depends on the page providing readable recipe text. You can paste the caption when the site prevents link import.

Recipe photo uploads are compressed on-device and kept in Supabase PostgreSQL with kitchen membership checks. Limit the kitchen to 150 uploads of at most 256 KiB each to keep photo usage predictable on the free plan.

Open a recipe with an uploaded photo while online to save the photo for offline viewing on that device. The app keeps saved photos with the private kitchen snapshot and clears them when you sign out.

On-device recipe scanning uses Tesseract. The build packages the worker, engine, and English language model with Fork It. Start an on-device scan while connected to make the scanner files available offline. [Tesseract.js](https://github.com/naptha/tesseract.js) · [Language data](https://github.com/naptha/tessdata)

Use **Recipes → Scan recipe** to take a picture or choose up to three ordered pages. The browser reader keeps photos on the device. If the Worker has a `GEMINI_API_KEY` secret, signed-in U.S. users can choose **Read with Gemini** after consenting to share those photos with Google. Gemini 3.5 Flash-Lite opens the editable review directly. Fork It stores the recipe only when the user saves it.

To enable Gemini on the free tier, create a key in a Google AI Studio project with Cloud Billing disabled and add it as an encrypted `GEMINI_API_KEY` variable on the Fork It Cloudflare Worker. The app allows 50 Gemini scan attempts per account per UTC day and also follows Google’s free project quota. The original photo is held only for the scan and is never attached to the recipe. [Google AI Studio keys](https://aistudio.google.com/api-keys) · [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/#via-the-dashboard) · [Gemini free-tier data terms](https://aistudio.google.com/docs/terms#data-use-unpaid)

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the development app |
| `npm run check` | Check Svelte and TypeScript |
| `npm test` | Run domain tests |
| `npm run build` | Build the Worker, browser app, and service worker |
| `npm run test:browser` | Run desktop Chromium and iPhone-sized WebKit tests |

The browser suite targets a disposable PostgreSQL database named `fork_it_test` on localhost port `55432` with user `postgres` and password `fork_it_test`. Apply all migrations, install Playwright browsers with `npx playwright install chromium webkit`, then build with `FORK_IT_AUTH_FIXTURE=1` before running the suite. The fixture is a local Supabase Auth stand-in. The deployment workflow builds separately with the hosted Auth configuration.

## Recipe CSV

Use **Recipes → Import CSV** for a Plan to Eat export or a Fork It recipe CSV up to 5 MB. Review the selected count and any errors before saving. Duplicate source links start deselected and can be imported as separate recipes. **Settings → Export recipes** downloads a UTF-8 CSV of the recipes visible to your account in the active kitchen. [Exporting from Plan to Eat](https://learn.plantoeat.com/help/export-your-recipe-book)

The export includes the title, description, source and photo URLs, exact servings, display yield, course, cuisine, main ingredient, prep, cook and total minutes, ingredient sections, ordered directions, cooking notes, tags, nutrition per serving, your rating, and recipe visibility. Ingredients and directions have one line per entry inside their quoted cells. Ingredient headings start with `# `. Uploaded photo links require access to the original kitchen. Meal plans, revision history, uploaded image files, and personal notes are stored separately.

## Desktop recipe companion

Load [desktop-companion](desktop-companion/) once in Edge or Chrome. Turn on **Developer mode** on the browser’s Extensions page, choose **Load unpacked**, and select the folder containing `manifest.json`. Then reload Fork It. [Edge instructions](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/getting-started/extension-sideloading) · [Chrome instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

In **Recipes → Paste link**, paste a supported link and select **Import link**. The companion opens a normal publisher tab, reads the recipe metadata, and returns an editable draft. It runs on desktop Edge and Chrome and is installed from the repository. The browser companion recognizes Allrecipes, Serious Eats, Food Network, The Kitchn, RecipeTin Eats, Food & Wine, Southern Living, and The Pioneer Woman. Fork It uses its existing server importer when the companion is unavailable or does not support the site.

The live companion check uses the local sign-in fixture and a temporary Chromium profile. Start the fixture and preview server, set `FORK_IT_COMPANION_HEADED=1`, then run `node scripts/verify-recipe-companion.mjs`.

## Deployment

GitHub Actions builds and checks the app before applying Supabase migrations, binding the Worker to PostgreSQL through Hyperdrive, and deploying. Configure `FORKITSUPABASEPASSWORD` and the account-scoped `CLOUDFLARE_API_TOKEN` as GitHub Actions secrets. The Cloudflare token needs Workers Scripts Edit and Hyperdrive Edit. The workflow targets only the Fork It project. [Deployment workflow](.github/workflows/fork-it.yml) · [Architecture](ARCHITECTURE.md)

Once the Worker URL exists, use it as the Site URL in Supabase Auth and allow its `/auth/confirm` callback. Test real account confirmation before inviting users. If the project's email provider limits recipients, configure an authorized free email provider or enroll test accounts through the Supabase dashboard. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [Supabase email provider](https://supabase.com/docs/guides/auth/auth-smtp)

For password recovery, allow the same site's exact `/auth/recovery` URL in Supabase Auth. Supabase's built-in mail sends to authorized project team addresses. Open those links in the browser that requested them so Fork It can verify the authorization code. To deliver to other accounts and open links across devices, configure custom SMTP and paste [the recovery template](supabase/templates/recovery.html) into the **Reset password** email template. Disable link tracking for recovery email so the one-time token in the URL fragment reaches the recovery screen. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Supabase SMTP restrictions](https://supabase.com/docs/guides/auth/auth-smtp)

For a local mail check, point a disposable Fork It instance at Supabase CLI Auth with email confirmations enabled and use its Mailpit inbox. Confirm a new sign-up and record its account and kitchen IDs. With the default recovery template, open the reset email in the requesting browser. With the Fork It template, open it in a separate browser profile. In both cases, verify that the old password fails, the new password returns to the same account and kitchen, and a second use of the link is rejected. Repeat delivery checks with authorized inboxes on the hosted project before inviting users. [Supabase local email testing](https://supabase.com/docs/guides/auth/passwords)

Instacart delivery links are optional. An approved `INSTACART_API_KEY` Worker secret turns the handoff on. Fork It sends the unchecked grocery items when requested and gives the shopper a link to review. Ordering takes place in Instacart. [Instacart Developer Platform](https://docs.instacart.com/developer_platform_api/get_started/api-keys)

Use the [iPhone installation guide](https://fork-it.sonofaforester.workers.dev/install) to add Fork It to your Home Screen. Open it from the Home Screen, sign in, and load your groceries while online. **Settings → Offline shopping** shows when the app and your kitchen are available offline. [Apple’s Safari guide](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27)

The [product requirements](PRD.md), [roadmap](ROADMAP.md), and [testing plan](TESTING.md) document the target behaviors and release gates.
