import { createServerClient } from '@supabase/ssr';
import type { Handle } from '@sveltejs/kit/hooks';

export const handle: Handle = async ({ event, resolve }) => {
  const url = event.platform?.env.SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = event.platform?.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY;
  const client = url && key ? createServerClient(url, key, {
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
  if (event.url.pathname.startsWith('/api/')) response.headers.set('Cache-Control', 'private, no-store');
  return response;
};
