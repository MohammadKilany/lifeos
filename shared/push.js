/*
  Lock-screen notifications for lifeOS apps, through the lifeOS relay (see relay/src/index.js).
  Prayer notifications: the next 14 days of prayer times are calculated here on the phone and only the
  times + text are sent to the relay. Opening lifeOS tops the list up, so it never runs out while you use it.
  Needs shared/praytimes.js loaded first.
*/
(function (global) {
  const RELAY = "https://lifeos-relay.mkilany.workers.dev";
  const VAPID_PUBLIC = "BAWcHVsqykXg9Ux-SZOYOH1tc1SrU-UctvRHY_ZXUUfnLp68BGAlUrgqwOYiiFQusXfqXYqJp75bmLlBiobJvHU";
  const KEY = "lifeos.push", PRAYER_KEY = "prayer.v1", DAYS = 14;
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const keyBytes = (b64) => { b64 = b64.replace(/-/g, "+").replace(/_/g, "/"); while (b64.length % 4) b64 += "="; return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); };
  const post = (path, data) => fetch(RELAY + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), keepalive: true });

  /* Ask permission (must be called from a tap) and get this phone's push address. Returns true if ready. */
  async function enable() {
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      alert(standalone ? "This phone doesn't support notifications for web apps. It needs iOS 16.4 or newer." : "Open lifeOS from its icon on your home screen (not from Safari), then turn this on there.");
      return false;
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { alert("Notifications are blocked. You can allow them in iPhone Settings → Notifications → lifeOS."); return false; }
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) }));
      const cur = get(KEY) || {};
      put(KEY, { id: cur.id || crypto.randomUUID(), sub: sub.toJSON() });
      return true;
    } catch { alert("Couldn't turn on notifications. Check your connection and try again."); return false; }
  }

  /* Send the next 14 days of chosen prayers to the relay (or clear them when turned off). */
  async function syncPrayers() {
    const push = get(KEY), set = get(PRAYER_KEY) || {}, loc = global.LifePrayer && LifePrayer.savedLocation();
    if (!push?.id) return false;
    const on = set.notify && loc;
    const chosen = new Set(set.notifyList || ["fajr", "dhuhr", "asr", "maghrib", "isha"]);
    const items = [];
    if (on) {
      const now = new Date(), opts = { method: set.method || "MWL", asr: set.asr || "standard" };
      for (let i = 0; i < DAYS; i++) {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
        for (const p of LifePrayer.timesFor(day, loc, opts)) {
          if (p.notPrayer || !chosen.has(p.key) || p.at <= now) continue;
          items.push({ at: p.at.getTime(), title: `${p.en} · ${p.ar}`, body: `It's time for ${p.en} (${LifePrayer.timeStr(p.at)}).` });
        }
      }
    }
    try {
      const res = await post("/prayers", { id: push.id, sub: push.sub, items });
      if (!res.ok) return false;
      set.syncedAt = Date.now(); put(PRAYER_KEY, set);
      return true;
    } catch { return false; }
  }
  /* Replace a whole list of scheduled notifications of one kind (e.g. "homework"); empty list = none. */
  async function syncList(kind, items) {
    const push = get(KEY); if (!push?.id) return false;
    try { return (await post("/" + kind, { id: push.id, sub: push.sub, items })).ok; } catch { return false; }
  }
  /* Called when lifeOS opens: top up the schedule at most every 6 hours. */
  function topUp() {
    const set = get(PRAYER_KEY) || {};
    if (set.notify && Date.now() - (set.syncedAt || 0) > 6 * 3600 * 1000) syncPrayers();
  }

  global.LifePush = { enable, syncPrayers, syncList, topUp };
})(window);
