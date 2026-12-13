import { createServer } from 'node:http';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const users = [
  { id: 'a34cbbb5-ad7c-4240-83d8-7f10ccedc5ac', email: 'cook@example.test' },
  { id: '5fb077c8-2c61-4605-8db7-2c6e34328afd', email: 'other@example.test' },
  { id: '8573cc68-d18e-46ad-abe5-5e78f82c6314', email: 'planner@example.test' },
  { id: 'c10d6c40-cffd-4ecf-96d2-f36fe83c105c', email: 'recovery-desktop@example.test' },
  { id: 'cdaf4368-4aa1-43b7-946d-adf4dbe9c94d', email: 'recovery-iphone-webkit@example.test' },
  { id: '6999206b-1b6a-4c64-ab9d-f0b3b9728760', email: 'builtin-desktop@example.test' },
  { id: 'f8f54a8a-e414-4774-878b-27fdf0be5ad2', email: 'builtin-iphone-webkit@example.test' },
  { id: '79577dad-d7a4-4dbc-bb71-0bee92f4af25', email: 'csv-source@example.test' },
  { id: 'e147589c-16fa-4d44-9718-f1544977051e', email: 'csv-target@example.test' },
  { id: '8386cb2d-9d0c-44df-a3b8-5fba4c420315', email: 'nutrition-owner@example.test' },
  { id: 'a247f22a-e2fd-43d8-8e9e-b7c1de1d910e', email: 'nutrition-viewer@example.test' },
  { id: 'e9fd0d41-3287-46f6-94cc-bda8a1246f94', email: 'offline-planner@example.test' },
  { id: 'bb595680-8284-4b55-be18-149395003f2b', email: 'samples-desktop@example.test' },
  { id: '93247b98-143d-4ef9-9da0-bb0ee0e59601', email: 'samples-iphone-webkit@example.test' },
  { id: 'e5cdee04-f367-4b51-8e3a-f7bc2fda4628', email: 'bulk-desktop@example.test' },
  { id: 'd10d4a69-3d3e-41db-8887-b5fe83962f65', email: 'bulk-iphone-webkit@example.test' }
].map((user) => ({ ...user, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }));
const oauthCodes = new Map();
const recoveryLinks = new Map();
const recoveryCodes = new Map();
const updatedPasswords = new Map();
const recoveryTemplate = readFileSync(new URL('../../supabase/templates/recovery.html', import.meta.url), 'utf8');
const recoveryHref = recoveryTemplate.match(/href="([^"]+)"/)?.[1];
if (!recoveryHref) throw new Error('Recovery email template is missing its link.');

/** @param {import('node:http').IncomingMessage} request */
async function readJson(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return JSON.parse(body);
}

