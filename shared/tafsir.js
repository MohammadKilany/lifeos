/*
  Translation and tafsir sheet, shared by the Quran, Khatm and Hifz readers.
  Translation: English (Saheeh International, "en.sahih") or German (Bubenheim & Elyas, "de.bubenheim"),
  from alquran.cloud, loaded per surah.
  Tafsir: Ibn Kathir in English (abridged, Darussalam) from quran.com, id 169. There is no German Ibn Kathir
  that can be loaded online.
  Ibn Kathir often explains several ayat in one passage; quran.com says which ayat each passage covers,
  so every passage is shown once. Everything is saved on the phone after the first load (works offline).
  Remembers your last tab and translation language (localStorage "tafsir.v1": { tab, tr }).

  LifeTafsir.open({ title, items: [{ key: "2:255", ar: "…" }], hideArabic, focus: "2:255", sheet })
    sheet(html) is the page's own function that opens its bottom sheet.
*/
(function (global) {
  const CACHE = "quran-text-v1", KEY = "tafsir.v1";
  const TAFSIR_ID = { en: 169 };
  const EDITION = { en: ["en.sahih", "Saheeh International"], de: ["de.bubenheim", "Bubenheim & Elyas"] };
  const prefs = () => { try { return Object.assign({ tab: "tr", tr: "en" }, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { return { tab: "tr", tr: "en" }; } };
  const savePrefs = (p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const arNum = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);

  async function getJson(url) {
    let cache = null;
    try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return await hit.json(); } catch {}
    const res = await fetch(url); if (!res.ok) throw new Error(res.status);
    if (cache) { try { await cache.put(url, res.clone()); } catch {} }
    return res.json();
  }

  /* Translation of every ayah in the given surahs: { "2:255": "…" } */
  async function translation(surahs, lang = "en") {
    const out = {};
    await Promise.all(surahs.map(async (s) => {
      const d = await getJson(`https://api.alquran.cloud/v1/surah/${s}/${EDITION[lang][0]}`);
      for (const a of d.data.ayahs) out[`${s}:${a.numberInSurah}`] = a.text;
    }));
    return out;
  }

  /* Tafsir passages covering the given ayat, in order: [{ keys: ["2:8","2:9"], html }] */
  async function tafsir(keys, lang) {
    const out = [], covered = new Set();
    for (const k of keys) {
      if (covered.has(k)) continue;
      const d = (await getJson(`https://api.quran.com/api/v4/tafsirs/${TAFSIR_ID[lang]}/by_ayah/${k}`)).tafsir;
      const ks = Object.keys(d.verses || { [k]: 1 });
      ks.forEach((x) => covered.add(x));
      if (!ks.includes(k)) ks.push(k);
      out.push({ keys: ks, html: clean(d.text || "") });
    }
    return out;
  }

  /* The tafsir text is HTML from quran.com: keep only plain structure (headings, paragraphs, line breaks),
     drop every attribute, link, script and style. Arabic paragraphs are shown right-to-left. */
  const KEEP = new Set(["H1", "H2", "H3", "H4", "P", "DIV", "SPAN", "BR", "B", "STRONG", "I", "EM", "SUP"]);
  const isArabic = (t) => { const a = (t.match(/[؀-ۿ]/g) || []).length; return a > 0 && a >= (t.replace(/\s/g, "").length * 0.5); };
  function clean(html) {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const walk = (node) => {
      let s = "";
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { s += esc(n.textContent); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName, inner = walk(n);
        if (!KEEP.has(tag)) { s += inner; continue; }
        if (tag === "BR") { s += "<br>"; continue; }
        const t = tag === "H1" || tag === "H2" || tag === "H3" || tag === "H4" ? "h4" : tag === "DIV" ? "p" : tag.toLowerCase();
        const ar = (t === "p" || t === "span") && isArabic(n.textContent || "");
        s += `<${t}${ar ? ' class="tf-ar"' : ""}>${inner}</${t}>`;
      }
      return s;
    };
    return walk(doc.body.firstChild).replace(/<p>\s*<\/p>/g, "");
  }

  const CHEV = '<svg class="tf-chev" viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  /* Preview line for a closed passage: its first heading, or the start of its first English sentence. */
  function preview(html) {
    const d = document.createElement("div"); d.innerHTML = html;
    const h = d.querySelector("h4"); if (h && h.textContent.trim()) return h.textContent.trim();
    const p = [...d.querySelectorAll("p")].map((x) => x.textContent.trim()).find((t) => t && !isArabic(t)) || d.textContent.trim();
    return p.length > 90 ? p.slice(0, 88).replace(/\s+\S*$/, "") + "…" : p;
  }
  /* The card's title already shows the first heading, so the opened text starts after it. */
  const dropFirstHeading = (html) => html.replace(/^\s*<h4>[^<]*<\/h4>/, "");
  const range = (keys) => {
    const [s1, a1] = keys[0].split(":"), [s2, a2] = keys[keys.length - 1].split(":");
    return keys.length === 1 ? `Ayah ${keys[0]}` : s1 === s2 ? `Ayat ${s1}:${a1}–${a2}` : `Ayat ${keys[0]} – ${keys[keys.length - 1]}`;
  };

  const css = document.createElement("style");
  css.textContent = `
    .tf-seg { display: flex; gap: 4px; padding: 4px; border-radius: 14px; background: rgba(255,255,255,.06); }
    .tf-seg button { flex: 1; padding: 9px 6px; border-radius: 10px; font-size: 14px; font-weight: 600; color: var(--muted); }
    .tf-seg button.on { background: rgba(255,255,255,.12); color: var(--text); }
    .tf-langs { display: flex; gap: var(--s2, 8px); }
    .tf-langs button { height: 34px; padding: 0 14px; border-radius: 11px; font-size: 14px; font-weight: 600; background: rgba(255,255,255,.07); color: var(--muted); }
    .tf-langs button.on { background: var(--soft, #2E2650); color: var(--accent); }
    .tf-list { display: grid; gap: var(--s2, 8px); }
    .tf-card { padding: 14px 16px; border-radius: 16px; background: rgba(255,255,255,.05); display: grid; gap: 6px; scroll-margin-top: 12px; }
    .tf-card.focus { box-shadow: inset 0 0 0 1.5px rgba(175,169,236,.55); }
    .tf-n { font-size: 12px; font-weight: 700; letter-spacing: .4px; color: var(--accent); }
    .tf-q { font-family: "Amiri Quran", "Geeza Pro", serif; direction: rtl; font-size: 21px; line-height: 2; text-align: right; }
    .tf-en { font-size: 15px; line-height: 1.5; }
    .tf-body { font-size: 15px; line-height: 1.6; color: #D8D8DE; overflow-wrap: anywhere; }
    .tf-body h4 { font-size: 15px; color: var(--text); margin: 10px 0 2px; }
    .tf-body h4:first-child { margin-top: 0; }
    .tf-body p { margin: 0 0 8px; }
    .tf-body .tf-ar { font-family: "Amiri Quran", "Amiri", "Geeza Pro", serif; direction: rtl; text-align: right; font-size: 19px; line-height: 1.9; color: var(--text); }
    .tf-fold { padding: 0; gap: 0; }
    .tf-head { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; padding: 14px 16px; }
    .tf-hl { flex: 1; min-width: 0; display: grid; gap: 3px; }
    .tf-pv { font-size: 15px; font-weight: 600; line-height: 1.35; color: var(--text); }
    .tf-chev { width: 18px; height: 18px; stroke: var(--muted); flex: none; transition: transform .2s; }
    .tf-fold .tf-body { display: none; padding: 0 16px 16px; }
    .tf-fold.open .tf-body { display: block; }
    .tf-fold.open .tf-chev { transform: rotate(180deg); }
    .tf-jump { display: flex; gap: 6px; flex-wrap: wrap; margin-top: var(--s3, 12px); }
    .tf-jump button { height: 30px; padding: 0 10px; border-radius: 9px; font-size: 13px; font-weight: 600; background: rgba(255,255,255,.07); color: var(--accent); font-variant-numeric: tabular-nums; }
    .tf-note { font-size: 12px; color: var(--muted); line-height: 1.4; }
    .tf-wait { text-align: center; padding: 28px 0; color: var(--muted); font-size: 14px; }
  `;
  document.head.appendChild(css);

  let S = null; // the open sheet: { opts, tr, taf: { en, ar } }
  function open(opts) {
    S = { opts, tr: {}, taf: {} };
    const p = prefs();
    opts.sheet(`<h3>${esc(opts.title)}</h3>
      <div class="tf-seg" role="tablist"><button data-tft="tr" class="${p.tab === "tr" ? "on" : ""}">Translation</button><button data-tft="tf" class="${p.tab === "tf" ? "on" : ""}">Tafsir</button></div>
      <div id="tfBody"></div>`);
    const sheetEl = document.getElementById("sheet");
    sheetEl.onclick = (e) => {
      const t = e.target.closest("[data-tft]");
      if (t) { const q = prefs(); q.tab = t.dataset.tft; savePrefs(q); sheetEl.querySelectorAll("[data-tft]").forEach((b) => b.classList.toggle("on", b === t)); return draw(); }
      const l = e.target.closest("[data-tfl]");
      if (l) { const q = prefs(); q.tr = l.dataset.tfl; savePrefs(q); return draw(); }
      const o = e.target.closest("[data-tfo]");
      if (o) { const c = o.parentElement, open = !c.classList.contains("open"); c.classList.toggle("open", open); o.setAttribute("aria-expanded", open); if (open) c.scrollIntoView({ block: "start", behavior: "smooth" }); }
    };
    draw(true);
  }
  async function draw(first) {
    if (!S) return;
    const me = S, { opts } = S, p = prefs(), body = document.getElementById("tfBody");
    const keys = opts.items.map((x) => x.key);
    if (p.tab === "tr") {
      const lang = p.tr === "de" ? "de" : "en";
      const langs = `<div class="tf-langs"><button data-tfl="en" class="${lang === "en" ? "on" : ""}">English</button><button data-tfl="de" class="${lang === "de" ? "on" : ""}">Deutsch</button></div>`;
      if (!S.tr[lang]) { body.innerHTML = `${langs}<div class="tf-wait">Loading translation…</div>`; try { S.tr[lang] = await translation([...new Set(keys.map((k) => +k.split(":")[0]))], lang); } catch { if (S === me) body.innerHTML = `${langs}<div class="tf-wait">Couldn't load the translation. Check your connection.</div>`; return; } }
      if (S !== me || prefs().tab !== "tr" || (prefs().tr === "de" ? "de" : "en") !== lang) return;
      const tr = S.tr[lang];
      body.innerHTML = `${langs}<div class="tf-list" style="margin-top:var(--s3,12px)">${opts.items.map((x) => `<div class="tf-card" data-k="${x.key}"><div class="tf-n">${x.key}</div>
        ${opts.hideArabic || !x.ar ? "" : `<div class="tf-q">${esc(x.ar)} <span style="font-size:.7em;color:var(--muted)">${arNum(x.key.split(":")[1])}</span></div>`}
        <div class="tf-en" lang="${lang}">${esc(tr[x.key] || "")}</div></div>`).join("")}</div>
        <p class="tf-note">${EDITION[lang][1]}${opts.hideArabic ? " · Arabic hidden while you test yourself" : ""}</p>`;
    } else {
      if (!S.taf.en) { body.innerHTML = `<div class="tf-wait">Loading Ibn Kathir…</div>`; try { S.taf.en = await tafsir(keys, "en"); } catch { if (S === me) body.innerHTML = `<div class="tf-wait">Couldn't load the tafsir. Check your connection.</div>`; return; } }
      if (S !== me || prefs().tab !== "tf") return;
      const list = S.taf.en;
      // Passages can be very long, so each one is a closed card: its ayat and a short preview. Tap to open it.
      body.innerHTML = `<div class="tf-list">${list.map((t, i) => `<div class="tf-card tf-fold" data-k="${t.keys.join(" ")}" id="tfp${i}">
        <button class="tf-head" data-tfo="${i}" aria-expanded="false"><span class="tf-hl"><span class="tf-n">${range(t.keys)}</span><span class="tf-pv">${esc(preview(t.html))}</span></span>${CHEV}</button>
        <div class="tf-body">${dropFirstHeading(t.html) || "<p>No commentary for this ayah.</p>"}</div></div>`).join("")}</div>
        <p class="tf-note">Tafsir Ibn Kathir (abridged, Darussalam) · quran.com. There is no German edition online.</p>`;
    }
    // Opened from one ayah: scroll to it and outline it
    if (opts.focus) {
      const el = [...body.querySelectorAll(".tf-card")].find((c) => c.dataset.k.split(" ").includes(opts.focus));
      if (el) { el.classList.add("focus", "open"); el.querySelector("[data-tfo]")?.setAttribute("aria-expanded", true); el.scrollIntoView({ block: "start" }); }
    }
  }
  const BOOK = '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>';

  /* Long-press (half a second) on an element matching sel calls fn(el). The tap that ends it does nothing else. */
  function longPress(root, sel, fn) {
    let t = null, fired = false, start = null;
    root.addEventListener("touchstart", (e) => {
      const el = e.target.closest(sel); fired = false; clearTimeout(t); if (!el || e.touches.length > 1) return;
      start = [e.touches[0].clientX, e.touches[0].clientY];
      t = setTimeout(() => { fired = true; navigator.vibrate?.(10); fn(el); }, 500);
    }, { passive: true });
    root.addEventListener("touchmove", (e) => { if (t && start && Math.hypot(e.touches[0].clientX - start[0], e.touches[0].clientY - start[1]) > 10) clearTimeout(t); }, { passive: true });
    root.addEventListener("touchend", () => clearTimeout(t), { passive: true });
    root.addEventListener("click", (e) => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
    root.addEventListener("contextmenu", (e) => { if (e.target.closest(sel)) e.preventDefault(); });
  }

  global.LifeTafsir = { open, translation, tafsir, longPress, BOOK };
})(window);
