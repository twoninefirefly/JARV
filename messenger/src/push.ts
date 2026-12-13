// Mitteilungen, auch wenn die App zu ist.
//
// How it works, and what it costs in privacy:
//
// The server tells a push service (Google's, Apple's or Mozilla's, whichever
// the browser uses) that something arrived. That service wakes this app's
// background helper, which then shows the cover text. The payload the push
// service carries is encrypted with keys only this browser holds, and the
// server puts nothing in it but the chat's address and the message's id —
// never a name and never a word of the message.
//
// What the push service does learn: that this device was woken, and when. That
// cannot be avoided; it is how every phone does notifications. The switch for
// this is off until it is turned on, and the page says so.
//
// The background helper cannot open the locked vault, so the cover texts it
// shows are written next to it unencrypted. Chats are named by a number
// derived from their address, not the address itself.

import type { MatrixClient } from 'matrix-js-sdk';

/** This app, as the server knows it when it sends a push. */
const APP_ID = 'de.kimbo.web';
const COVER_CACHE = 'kimbo-cover-v1';
const COVER_URL = '/__kimbo-cover';

export type Cover = { title: string; body: string };
export type CoverFile = {
  title: string;
  body: string;
  /** The icon of the disguise in use, so a notification never shows the wrong app. */
  icon: string;
  /** Per chat, keyed by the same number the open app uses to group notifications. */
  perChat: Record<string, { title?: string; body?: string; muted?: boolean; mutedUntil?: number }>;
};

/** Groups notifications per chat without writing the chat's address down. */
export function tagFor(roomId: string): number {
  let h = 0;
  for (let i = 0; i < roomId.length; i++) h = (h * 31 + roomId.charCodeAt(i)) >>> 0;
  return h;
}

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/**
 * What the server publishes next to the app: its public push key, and where
 * its push gateway listens. The gateway address is only ever used by the chat
 * server itself, never by this browser, so it may well be one inside the
 * machine that nobody outside can reach.
 */
async function serverPush(): Promise<{ key: Uint8Array; gateway: string } | null> {
  try {
    const res = await fetch('/push.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    const { key, gateway } = (await res.json()) as { key?: string; gateway?: string };
    if (!key) return null;
    return { key: fromBase64Url(key), gateway: gateway || `${window.location.origin}/_matrix/push/v1/notify` };
  } catch {
    return null;
  }
}

function fromBase64Url(s: string): Uint8Array {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob(pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function toBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Whether this device is registered for pushes right now. */
export async function pushActive(): Promise<boolean> {
  if (!pushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return Boolean(await reg?.pushManager.getSubscription());
  } catch {
    return false;
  }
}

/**
 * Write the cover texts where the background helper can read them. Called
 * whenever they change, and whenever pushes are switched on.
 */
export async function writeCovers(file: CoverFile): Promise<void> {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(COVER_CACHE);
    await cache.put(COVER_URL, new Response(JSON.stringify(file), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    /* no storage, e.g. the preview */
  }
}

async function dropCovers(): Promise<void> {
  if (!('caches' in window)) return;
  try {
    await caches.delete(COVER_CACHE);
  } catch {
    /* nothing to drop */
  }
}

/**
 * Register this device for pushes. Returns a short reason when it cannot be
 * done, so the settings can say what is missing instead of failing silently.
 */
export async function enablePush(client: MatrixClient, covers: CoverFile): Promise<'ok' | 'unsupported' | 'denied' | 'no-server' | 'failed'> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') return 'denied';
  const server = await serverPush();
  if (!server) return 'no-server';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: server.key as BufferSource }));
    const p256dh = toBase64Url(sub.getKey('p256dh'));
    const auth = toBase64Url(sub.getKey('auth'));
    if (!p256dh || !auth) return 'failed';
    await writeCovers(covers);
    await client.setPusher({
      kind: 'http',
      app_id: APP_ID,
      pushkey: p256dh,
      app_display_name: 'Kimbo',
      device_display_name: 'Dieses Gerät',
      lang: 'de',
      append: false,
      data: {
        url: server.gateway,
        endpoint: sub.endpoint,
        auth,
        // The server sends the chat's address and the message's id, nothing else.
        format: 'event_id_only',
        events_only: true,
        default_payload: {},
      },
    } as never);
    return 'ok';
  } catch (e) {
    console.warn('push konnte nicht eingeschaltet werden', e);
    return 'failed';
  }
}

/** Unregister this device: the server stops sending, the browser stops listening. */
export async function disablePush(client: MatrixClient | null): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      const p256dh = toBase64Url(sub.getKey('p256dh'));
      if (client && p256dh) {
        await client
          .setPusher({ kind: null, app_id: APP_ID, pushkey: p256dh, app_display_name: 'Kimbo', device_display_name: 'Dieses Gerät', lang: 'de', data: {} } as never)
          .catch(() => {});
      }
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    /* nothing registered */
  }
  await dropCovers();
}
