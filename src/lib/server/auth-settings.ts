import { env } from 'cloudflare:workers';

export async function googleEnabled(): Promise<boolean> {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return false;
  try {
    const response = await fetch(new URL('/auth/v1/settings', env.SUPABASE_URL), {
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(2_500)
    });
    if (!response.ok) return false;
    const settings: { external?: { google?: boolean } } = await response.json();
    return settings.external?.google === true;
  } catch {
    return false;
  }
}

export function supabaseAuthFetch(projectUrl: string): typeof fetch {
  const tokenUrl = new URL('/auth/v1/token', projectUrl);
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = new URL(input instanceof Request ? input.url : input);
    if (!response.ok || url.origin !== tokenUrl.origin || url.pathname !== tokenUrl.pathname) return response;
    const grant = url.searchParams.get('grant_type');
    if (grant !== 'pkce' && grant !== 'refresh_token') return response;
    const data = await response.json();
    delete data.provider_token;
    delete data.provider_refresh_token;
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return Response.json(data, { status: response.status, headers });
  };
}
