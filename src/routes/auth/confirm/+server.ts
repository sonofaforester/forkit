import { resumeSignIn, signInReturnCookie } from '$lib/domain/auth-return';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ cookies, locals, url }) => {
  const returnCookie = cookies.get(signInReturnCookie);
  if (returnCookie) cookies.delete(signInReturnCookie, { path: '/auth/confirm' });
  const providerError = url.searchParams.get('error');
  if (providerError) redirect(303, resumeSignIn(returnCookie, providerError === 'access_denied' ? 'canceled' : 'failed'));
  const code = url.searchParams.get('code');
  const token = url.searchParams.get('token_hash');
  const result = code ? await locals.supabase?.auth.exchangeCodeForSession(code)
    : token ? await locals.supabase?.auth.verifyOtp({ token_hash: token, type: 'email' }) : undefined;
  const state = result?.data.session && !result.error ? 'signed-in' : 'failed';
  redirect(303, resumeSignIn(returnCookie, state));
};
