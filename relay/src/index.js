/*
  lifeOS notification relay (Cloudflare Worker).

  The Focus app tells this relay when a timer will end. One small Durable Object per phone
  waits until then (an "alarm") and sends a Web Push notification to that phone.
  It stores only: the phone's push address, the end time, and the notification text.

  POST /schedule  { id, sub, at, title, body }   → (re)schedule this phone's notification
  POST /cancel    { id }                          → cancel it (timer paused, reset, or finished in the app)
*/

import { DurableObject } from "cloudflare:workers";

const ALLOWED_ORIGINS =["https://mohammadkilany.github.io", "http://localhost:8765"];
const MAX_AHEAD_MS = 4 * 60 * 60 * 1000; // timers longer than 4 hours are refused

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

    if (request.method !== "POST" || !["/schedule", "/cancel"].includes(url.pathname)) return reply(404, { error: "not found" });
    let body;
    try { body = await request.json(); } catch { return reply(400, { error: "bad json" }); }
    if (typeof body.id !== "string" || !/^[a-z0-9-]{8,64}$/i.test(body.id)) return reply(400, { error: "bad id" });

    const stub = env.TIMERS.get(env.TIMERS.idFromName(body.id));
    if (url.pathname === "/cancel") { await stub.cancel(); return reply(200, { ok: true }); }

    const { sub, at } = body;
    const title = String(body.title || "lifeOS").slice(0, 80), text = String(body.body || "").slice(0, 200);
    if (!sub || typeof sub.endpoint !== "string" || !sub.keys?.p256dh || !sub.keys?.auth) return reply(400, { error: "bad subscription" });
    if (!/^https:\/\//.test(sub.endpoint)) return reply(400, { error: "bad endpoint" });
    if (typeof at !== "number" || at < Date.now() - 5000 || at > Date.now() + MAX_AHEAD_MS) return reply(400, { error: "bad time" });
    await stub.schedule({ sub, at, title, body: text });
    return reply(200, { ok: true });
  },
};

/* One per phone: holds the pending notification and fires it with an alarm. */
export class Timer extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.ctx = ctx; this.env = env; }
  async schedule(job) {
    await this.ctx.storage.put("job", job);
    await this.ctx.storage.setAlarm(Math.max(job.at, Date.now()));
  }
  async cancel() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.delete("job");
  }
  async alarm() {
    const job = await this.ctx.storage.get("job");
    await this.ctx.storage.delete("job");
    if (!job) return;
    const payload = JSON.stringify({ title: job.title, body: job.body, url: "./apps/focus/" });
    try {
      const res = await sendPush(job.sub, payload, this.env);
      if (!res.ok && res.status !== 404 && res.status !== 410) console.log("push failed", res.status, await res.text());
    } catch (err) {
      console.log("push error", String(err)); // bad keys or unreachable endpoint: give up instead of retrying
    }
  }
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
