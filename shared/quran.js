/*
  Quran reading tracker: state and daily target, shared by the Quran app and the lifeOS home screen.
  Progress is measured in pages of the standard 604-page Madani mushaf.
  State (localStorage "quran.v1"): { page: next page to read, start: day the current khatm started,
  goal: days to finish a khatm, khatms: completed count, log: { day: pages read } }
*/
(function (global) {
  const KEY = "quran.v1", PAGES = 604;
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const daysBetween = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000);
  const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); };

  function load() {
    let st; try { st = JSON.parse(localStorage.getItem(KEY)); } catch {}
    return Object.assign({ page: 1, start: dayKey(), goal: 30, khatms: 0, log: {} }, st || {});
  }
  function save(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} }

  /* Pages to read today so the khatm finishes on time (spreads what's left over the days left). */
  function status(st = load()) {
    const today = dayKey(), done = st.page - 1, left = PAGES - done;
    const readToday = st.log[today] || 0;
    const daysLeft = Math.max(1, st.goal - daysBetween(st.start, today)); // includes today
    const target = Math.max(1, Math.ceil((left + readToday) / daysLeft));
    let streak = 0, k = (st.log[today] || 0) > 0 ? today : addDays(today, -1);
    while ((st.log[k] || 0) > 0) { streak++; k = addDays(k, -1); }
    const finish = addDays(st.start, st.goal - 1);
    const behind = daysBetween(st.start, today) >= st.goal;
    return { done, left, readToday, target, daysLeft, streak, finish, behind, pct: done / PAGES };
  }
  /* Count pages read now (moving forward from the bookmark). Returns true when a khatm was completed. */
  function readTo(st, nextPage) {
    const today = dayKey();
    nextPage = Math.max(1, Math.min(PAGES + 1, nextPage));
    const gained = nextPage - st.page;
    if (gained <= 0) return false;
    st.log[today] = (st.log[today] || 0) + gained;
    st.page = nextPage;
    if (st.page > PAGES) { st.khatms++; st.page = 1; st.start = addDays(today, 1); save(st); return true; }
    save(st); return false;
  }

  global.LifeQuran = { PAGES, load, save, status, readTo, dayKey, fromKey, addDays };
})(window);
