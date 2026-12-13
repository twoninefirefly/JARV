// Offline shell for the installed app. Hashed build assets are cached forever;
// the page itself is always fetched fresh so updates arrive immediately.
// Nothing under /_matrix is ever cached: messages and keys never touch this cache.
const CACHE = 'kimbo-shell-v1';
// The cover texts for notifications live in their own cache and must survive
// an update of the shell.
const KEEP = [CACHE, 'kimbo-cover-v1'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/_matrix')) return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('/'))),
  );
});

// ---- notifications while the app is closed ---------------------------------
//
// The server sends only the chat's address and the message's id, and the push
// service cannot read even that: the payload is encrypted with keys only this
// browser holds. What is shown here is the cover text the app wrote into the
// cache below. No name, no content, nothing that says this is a messenger.

const COVER_CACHE = 'kimbo-cover-v1';
const COVER_URL = '/__kimbo-cover';

async function covers() {
  try {
    const cache = await caches.open(COVER_CACHE);
    const hit = await cache.match(COVER_URL);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

/** The same number the open app uses, so a chat keeps one notification. */
function tagFor(roomId) {
  let h = 0;
  for (let i = 0; i < roomId.length; i++) h = (h * 31 + roomId.charCodeAt(i)) >>> 0;
  return h;
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      // With the app in front, it shows its own notification; two would be odd.
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (open.some((c) => c.visibilityState === 'visible')) return;

      const file = await covers();
      if (!file) return; // switched off, or wiped: say nothing at all

      let roomId = '';
      try {
        const data = event.data ? event.data.json() : null;
        roomId = (data && (data.room_id || (data.notification && data.notification.room_id))) || '';
      } catch {
        /* a push without readable data still deserves the cover text */
      }

      const own = (roomId && file.perChat && file.perChat[String(tagFor(roomId))]) || {};
      if (own.muted || (own.mutedUntil || 0) > Date.now()) return;
      const title = (own.title && own.title.trim()) || file.title || 'Erinnerung';
      const body = (own.body && own.body.trim()) || file.body || '';
      await self.registration.showNotification(title, {
        body,
        tag: roomId ? `n${tagFor(roomId)}` : 'n',
        // The icon of whichever disguise is in use, written down with the texts.
        icon: file.icon || '/skins/kimbo/icon-192.png',
        badge: file.icon || '/skins/kimbo/icon-192.png',
        data: { roomId },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const roomId = (event.notification.data && event.notification.data.roomId) || '';
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const first = open[0];
      if (first) {
        await first.focus();
        if (roomId) first.postMessage({ kimbo: 'open', roomId });
        return;
      }
      await self.clients.openWindow('/');
    })(),
  );
});
