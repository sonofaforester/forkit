import { signInReturn, signInReturnCookie } from '$lib/domain/auth-return';
import { googleEnabled } from '$lib/server/auth-settings';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies, locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'This request must come from Fork It.');
  const input = z.object({ join: z.string().max(64).optional(), share: z.string().max(64).optional() }).safeParse(await request.json().catch(() => null));
  if (!input.success) return json({ message: 'The sign-in request was invalid.' }, { status: 400 });
  if (!locals.supabase || !await googleEnabled()) return json({ message: 'Google sign-in is currently unavailable.' }, { status: 503 });

  const { data, error: signInError } = await locals.supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: new URL('/auth/confirm', url).href }
  });
  if (signInError || !data.url) return json({ message: 'Google sign-in could not be started. Try again.' }, { status: 502 });
  cookies.set(signInReturnCookie, signInReturn(input.data.join, input.data.share), {
    path: '/auth/confirm', sameSite: 'lax', httpOnly: true, secure: url.protocol === 'https:', maxAge: 600
  });
  return json({ url: data.url });
};
