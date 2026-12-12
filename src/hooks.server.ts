import { createServerClient } from '@supabase/ssr';
import { building } from '$app/env';
import type { Handle } from '@sveltejs/kit/hooks';
import { env } from 'cloudflare:workers';
import { supabaseAuthFetch } from '$lib/server/auth-settings';

export const handle: Handle = async ({ event, resolve }) => {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = building ? {} : env;
  const client = url && key ? createServerClient(url, key, {
    global: { fetch: supabaseAuthFetch(url) },
    cookies: {
      getAll: () => event.cookies.getAll(),
      setAll: (cookies) => {
        for (const { name, value, options } of cookies) event.cookies.set(name, value, { ...options, path: '/', httpOnly: true, secure: event.url.protocol === 'https:' });
      }
    }
  }) : null;

  event.locals.supabase = client;
  let verified: ReturnType<App.Locals['getVerifiedUser']> | undefined;
  event.locals.getVerifiedUser = () => verified ??= (async () => {
    if (!client) return null;
    const { data: { user } } = await client.auth.getUser();
    return user;
  })();

  const response = await resolve(event);
  if (/^\/(api|auth)\//.test(event.url.pathname)) response.headers.set('Cache-Control', 'private, no-store');
  if (event.url.pathname.startsWith('/grocery-share/')) {
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
};
