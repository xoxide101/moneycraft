// Cross-tab coordination. Every local write announces on one channel so another
// tab repaints instead of showing a stale page; nothing but a timestamp travels.

const CHANNEL_NAME = 'moneycraft';

let channel = null;

function getChannel() {
  if (channel) return channel;
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

/** Tell other tabs that the local data changed. Safe to call anywhere. */
export function announceChange() {
  try {
    getChannel()?.postMessage({ type: 'changed', at: Date.now() });
  } catch {
    /* channel closed or unsupported: each tab still works on its own */
  }
}

/** Run `handler` when another tab writes. Returns an unsubscribe function. */
export function onOtherTabChange(handler) {
  const bus = getChannel();
  if (!bus) return () => {};
  const listener = (event) => {
    if (event.data?.type === 'changed') handler(event.data);
  };
  bus.addEventListener('message', listener);
  return () => bus.removeEventListener('message', listener);
}
