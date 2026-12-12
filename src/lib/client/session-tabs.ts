const key = 'fork-it-session-change';

function storedStamp() {
  try { return localStorage.getItem(key) ?? undefined; }
  catch { return undefined; }
}

export function watchSessionTabs(onChange: () => void) {
  let seen = storedStamp() ?? '';
  let channel: BroadcastChannel | undefined;
  try { if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(key); }
  catch { /* Storage events can still notify other tabs. */ }

  const receive = (stamp: unknown) => {
    if (typeof stamp !== 'string' || stamp === seen || stamp !== (storedStamp() ?? stamp)) return;
    seen = stamp;
    onChange();
  };
  const onMessage = (event: MessageEvent) => receive(event.data);
  const onStorage = (event: StorageEvent) => { if (event.key === key) receive(event.newValue); };
  channel?.addEventListener('message', onMessage);
  window.addEventListener('storage', onStorage);

  return {
    current: () => storedStamp() ?? seen,
    changed() {
      seen = crypto.randomUUID();
      try { localStorage.setItem(key, seen); } catch { /* The broadcast may still be available. */ }
      channel?.postMessage(seen);
    },
    close() {
      channel?.close();
      window.removeEventListener('storage', onStorage);
    }
  };
}
