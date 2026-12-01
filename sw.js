// Keeps lifeOS working offline: always try the network first, fall back to the last saved copy.
// The app's own files skip the browser's short-term cache, so updates show up as soon as they're online.
const CACHE = "lifeos-v2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("lifeos-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
));
// Lock-screen notifications from the lifeOS relay (Focus timer).
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "lifeOS", {
    body: d.body || "", tag: "lifeos-focus", renotify: true,
    icon: new URL("icon-180.png", self.registration.scope).href,
    data: { url: new URL(d.url || "./", self.registration.scope).href },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || self.registration.scope;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) { if ("focus" in w) { await w.focus(); if ("navigate" in w) return w.navigate(url); return; } }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const cacheable = url.origin === location.origin || url.host === "fonts.googleapis.com" || url.host === "fonts.gstatic.com";
  if (!cacheable) return;
  const own = url.origin === location.origin;
  e.respondWith(
    fetch(own ? new Request(req, { cache: "no-cache" }) : req)
      .then((res) => {
        if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
