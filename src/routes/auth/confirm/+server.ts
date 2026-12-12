import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
  const code = url.searchParams.get('code');
  const token = url.searchParams.get('token_hash');
  if (code) await locals.supabase?.auth.exchangeCodeForSession(code);
  else if (token) await locals.supabase?.auth.verifyOtp({ token_hash: token, type: 'email' });
  redirect(303, '/');
};