/** @param {(typeof users)[number]} user */
function issue(user) {
  /** @param {unknown} value */
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}`;
  const signature = createHmac('sha256', 'fork-it-local-test-only').update(content).digest('base64url');
  return { access_token: `${content}.${signature}`, token_type: 'bearer', refresh_token: `fixture-${user.id}`, expires_in: 3600, expires_at, user };
}

createServer(async (request, response) => {
  response.setHeader('content-type', 'application/json');
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  const path = url.pathname;
  if (path === '/auth/v1/settings') return response.end(JSON.stringify({ external: { google: true } }));
  if (path === '/test-mailbox') {
    const email = url.searchParams.get('email');
    const link = email?.startsWith('builtin-') ? recoveryCodes.get(email)?.link : recoveryLinks.get(email);
    return response.end(JSON.stringify(link ?? null));
  }
  if (path === '/auth/v1/recover' && request.method === 'POST') {
    const { email, code_challenge: challenge, code_challenge_method: method } = await readJson(request);
    const redirect = url.searchParams.get('redirect_to');
    if (redirect !== 'http://127.0.0.1:4173/auth/recovery' || method !== 's256' || !challenge || !users.some((user) => user.email === email)) {
      response.statusCode = 403;
      return response.end(JSON.stringify({ message: 'Email delivery failed' }));
    }
    if (recoveryLinks.has(email) || recoveryCodes.has(email)) {
      response.statusCode = 429;
      return response.end(JSON.stringify({ message: 'Try again later' }));
    }
    if (email.startsWith('builtin-')) {
      const code = randomUUID();
      recoveryCodes.set(email, { code, challenge, link: `${redirect}?code=${code}` });
    } else {
      recoveryLinks.set(email, recoveryHref.replace('{{ .SiteURL }}', new URL(redirect).origin).replace('{{ .TokenHash }}', randomUUID()));
    }
    return response.end('{}');
  }
  if (path === '/auth/v1/verify' && request.method === 'POST') {
    const { token_hash, type } = await readJson(request);
    for (const [email, link] of recoveryLinks) {
      if (type !== 'recovery' || new URLSearchParams(new URL(link).hash.slice(1)).get('token_hash') !== token_hash) continue;
      const user = users.find((entry) => entry.email === email);
      if (!user) break;
      recoveryLinks.delete(email);
      return response.end(JSON.stringify(issue(user)));
    }
    response.statusCode = 403;
    return response.end(JSON.stringify({ message: 'Expired or invalid link', code: 'otp_expired' }));
  }
  if (path === '/auth/v1/authorize' && url.searchParams.get('provider') === 'google') {
    const callback = url.searchParams.get('redirect_to');
    const challenge = url.searchParams.get('code_challenge');
    if (callback === 'http://127.0.0.1:4173/auth/confirm' && challenge && url.searchParams.get('code_challenge_method') === 's256') {
      const code = randomUUID();
      oauthCodes.set(code, challenge);
      response.setHeader('content-type', 'text/html; charset=utf-8');
      return response.end(`<!doctype html><html lang="en"><title>Google test provider</title>
        <h1>Google test provider</h1>
        <a href="${callback}?error=access_denied">Cancel Google sign-in</a>
        <a href="${callback}?code=invalid">Return an invalid code</a>
        <a href="${callback}?code=${code}">Continue as the test cook</a></html>`);
    }
  }
  if (path === '/auth/v1/token' && request.method === 'POST') {
    const { email, password, auth_code: code, code_verifier: verifier } = await readJson(request);
    if (url.searchParams.get('grant_type') === 'pkce' && typeof code === 'string' && typeof verifier === 'string') {
      const digest = createHash('sha256').update(verifier).digest('base64url');
      for (const [email, recovery] of recoveryCodes) {
        if (recovery.code !== code || recovery.challenge !== digest) continue;
        const user = users.find((entry) => entry.email === email);
        if (!user) break;
        recoveryCodes.delete(email);
        return response.end(JSON.stringify(issue(user)));
      }
      const challenge = oauthCodes.get(code);
      oauthCodes.delete(code);
      if (challenge === digest) {
        return response.end(JSON.stringify({ ...issue(users[0]), provider_token: 'fixture-google-access', provider_refresh_token: 'fixture-google-refresh' }));
      }
    }
    const user = users.find((entry) => entry.email === email);
    if (user && password === (updatedPasswords.get(user.id) ?? 'test-password')) return response.end(JSON.stringify(issue(user)));
  } else if (path === '/auth/v1/user') {
    const token = request.headers.authorization?.split(' ')[1];
    const content = token?.split('.').slice(0, 2).join('.');
    if (content && token?.split('.')[2] === createHmac('sha256', 'fork-it-local-test-only').update(content).digest('base64url')) {
      const { sub } = JSON.parse(Buffer.from(content.split('.')[1], 'base64url').toString());
      const user = users.find((entry) => entry.id === sub);
      if (user) {
        if (request.method === 'PUT') {
          const { password } = await readJson(request);
          updatedPasswords.set(user.id, password);
        }
        return response.end(JSON.stringify(user));
      }
    }
  } else if (path === '/auth/v1/logout') { response.statusCode = 204; return response.end(); }
  response.statusCode = 401;
  response.end(JSON.stringify({ message: 'Invalid test sign-in' }));
}).listen(54349, '127.0.0.1');
