export const signInReturnCookie = 'fork-it-signin-return';

export function signInReturn(join: unknown, share: unknown, result?: 'signed-in' | 'canceled' | 'failed'): string {
  const query = new URLSearchParams();
  if (typeof join === 'string' && /^[a-f0-9]{64}$/.test(join)) query.set('join', join);
  if (typeof share === 'string' && /^[a-f0-9]{64}$/.test(share)) query.set('share', share);
  if (result) query.set('auth_result', result);
  return query.size ? `/?${query}` : '/';
}

export function resumeSignIn(returnCookie: string | undefined, result: 'signed-in' | 'canceled' | 'failed') {
  const params = new URLSearchParams(returnCookie?.split('?')[1]);
  return signInReturn(params.get('join'), params.get('share'), result);
}
