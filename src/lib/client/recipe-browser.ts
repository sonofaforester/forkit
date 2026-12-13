type CompanionResult = { supported?: boolean; data?: string; error?: string };

function callCompanion(action: 'supports' | 'capture', url: string, timeout: number): Promise<CompanionResult | undefined> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    function finish(result?: CompanionResult) {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      resolve(result);
    }
    function receive(event: MessageEvent) {
      if (event.source === window && event.origin === location.origin
        && event.data?.channel === 'fork-it:recipe-response' && event.data.id === id) finish(event.data.result);
    }
    const timer = window.setTimeout(finish, timeout);
    window.addEventListener('message', receive);
    window.postMessage({ channel: 'fork-it:recipe-request', id, action, url }, location.origin);
  });
}

export async function readRecipeInBrowser(url: string): Promise<string | undefined> {
  const support = await callCompanion('supports', url, 500);
  if (!support?.supported) return undefined;
  const clip = await callCompanion('capture', url, 22000);
  if (clip?.error) throw new Error(clip.error);
  if (typeof clip?.data !== 'string' || clip.data.length > 1_750_000) {
    throw new Error('The recipe companion did not return a readable recipe.');
  }
  return clip.data;
}
