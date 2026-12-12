import { randomBytes } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const project = 'ywgnjpzbgwsutuutgtuy';
const host = 'aws-2-us-east-1.pooler.supabase.com';
const directHost = `db.${project}.supabase.co`;
const role = 'fork_it_runtime';
const bindingName = 'fork-it-postgres';
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
const dbPassword = process.env.FORKITSUPABASEPASSWORD;

if (!account || !/^[a-f0-9]{32}$/i.test(account) || !token || !dbPassword || !process.env.GITHUB_ENV) {
  throw new Error('GitHub Actions requires a Cloudflare account ID, Cloudflare API token, and Fork It migration password.');
}

const migrationUrl = new URL(`postgresql://postgres.${project}@${host}:5432/postgres`);
// The URL password setter treats existing percent escapes as already encoded.
migrationUrl.password = encodeURIComponent(dbPassword);
migrationUrl.searchParams.set('sslmode', 'verify-full');
migrationUrl.searchParams.set('sslrootcert', fileURLToPath(new URL('./supabase-production-root.crt', import.meta.url)));
process.stdout.write(`::add-mask::${migrationUrl.href}\n`);
await appendFile(process.env.GITHUB_ENV, `FORK_IT_MIGRATION_URL=${migrationUrl.href}\n`);

async function cloudflare(method, body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/hyperdrive/configs`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(`Cloudflare Hyperdrive ${method} failed (${response.status}, ${result.errors?.map((item) => item.code).join(', ') || 'unknown error'}).`);
  return result.result;
}

if (process.argv[2] === 'bind') {
  const configurations = await cloudflare('GET');
  const existing = configurations.filter((entry) => entry.name === bindingName);
  if (existing.length > 1 || existing.some((entry) => entry.origin?.host !== directHost || entry.origin.user !== role || !entry.caching?.disabled)) {
    throw new Error('The existing Fork It Hyperdrive configuration does not match the expected dedicated database binding.');
  }
  const client = new pg.Client({ connectionString: migrationUrl.href, connectionTimeoutMillis: 8_000 });
  await client.connect();
  const password = existing.length ? null : randomBytes(32).toString('hex');
  try {
    await client.query('begin');
    const { rows: [login] } = await client.query('select rolcanlogin from pg_roles where rolname=$1', [role]);
    if (password) {
      // The generated password is hexadecimal, so interpolation here contains no SQL control characters.
      await client.query(`${login ? 'alter' : 'create'} role ${role} login password '${password}' nocreatedb nocreaterole`);
    } else if (!login?.rolcanlogin) throw new Error('The Fork It Hyperdrive binding exists but its database role is missing.');
    await client.query(`grant connect on database postgres to ${role};
      grant usage on schema fork_it to ${role};
      grant select, insert, update, delete on all tables in schema fork_it to ${role};
      grant usage on all sequences in schema fork_it to ${role};`);
    await client.query('commit');
  } catch (cause) {
    await client.query('rollback').catch(() => undefined);
    throw cause;
  } finally { await client.end(); }

  const binding = existing[0] ?? await cloudflare('POST', {
    name: bindingName, caching: { disabled: true }, origin_connection_limit: 5,
    origin: { database: 'postgres', host: directHost, port: 5432, scheme: 'postgres', user: role, password }
  });
  if (!/^[a-f0-9]{32}$/i.test(binding?.id ?? '')) throw new Error('Cloudflare did not return a valid Hyperdrive binding ID.');
  await appendFile(process.env.GITHUB_ENV, `FORK_IT_HYPERDRIVE_ID=${binding.id}\n`);
}
