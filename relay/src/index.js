/*
  lifeOS notification relay (Cloudflare Worker).

  lifeOS apps tell this relay when to send a notification. A small Durable Object per phone (and per
  kind: Focus timer or prayer times) keeps the list and wakes up with an "alarm" to send each one
  as a Web Push notification. It stores only the phone's push address and the notification times
  and text — never the phone's location (prayer times are calculated on the phone).

  POST /schedule  { id, sub, at, title, body }   → Focus: (re)schedule the timer notification
  POST /cancel    { id }                          → Focus: cancel it (paused, reset, or finished in the app)
  POST /prayers   { id, sub, items: [{ at, title, body }] }  → replace the upcoming prayer notifications
  POST /homework  { id, sub, items: [{ at, title, body }] }  → replace the upcoming homework reminders
                                                                 (empty list = turn them off)
  POST /transcribe  (body: WAV audio, ≤ 8 MB)   → { text }  speech-to-text with Cloudflare's Whisper, for the
                                                  recitation test. Audio is processed and not stored.
*/

import { DurableObject } from "cloudflare:workers";

const ALLOWED_ORIGINS = ["https://mohammadkilany.github.io", "http://localhost:8765", "http://localhost:8766"];
const MAX_TIMER_MS = 4 * 60 * 60 * 1000;          // Focus timers longer than 4 hours are refused
const MAX_PRAYER_MS = 20 * 24 * 60 * 60 * 1000;   // prayer notifications up to 20 days ahead
const MAX_PRAYER_ITEMS = 120;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

    if (request.method === "POST" && url.pathname === "/transcribe") {
      if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "forbidden" });
      const buf = await request.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > 8 * 1024 * 1024) return reply(400, { error: "audio missing or too large" });
      const started = Date.now();
      try {
        const out = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: toBase64(buf), language: "ar", task: "transcribe" });
        return reply(200, { text: out.text || "", ms: Date.now() - started });
      } catch (err) { return reply(502, { error: String(err).slice(0, 200) }); }
    }
    if (request.method !== "POST" || !["/schedule", "/cancel", "/prayers", "/homework"].includes(url.pathname)) return reply(404, { error: "not found" });
    let body;
    try { body = await request.json(); } catch { return reply(400, { error: "bad json" }); }
    if (typeof body.id !== "string" || !/^[a-z0-9-]{8,64}$/i.test(body.id)) return reply(400, { error: "bad id" });

    const LISTS = { "/prayers": { prefix: "p", url: "./apps/prayer/" }, "/homework": { prefix: "h", url: "./apps/hifz/" } };
    const list = LISTS[url.pathname], kind = list ? "list" : "focus";
    const stub = env.TIMERS.get(env.TIMERS.idFromName(list ? `${list.prefix}:${body.id}` : body.id));
    if (url.pathname === "/cancel") { await stub.cancel(); return reply(200, { ok: true }); }

    const sub = body.sub;
    if (!sub || typeof sub.endpoint !== "string" || !sub.keys?.p256dh || !sub.keys?.auth) return reply(400, { error: "bad subscription" });
    if (!/^https:\/\//.test(sub.endpoint)) return reply(400, { error: "bad endpoint" });
    const clean = (x, url) => ({ at: x.at, title: String(x.title || "lifeOS").slice(0, 80), body: String(x.body || "").slice(0, 200), url });
    const now = Date.now();

    if (kind === "focus") {
      if (typeof body.at !== "number" || body.at < now - 5000 || body.at > now + MAX_TIMER_MS) return reply(400, { error: "bad time" });
      await stub.schedule(sub, [clean(body, "./apps/focus/")]);
      return reply(200, { ok: true });
    }
    if (!Array.isArray(body.items) || body.items.length > MAX_PRAYER_ITEMS) return reply(400, { error: "bad items" });
    const items = body.items.filter((x) => typeof x.at === "number" && x.at > now && x.at < now + MAX_PRAYER_MS).map((x) => clean(x, list.url));
    if (!items.length) await stub.cancel(); else await stub.schedule(sub, items);
    return reply(200, { ok: true, scheduled: items.length });
  },
};

/* Holds one phone's upcoming notifications (sorted) and sends each when its alarm fires. */
export class Timer extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.ctx = ctx; this.env = env; }
  async schedule(sub, jobs) {
    jobs.sort((a, b) => a.at - b.at);
    await this.ctx.storage.put({ sub, jobs });
    await this.ctx.storage.delete("job"); // older single-notification format
    await this.ctx.storage.setAlarm(Math.max(jobs[0].at, Date.now()));
  }
  async cancel() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.delete(["sub", "jobs", "job"]);
  }
  async alarm() {
    let sub = await this.ctx.storage.get("sub"), jobs = (await this.ctx.storage.get("jobs")) || [];
    const legacy = await this.ctx.storage.get("job");
    if (legacy) { sub = legacy.sub; jobs.push({ at: legacy.at, title: legacy.title, body: legacy.body, url: "./apps/focus/" }); await this.ctx.storage.delete("job"); }
    const now = Date.now();
    const due = jobs.filter((j) => j.at <= now + 1000), rest = jobs.filter((j) => j.at > now + 1000);
    // Only send the most recent due one (if the phone was unreachable, don't flood it with old prayers).
    const send = due.filter((j) => now - j.at < 30 * 60 * 1000).slice(-1);
    for (const j of send) {
      try {
        const res = await sendPush(sub, JSON.stringify({ title: j.title, body: j.body, url: j.url }), this.env);
        if (res.status === 404 || res.status === 410) { await this.cancel(); return; } // phone unsubscribed
        if (!res.ok) console.log("push failed", res.status, await res.text());
      } catch (err) {
        console.log("push error", String(err)); // bad keys or unreachable endpoint: skip it
      }
    }
    if (rest.length) { await this.ctx.storage.put("jobs", rest); await this.ctx.storage.setAlarm(rest[0].at); }
    else await this.ctx.storage.delete(["sub", "jobs"]);
  }
}

function toBase64(buf) {
  const bytes = new Uint8Array(buf); let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/* ---------------- Web Push (RFC 8291 encryption + RFC 8292 VAPID) ---------------- */
const enc = new TextEncoder();
const b64u = {
  enc(buf) { let s = ""; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
  dec(str) { str = str.replace(/-/g, "+").replace(/_/g, "/"); while (str.length % 4) str += "="; return Uint8Array.from(atob(str), (c) => c.charCodeAt(0)); },
};
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

async function encryptPayload(sub, plaintext) {
  const uaPublic = b64u.dec(sub.keys.p256dh), auth = b64u.dec(sub.keys.auth);
  const local = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(enc.encode(plaintext), new Uint8Array([2]))));
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65; header.set(asPublic, 21);
  return concat(header, cipher);
}

async function vapidAuth(endpoint, env) {
  const aud = new URL(endpoint).origin;
  const head = b64u.enc(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u.enc(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT })));
  const key = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${claims}`));
  return `vapid t=${head}.${claims}.${b64u.enc(sig)}, k=${env.VAPID_PUBLIC}`;
}

async function sendPush(sub, payload, env) {
  return fetch(sub.endpoint, {
    method: "POST",
    headers: {
      "Authorization": await vapidAuth(sub.endpoint, env),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      "TTL": "600",
      "Urgency": "high",
    },
    body: await encryptPayload(sub, payload),
  });
}
