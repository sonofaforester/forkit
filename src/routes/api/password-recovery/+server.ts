import { env } from 'cloudflare:workers';
import { createHash, randomBytes } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const verifierCookie = 'fork-it-recovery-verifier';
const verifierPath = '/api/password-recovery';
const proof = z.string().min(20).max(256).regex(/^[a-zA-Z0-9_-]+$/);
const sessionTokens = z.object({ access_token: z.string(), refresh_token: z.string() });
const recoveryRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('request'), email: z.string().trim().max(254).pipe(z.email()) }),
  z.object({
    action: z.literal('reset'),
    proofType: z.enum(['token', 'code']),
    proof,
    password: z.string().min(8).max(128)
  })
]);

type Project = { url: string; key: string };

function authPost(project: Project, path: string, body: object) {
  return fetch(new URL(`/auth/v1/${path}`, project.url), {
    method: 'POST',
    headers: { apikey: project.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
    redirect: 'manual'
  }).catch(() => null);
}

async function redeemCode(project: Project, code: string, verifier: string | undefined) {
  if (!verifier) error(410, 'Open this reset link in the browser that requested it, or request a new link here.');
  const response = await authPost(project, 'token?grant_type=pkce', { auth_code: code, code_verifier: verifier });
  if (!response || response.status >= 500) error(502, 'Password recovery is unavailable. Try again.');
  const tokens = sessionTokens.safeParse(response.ok ? await response.json().catch(() => null) : null);
  if (!tokens.success) error(410, 'This reset link has expired, was already used, or is invalid.');
  return tokens.data;
}

export const POST: RequestHandler = async ({ cookies, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const { SUPABASE_URL: projectUrl, SUPABASE_PUBLISHABLE_KEY: key } = env;
  if (!projectUrl || !key) error(503, 'Password recovery is unavailable.');
  const project = { url: projectUrl, key };
  const input = recoveryRequest.safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Check the email address or password and try again.');

  if (input.data.action === 'request') {
    // Keep the browser verifier stable if Supabase throttles a repeat request.
    const verifier = cookies.get(verifierCookie) ?? randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(verifier).digest('base64url');
    const redirect = new URL('/auth/recovery', url).href;
    const params = new URLSearchParams({ redirect_to: redirect });
    await authPost(project, `recover?${params}`, { email: input.data.email, code_challenge: codeChallenge, code_challenge_method: 's256' });
    cookies.set(verifierCookie, verifier, {
      path: verifierPath, maxAge: 3600, sameSite: 'lax', httpOnly: true, secure: url.protocol === 'https:'
    });
    return json({ accepted: true });
  }

  // Use only a session established by recovery proof. Keep it separate from any
  // existing app session and in memory for the duration of this request.
  const { auth } = createClient(project.url, project.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const { proofType, proof: value, password } = input.data;
  const recovery = proofType === 'token'
    ? await auth.verifyOtp({ token_hash: value, type: 'recovery' })
    : await auth.setSession(await redeemCode(project, value, cookies.get(verifierCookie)));
  if (recovery.error || !recovery.data.session) error(410, 'This reset link has expired, was already used, or is invalid.');
  if (proofType === 'code') cookies.delete(verifierCookie, { path: verifierPath });
  const updated = await auth.updateUser({ password });
  await auth.signOut({ scope: 'local' }).catch(() => undefined);
  if (updated.error) error(422, 'The password could not be set. Request a new link and try a different password.');
  return json({ updated: true });
};
