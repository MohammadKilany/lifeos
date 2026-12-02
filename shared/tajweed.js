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
  const plain = (w) => w.map((s) => s[1]).join("");
  /* One word as HTML, colored pieces wrapped in spans. esc escapes text for HTML. */
  const wordHtml = (w, esc) => w.map(([c, t]) => c && RULES[c] ? `<span class="tj" style="color:${RULES[c].color}">${esc(t)}</span>` : esc(t)).join("");

  global.LifeTajweed = { GROUPS, RULES, words, plain, wordHtml };
})(window);
