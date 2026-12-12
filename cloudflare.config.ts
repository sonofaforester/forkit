import { bindings, defineConfig } from '@cloudflare/config';

const hyperdriveId = process.env.FORK_IT_HYPERDRIVE_ID;
const publishableKey = 'sb_publishable_8sGNf3jikgi0sLeVd6D4NA_pcqXrsuc';
const authFixture = process.env.FORK_IT_AUTH_FIXTURE === '1';

if (authFixture && hyperdriveId) throw new Error('The auth fixture cannot be combined with a hosted database.');

export default defineConfig({
  worker: {
    name: 'fork-it',
    compatibilityDate: '2026-12-11',
    compatibilityFlags: ['nodejs_compat'],
    env: {
      SUPABASE_URL: bindings.text(authFixture ? 'http://127.0.0.1:54349' : 'https://ywgnjpzbgwsutuutgtuy.supabase.co'),
      ...(hyperdriveId ? { HYPERDRIVE: bindings.hyperdrive({ id: hyperdriveId }) } : {}),
      ...(authFixture ? { DATABASE_URL: bindings.text('postgresql://postgres:fork_it_test@127.0.0.1:55432/fork_it_test') } : {}),
      SUPABASE_PUBLISHABLE_KEY: bindings.text(authFixture ? 'local-test-key' : publishableKey)
    }
  }
});
