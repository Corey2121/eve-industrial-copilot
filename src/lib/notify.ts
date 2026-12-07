// Browser notifications for alerts. Delivered once per alert key (remembered in localStorage).
// Note: a web page can only notify while it is open (a background tab is fine). Closing the tab
// stops alerts — true push would need a server, which this static app deliberately doesn't have.

import type { Alert } from '../engine/alerts';

const KEY = 'eic_notified';
const KEEP_MS = 14 * 86400e3;

function load(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>; } catch { return {}; }
}
function save(m: Record<string, number>) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* ignore */ }
}

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;
export const notificationPermission = (): NotificationPermission | 'unsupported' =>
  notificationsSupported() ? Notification.permission : 'unsupported';

export async function requestNotifications(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.requestPermission();
}

async function show(a: Alert) {
  const opts: NotificationOptions = { body: a.body, tag: a.key, icon: `${import.meta.env.BASE_URL}icon-192.png`, data: { tab: a.tab } };
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  if (reg) await reg.showNotification(a.title, opts);
  else new Notification(a.title, opts);
}

/**
 * Show alerts not shown before. Watchlist alerts re-arm once their condition clears, so a
 * price that dips, recovers and dips again notifies twice. Returns the alerts delivered.
 */
export async function deliver(alerts: Alert[], enabled: boolean): Promise<Alert[]> {
  let firstRun = false;
  try { firstRun = localStorage.getItem(KEY) == null; } catch { /* ignore */ }
  if (firstRun) { primeSeen(alerts); return []; }
  const seen = load();
  const now = Date.now();
  const active = new Set(alerts.map((a) => a.key));
  for (const k of Object.keys(seen)) {
    if (now - seen[k] > KEEP_MS || (k.startsWith('watch:') && !active.has(k))) delete seen[k];
  }
  const fresh = alerts.filter((a) => !seen[a.key]);
  fresh.forEach((a) => (seen[a.key] = now));
  save(seen);
  if (enabled && notificationPermission() === 'granted') {
    for (const a of fresh) { try { await show(a); } catch { /* ignore */ } }
  }
  return fresh;
}

/** First run: mark everything already true as seen so enabling alerts doesn't flood you. */
export function primeSeen(alerts: Alert[]) {
  const seen = load();
  alerts.forEach((a) => (seen[a.key] ??= Date.now()));
  save(seen);
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}
