/*
  Du'as from Hisnul Muslim (Fortress of the Muslim), loaded from the official hisnmuslim.com API and
  saved on the phone after the first load. Shared by the lifeOS home screen (du'a of the day) and the Du'as app.
*/
(function (global) {
  const API = "https://www.hisnmuslim.com/api";
  const CACHE = "duas-v1", KEY = "duas.v1";
  // General du'as that suit any day (not tied to a situation like travel or rain): used for the du'a of the day.
  const DAILY_TOPICS = [34, 35, 40, 41, 43, 44, 46, 92, 129, 131, 107, 24, 25, 33, 88, 128];

  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const parse = (text) => JSON.parse(text.replace(/^﻿/, ""));
  async function fetchJson(url) {
    let cache = null;
    try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return parse(await hit.text()); } catch {}
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const text = await res.text();
    if (cache) { try { await cache.put(url, new Response(text, { headers: { "Content-Type": "application/json" } })); } catch {} }
    return parse(text);
  }
  const https = (u) => (u || "").replace(/^http:/, "https:");
  // Display only: drop the outer (( )) / ( ) quote brackets the book wraps whole du'as in. The words are untouched.
  /* Typos in the source text, fixed here: [wrong, right]. */
  const AR_FIXES = [
    ["\u0628\u0650\u0641\u064E\u0636\u0652\u0644\u0650\u0643\u0650", "\u0628\u0650\u0641\u064E\u0636\u0652\u0644\u0650\u0643\u064E"], // du'a 136: "bi-fadlika" addresses Allah, so the kaf takes a fatha
  ];
  const fixAr = (t) => AR_FIXES.reduce((s, [a, b]) => s.split(a).join(b), t || "");
  const unwrapAr = (t) => /^\(\(/.test(t) && /\)\)\.?$/.test(t) && t.indexOf("((", 2) < 0 ? t.replace(/^\(\(\s*/, "").replace(/\s*\)\)(\.?)$/, "$1") : t;
  const unwrapEn = (t) => /^\(/.test(t) && /\)\.?$/.test(t) && t.slice(1, -1).indexOf("(") < 0 ? t.replace(/^\(\s*/, "").replace(/\s*\)(\.?)$/, "$1") : t;

  /* All topics: [{ id, title, titleAr }] */
  async function topics() {
    const [en, ar] = await Promise.all([fetchJson(`${API}/en/husn_en.json`), fetchJson(`${API}/ar/husn_ar.json`).catch(() => null)]);
    const arTitles = {}; if (ar) for (const c of Object.values(ar)[0]) arTitles[c.ID] = c.TITLE;
    return Object.values(en)[0].map((c) => ({ id: +c.ID, title: c.TITLE.trim().replace(/^./, (m) => m.toUpperCase()), titleAr: arTitles[c.ID] || "" }));
  }
  /* Du'as in one topic: [{ id, topic, topicTitle, ar, translit, en, repeat, audio }] */
  async function topic(id) {
    const d = await fetchJson(`${API}/en/${id}.json`), title = Object.keys(d)[0];
    return Object.values(d)[0].map((x) => ({
      id: +x.ID, topic: +id, topicTitle: title.trim().replace(/^./, (m) => m.toUpperCase()),
      ar: fixAr(unwrapAr((x.ARABIC_TEXT || "").trim())), translit: unwrapEn((x.LANGUAGE_ARABIC_TRANSLATED_TEXT || "").trim()),
      en: unwrapEn((x.TRANSLATED_TEXT || "").trim()), repeat: +x.REPEAT || 1, audio: https(x.AUDIO),
    }));
  }
  const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  /* The same du'a all day, a different one each day. */
  async function daily(day) {
    const t = DAILY_TOPICS[hash(day) % DAILY_TOPICS.length];
    const list = (await topic(t)).filter((x) => x.ar.length >= 20 && x.ar.length <= 320);
    return list.length ? list[hash(day + "#") % list.length] : null;
  }

  /* Saved du'as (kept in full, so they work offline). */
  const saved = () => ((get(KEY) || {}).saved || []).map((x) => ({ ...x, ar: fixAr(x.ar) }));
  const isSaved = (id) => saved().some((x) => x.id === id);
  function toggleSave(dua) {
    const st = get(KEY) || {}; st.saved ||= [];
    const i = st.saved.findIndex((x) => x.id === dua.id);
    if (i >= 0) st.saved.splice(i, 1); else st.saved.unshift({ ...dua, savedAt: Date.now() });
    put(KEY, st);
    return i < 0;
  }

  global.LifeDuas = { topics, topic, daily, saved, isSaved, toggleSave };
})(window);
