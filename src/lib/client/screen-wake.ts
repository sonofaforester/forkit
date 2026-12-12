export function keepScreenAwake(onStatus?: (awake: boolean | undefined) => void) {
  const wakeLock = navigator.wakeLock;
  if (!wakeLock) return;
  let watching = true;
  let pending = false;
  let lock: WakeLockSentinel | undefined;

  function release() {
    const held = lock;
    lock = undefined;
    if (held && !held.released) void held.release().catch(() => {});
  }

  async function update() {
    if (document.visibilityState !== 'visible') {
      release();
      onStatus?.(undefined);
      return;
    }
    if (pending || (lock && !lock.released)) return;
    pending = true;
    onStatus?.(undefined);
    try {
      const acquired = await wakeLock.request('screen');
      if (!watching || document.visibilityState !== 'visible') {
        await acquired.release();
        return;
      }
      lock = acquired;
      acquired.addEventListener('release', () => {
        if (lock !== acquired) return;
        lock = undefined;
        onStatus?.(false);
      }, { once: true });
      onStatus?.(!acquired.released);
    } catch {
      if (watching && document.visibilityState === 'visible') onStatus?.(false);
    } finally {
      pending = false;
    }
  }

  document.addEventListener('visibilitychange', update);
  void update();
  return () => {
    watching = false;
    document.removeEventListener('visibilitychange', update);
    release();
  };
}
