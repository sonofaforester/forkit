import { createServer } from 'node:http';
import { createHash, createHmac, randomUUID } from 'node:crypto';

const users = [
  { id: 'a34cbbb5-ad7c-4240-83d8-7f10ccedc5ac', email: 'cook@example.test' },
  { id: '5fb077c8-2c61-4605-8db7-2c6e34328afd', email: 'other@example.test' },
  { id: '8573cc68-d18e-46ad-abe5-5e78f82c6314', email: 'planner@example.test' }
].map((user) => ({ ...user, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }));
const oauthCodes = new Map();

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
    let body = '';
    for await (const chunk of request) body += chunk;
    const { email, password, auth_code: code, code_verifier: verifier } = JSON.parse(body);
    if (url.searchParams.get('grant_type') === 'pkce' && typeof code === 'string' && typeof verifier === 'string') {
      const challenge = oauthCodes.get(code);
      oauthCodes.delete(code);
      if (challenge === createHash('sha256').update(verifier).digest('base64url')) {
        return response.end(JSON.stringify({ ...issue(users[0]), provider_token: 'fixture-google-access', provider_refresh_token: 'fixture-google-refresh' }));
      }
    }
    const user = users.find((entry) => entry.email === email);
    if (user && password === 'test-password') return response.end(JSON.stringify(issue(user)));
  } else if (path === '/auth/v1/user') {
    const token = request.headers.authorization?.split(' ')[1];
    const content = token?.split('.').slice(0, 2).join('.');
    if (content && token?.split('.')[2] === createHmac('sha256', 'fork-it-local-test-only').update(content).digest('base64url')) {
      const { sub } = JSON.parse(Buffer.from(content.split('.')[1], 'base64url').toString());
      const user = users.find((entry) => entry.id === sub);
      if (user) return response.end(JSON.stringify(user));
    }
  } else if (path === '/auth/v1/logout') { response.statusCode = 204; return response.end(); }
  response.statusCode = 401;
  response.end(JSON.stringify({ message: 'Invalid test sign-in' }));
}).listen(54349, '127.0.0.1');
