/*
  Prayer times, Qibla and location helpers shared by the lifeOS home screen, Prayer and Qibla apps.
  Prayer times are calculated on the phone from the sun's position (the standard method used by
  most prayer apps), so they work offline. Based on the published PrayTimes.org formulas.
*/
(function (global) {
  const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
  const sin = (d) => Math.sin(rad(d)), cos = (d) => Math.cos(rad(d)), tan = (d) => Math.tan(rad(d));
  const asin = (x) => deg(Math.asin(x)), acos = (x) => deg(Math.acos(x)), atan2 = (y, x) => deg(Math.atan2(y, x)), acot = (x) => deg(Math.atan(1 / x));
  const fix = (a, b) => { a = a - b * Math.floor(a / b); return a < 0 ? a + b : a; };
  const fixAngle = (a) => fix(a, 360), fixHour = (a) => fix(a, 24);

  /* Calculation methods: Fajr angle, Isha angle (or minutes after Maghrib), optional Maghrib angle */
  const METHODS = {
    MWL:     { name: "Muslim World League",            fajr: 18,   isha: 17 },
    ISNA:    { name: "ISNA (North America)",           fajr: 15,   isha: 15 },
    Egypt:   { name: "Egyptian General Authority",     fajr: 19.5, isha: 17.5 },
    Makkah:  { name: "Umm al-Qura, Makkah",            fajr: 18.5, ishaMin: 90 },
    Karachi: { name: "University of Karachi",          fajr: 18,   isha: 18 },
    Tehran:  { name: "Institute of Geophysics, Tehran", fajr: 17.7, isha: 14, maghrib: 4.5 },
    Turkey:  { name: "Diyanet (Turkey)",               fajr: 18,   isha: 17 },
  };

  function julian(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
  }
  function sunPosition(jd) {
    const D = jd - 2451545.0;
    const g = fixAngle(357.529 + 0.98560028 * D), q = fixAngle(280.459 + 0.98564736 * D);
    const L = fixAngle(q + 1.915 * sin(g) + 0.02 * sin(2 * g));
    const e = 23.439 - 0.00000036 * D;
    const RA = atan2(cos(e) * sin(L), cos(L)) / 15;
    return { decl: asin(sin(e) * sin(L)), eqt: q / 15 - fixHour(RA) };
  }

  /* Returns hours (local, decimal) for fajr, sunrise, dhuhr, asr, sunset, maghrib, isha. */
  function compute(date, lat, lng, opts = {}) {
    const m = METHODS[opts.method] || METHODS.MWL, asrFactor = opts.asr === "hanafi" ? 2 : 1;
    const y = date.getFullYear(), mo = date.getMonth() + 1, d = date.getDate();
    const tz = -new Date(y, mo - 1, d, 12).getTimezoneOffset() / 60;
    const jd = julian(y, mo, d) - lng / (15 * 24);
    const midDay = (t) => fixHour(12 - sunPosition(jd + t).eqt);
    const sunAngleTime = (angle, t, ccw) => {
      const decl = sunPosition(jd + t).decl, noon = midDay(t);
      const x = acos((-sin(angle) - sin(decl) * sin(lat)) / (cos(decl) * cos(lat))) / 15;
      return noon + (ccw ? -x : x);
    };
    const asrTime = (factor, t) => { const decl = sunPosition(jd + t).decl; return sunAngleTime(-acot(factor + tan(Math.abs(lat - decl))), t); };

    // One refinement pass starting from rough guesses (as fractions of a day)
    let t = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, sunset: 18, maghrib: 18, isha: 18 };
    const p = {}; for (const k in t) p[k] = t[k] / 24;
    t = {
      fajr: sunAngleTime(m.fajr, p.fajr, true),
      sunrise: sunAngleTime(0.833, p.sunrise, true),
      dhuhr: midDay(p.dhuhr),
      asr: asrTime(asrFactor, p.asr),
      sunset: sunAngleTime(0.833, p.sunset),
      maghrib: sunAngleTime(m.maghrib || 0.833, p.maghrib),
      isha: m.ishaMin ? NaN : sunAngleTime(m.isha, p.isha),
    };
    // Shift from solar time to the phone's time zone
    for (const k in t) t[k] += tz - lng / 15;
    if (m.ishaMin) t.isha = t.maghrib + m.ishaMin / 60;

    // Far north/south (e.g. summer in northern Europe) the sun may never reach the Fajr/Isha angle:
    // limit them to a share of the night ("angle-based" rule used by most apps).
    const night = fixHour(t.sunrise - t.sunset);
    const fajrMax = (m.fajr / 60) * night;
    if (isNaN(t.fajr) || fixHour(t.sunrise - t.fajr) > fajrMax) t.fajr = t.sunrise - fajrMax;
    if (!m.ishaMin) {
      const ishaMax = (m.isha / 60) * night;
      if (isNaN(t.isha) || fixHour(t.isha - t.sunset) > ishaMax) t.isha = t.sunset + ishaMax;
    }
    if (m.maghrib) { const mm = (4 / 60) * night; if (isNaN(t.maghrib) || fixHour(t.maghrib - t.sunset) > mm) t.maghrib = t.sunset + mm; }
    return t;
  }

  /* Prayer times for a date as real Date objects (rounded to the minute). */
  const PRAYERS = [
    { key: "fajr", en: "Fajr", ar: "الفجر" },
    { key: "sunrise", en: "Sunrise", ar: "الشروق", notPrayer: true },
    { key: "dhuhr", en: "Dhuhr", ar: "الظهر" },
    { key: "asr", en: "Asr", ar: "العصر" },
    { key: "maghrib", en: "Maghrib", ar: "المغرب" },
    { key: "isha", en: "Isha", ar: "العشاء" },
  ];
  function timesFor(date, loc, opts) {
    const h = compute(date, loc.lat, loc.lng, opts);
    return PRAYERS.map((p) => {
      const mins = Math.round(h[p.key] * 60);
      const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, mins);
      return { ...p, at };
    });
  }
  /* Previous and next prayer around "now" (next can be tomorrow's Fajr). */
  function around(loc, opts, now = new Date()) {
    const today = timesFor(now, loc, opts).filter((p) => !p.notPrayer);
    const tomorrow = timesFor(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), loc, opts).filter((p) => !p.notPrayer);
    const yesterday = timesFor(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), loc, opts).filter((p) => !p.notPrayer);
    const all = [...yesterday, ...today, ...tomorrow];
    const i = all.findIndex((p) => p.at > now);
    return { prev: all[i - 1], next: all[i] };
  }

  /* Qibla: direction (degrees from true north) and distance (km) to the Kaaba. */
  const KAABA = { lat: 21.422487, lng: 39.826206 };
  function qibla(loc) {
    const dl = rad(KAABA.lng - loc.lng), p1 = rad(loc.lat), p2 = rad(KAABA.lat);
    const bearing = fixAngle(deg(Math.atan2(Math.sin(dl), Math.cos(p1) * Math.tan(p2) - Math.sin(p1) * Math.cos(dl))));
    const a = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return { bearing, km: 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) };
  }

  /* Location: saved on the phone and shared by all lifeOS apps. */
  const LOC_KEY = "lifeos.location";
  function savedLocation() { try { return JSON.parse(localStorage.getItem(LOC_KEY)); } catch { return null; } }
  function locate() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("unsupported"));
      navigator.geolocation.getCurrentPosition((pos) => {
        const loc = { lat: +pos.coords.latitude.toFixed(4), lng: +pos.coords.longitude.toFixed(4), t: Date.now() };
        try { localStorage.setItem(LOC_KEY, JSON.stringify(loc)); } catch {}
        resolve(loc);
      }, reject, { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 });
    });
  }
  const timeStr = (d) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

  global.LifePrayer = { METHODS, PRAYERS, compute, timesFor, around, qibla, savedLocation, locate, timeStr, LOC_KEY };
})(window);
