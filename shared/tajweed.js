/*
  Tajweed colors, shared by Hifz and the Quran reader.
  Text comes from the alquran.cloud "quran-tajweed" edition, where markup like [g[نّ] or [h:123[ٱ] marks a rule.
*/
(function (global) {
  /* Rules grouped for the legend. Colors are tuned for the dark background. */
  const GROUPS = [
    { group: "Not pronounced", rules: [
      { c: "h", color: "#8E8E93", ar: "همزة الوصل", en: "Hamzat al-wasl", tip: "Silent when joined to the word before." },
      { c: "l", color: "#8E8E93", ar: "اللام الشمسية", en: "Lam shamsiyyah", tip: "The ل of ال is silent before a sun letter." },
      { c: "s", color: "#8E8E93", ar: "حرف لا ينطق", en: "Silent letter", tip: "Written but not pronounced." },
    ]},
    { group: "Madd (elongation)", rules: [
      { c: "n", color: "#A9C7FF", ar: "مد طبيعي", en: "Natural madd", tip: "Hold for 2 counts." },
      { c: "p", color: "#7FA6FF", ar: "مد جائز", en: "Permissible madd", tip: "Hold for 2, 4 or 6 counts. Stay consistent." },
      { c: "o", color: "#5C88FF", ar: "مد واجب", en: "Obligatory madd", tip: "Hold for 4 or 5 counts." },
      { c: "m", color: "#8E7BFF", ar: "مد لازم", en: "Necessary madd", tip: "Always hold for 6 counts." },
    ]},
    { group: "Nasal sound (ghunnah)", rules: [
      { c: "g", color: "#FF9F43", ar: "غنة", en: "Ghunnah", tip: "Nasal sound on a doubled ن or م. Hold for 2 counts." },
      { c: "f", color: "#D67BFF", ar: "إخفاء", en: "Ikhfa", tip: "Hide the ن sound with ghunnah before these letters." },
      { c: "c", color: "#FF7AD9", ar: "إخفاء شفوي", en: "Ikhfa shafawi", tip: "Hide the م with ghunnah before ب." },
      { c: "i", color: "#4CD3FF", ar: "إقلاب", en: "Iqlab", tip: "ن or tanween before ب turns into a hidden م with ghunnah." },
    ]},
    { group: "Merging (idgham)", rules: [
      { c: "a", color: "#3DDC97", ar: "إدغام بغنة", en: "Idgham with ghunnah", tip: "Merge ن or tanween into ي ن م و, with ghunnah." },
      { c: "u", color: "#8FD45A", ar: "إدغام بلا غنة", en: "Idgham without ghunnah", tip: "Merge ن or tanween into ل or ر, with no ghunnah." },
      { c: "w", color: "#B5E655", ar: "إدغام شفوي", en: "Idgham shafawi", tip: "Merge م into a following م, with ghunnah." },
      { c: "d", color: "#9DBFA8", ar: "إدغام متجانسين", en: "Idgham mutajanisayn", tip: "Merge two letters from the same point of articulation." },
      { c: "b", color: "#9DBFA8", ar: "إدغام متقاربين", en: "Idgham mutaqaribayn", tip: "Merge two letters from close points of articulation." },
    ]},
    { group: "Echo", rules: [
      { c: "q", color: "#FF6B6B", ar: "قلقلة", en: "Qalqalah", tip: "A light bounce on ق ط ب ج د when they have sukoon." },
    ]},
  ];
  const RULES = Object.fromEntries(GROUPS.flatMap((g) => g.rules.map((r) => [r.c, r])));

  /* Turns one tajweed-marked ayah into words, each a list of [ruleCode|null, text] pieces.
     A marked piece can span two words. */
  function words(text) {
    const segs = [], re = /\[([a-z])(?::\d+)?\[([^\]]*)\]/g;
    let last = 0, m;
    text = text.replace(/^﻿/, "").replace(/‌/g, " ");
    while ((m = re.exec(text))) {
      if (m.index > last) segs.push([null, text.slice(last, m.index)]);
      segs.push([m[1], m[2]]);
      last = re.lastIndex;
    }
    if (last < text.length) segs.push([null, text.slice(last)]);
    const out0 = [[]];
    for (const [code, t] of segs) {
      t.split(" ").forEach((part, i) => {
        if (i > 0) out0.push([]);
        if (part) out0[out0.length - 1].push([code, part]);
      });
    }
    // Stop signs (ۖ ۗ ۚ ۛ ۜ …) glued to the end of a word become their own word, like in the plain text.
    const out = [];
    for (const w of out0.filter((w) => w.length)) {
      const lastSeg = w[w.length - 1], mm = lastSeg[1].match(/^(.*[^ۖ-ۜ])([ۖ-ۜ]+)$/);
      if (mm) { out.push([...w.slice(0, -1), [lastSeg[0], mm[1]]]); out.push([[null, mm[2]]]); }
      else out.push(w);
    }
    return out;
  }
  /* The tajweed edition spells some words differently from the standard Uthmani text (it was made for another font:
     e.g. ٲ where the mushaf has a small dagger alif, or ٱلْأَخِرَةِ for ٱلْءَاخِرَةِ). So the letters shown always come
     from the Uthmani text, and only the colors are taken from the tajweed edition: the two are lined up character
     by character (longest common subsequence) and each Uthmani character gets the color of the one it matches.
     Returns words in the same form as words(). */
  // Same letter or mark, written with a different character in the two texts:
  // ٲ→ dagger alif, small rounded zero → sukun, dotless ٮ → alif maqsura ى, small high yaa ۧ → small yaa ۦ
  const KEYMAP = { "\u0672": "\u0670", "\u06DF": "\u0652", "\u066E": "\u0649", "\u06E7": "\u06E6" };
  const isMark = (ch) => /[\u064B-\u065F\u0670\u06D6-\u06ED]/.test(ch);
  function colorize(uth, tjText) {
    const U = [...uth.replace(/^\uFEFF/, "")];
    const T = [], TC = [], re = /\[([a-z])(?::\d+)?\[([^\]]*)\]/g;
    let last = 0, m;
    const add = (code, t) => { for (const ch of t) { if (ch === "\u0640" || ch === "\u200C" || ch === "\uFEFF") continue; T.push(KEYMAP[ch] || ch); TC.push(code); } };
    while ((m = re.exec(tjText))) { add(null, tjText.slice(last, m.index)); add(m[1], m[2]); last = re.lastIndex; }
    add(null, tjText.slice(last));
    // A few ayat put a stop sign before the small waw/yaa of the word (هُۖۥ); the Uthmani text has it after (هُۥ ۖ).
    for (let j = 0; j + 1 < T.length; j++) if (/[\u06D6-\u06DC]/.test(T[j]) && isMark(T[j + 1]) && !/[\u06D6-\u06DC]/.test(T[j + 1])) {
      [T[j], T[j + 1]] = [T[j + 1], T[j]]; [TC[j], TC[j + 1]] = [TC[j + 1], TC[j]];
    }
    const n = U.length, k = T.length, W = k + 1, L = new Uint16Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--)
      L[i * W + j] = (KEYMAP[U[i]] || U[i]) === T[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    const col = new Array(n).fill(undefined);
    for (let i = 0, j = 0; i < n && j < k;) {
      if ((KEYMAP[U[i]] || U[i]) === T[j]) { col[i] = TC[j]; i++; j++; }
      else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) i++; else j++;
    }
    // Characters only the Uthmani text has: a mark takes its letter's color; a letter takes its neighbors' color when both agree.
    for (let i = 0; i < n; i++) if (col[i] === undefined) {
      if (isMark(U[i])) { let b = i - 1; while (b >= 0 && isMark(U[b])) b--; col[i] = b >= 0 ? col[b] ?? null : null; }
      else { const p = col[i - 1] ?? null; let q = i + 1; while (q < n && col[q] === undefined) q++; col[i] = p && q < n && col[q] === p ? p : null; }
    }
    const out = [[]];
    U.forEach((ch, i) => {
      if (ch === " ") { out.push([]); return; }
      const w = out[out.length - 1], c = col[i] || null, lastSeg = w[w.length - 1];
      if (lastSeg && lastSeg[0] === c) lastSeg[1] += ch; else w.push([c, ch]);
    });
    return out.filter((w) => w.length);
  }
  const plain = (w) => w.map((s) => s[1]).join("");
  /* One word as HTML, colored pieces wrapped in spans. esc escapes text for HTML. */
  const wordHtml = (w, esc) => w.map(([c, t]) => c && RULES[c] ? `<span class="tj" style="color:${RULES[c].color}">${esc(t)}</span>` : esc(t)).join("");

  global.LifeTajweed = { GROUPS, RULES, words, colorize, plain, wordHtml };
})(window);
