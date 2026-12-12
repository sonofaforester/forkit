# Fork It

**Why subscribe when you can build it?**

Fork It is a recipe book, meal planner, and grocery list with an installable iPhone experience. The app runs on Cloudflare Workers and stores account data in Supabase PostgreSQL.

## Development

Install dependencies with `npm ci`. Put local Worker settings in `.dev.vars` using [.env.example](.env.example) as a reference. Use a local Supabase project or another authorized test project. Apply the SQL files in `supabase/migrations` in order before signing in.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the development app |
| `npm run check` | Check Svelte and TypeScript |
| `npm test` | Run domain tests |
| `npm run build` | Build the Worker, browser app, and service worker |
| `npm run test:browser` | Run desktop Chromium and iPhone-sized WebKit tests |

The browser suite targets a disposable PostgreSQL database named `fork_it_test` on localhost port `55432` with user `postgres` and password `fork_it_test`. Apply all migrations, install Playwright browsers with `npx playwright install chromium webkit`, then build with `FORK_IT_AUTH_FIXTURE=1` before running the suite. The fixture is a local Supabase Auth stand-in. The deployment workflow builds separately with the hosted Auth configuration.

## Deployment

GitHub Actions builds and checks the app before applying Supabase migrations, binding the Worker to PostgreSQL through Hyperdrive, and deploying. Configure `FORKITSUPABASEPASSWORD` and the account-scoped `CLOUDFLARE_API_TOKEN` as GitHub Actions secrets. The Cloudflare token needs Workers Scripts Edit and Hyperdrive Edit. The workflow targets only the Fork It project. [Deployment workflow](.github/workflows/fork-it.yml) · [Architecture](ARCHITECTURE.md)

To install the deployed PWA on iPhone, open the app in Safari and choose **Share → Add to Home Screen**. Sign in from the installed app and load a grocery list while online before using it offline. [Apple's installation guide](https://support.apple.com/en-ie/guide/iphone/iphea86e5236/27/ios/27)

The [product requirements](PRD.md), [roadmap](ROADMAP.md), and [testing plan](TESTING.md) document the target behaviors and release gates.
