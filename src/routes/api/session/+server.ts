import { env } from 'cloudflare:workers';
import { googleEnabled } from '$lib/server/auth-settings';
import { geminiScanAvailable } from '$lib/server/recipe-scan-access';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const credentials = z.object({ email: z.email(), password: z.string().min(8).max(128), action: z.enum(['signin', 'signup']) });

export const GET: RequestHandler = async ({ locals, request }) => {
  const user = await locals.getVerifiedUser();
  return json({ configured: !!locals.supabase, accountId: user?.id ?? null, email: user?.email ?? null,
    googleAvailable: !user && !!locals.supabase && await googleEnabled(), deliveryAvailable: !!env.INSTACART_API_KEY,
    geminiScanAvailable: !!user && geminiScanAvailable(request, env.GEMINI_API_KEY) });
};

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  if (!locals.supabase) error(503, 'Sign-in has not been configured.');
  const input = credentials.safeParse(await request.json().catch(() => null));
  if (!input.success) error(400, 'Enter an email and a password with at least 8 characters.');
  const { email, password, action } = input.data;
  const result = action === 'signin'
    ? await locals.supabase.auth.signInWithPassword({ email, password })
    : await locals.supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${url.origin}/auth/confirm` } });
  if (result.error) error(400, result.error.message);
  return json({ accountId: result.data.session?.user.id ?? null, email: result.data.session?.user.email ?? null });
};

export const DELETE: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const result = await locals.supabase?.auth.signOut({ scope: 'local' });
  if (result?.error) error(502, 'Could not sign out. Try again.');
  return json({ accountId: null });
};
