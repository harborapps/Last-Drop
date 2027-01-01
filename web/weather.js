/* Last Drop weather: forecasts (Open-Meteo), zip lookup, NWS alerts, sun & moon (SunCalc), and a
   transparent animal-movement score. No DOM code here so the Android and future iPhone apps share it as is.
   Free services, no API keys: api.open-meteo.com, geocoding-api.open-meteo.com, api.zippopotam.us, api.weather.gov. */
const Weather = (() => {
  "use strict";
  const HOURLY = "temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,rain,snowfall,snow_depth,weather_code,cloud_cover,visibility,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day";
  const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,precipitation_sum,rain_sum,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant";
  const CACHE = "lastdrop.wx.v1", FRESH_MS = 30 * 60000;

  /* ---------- units ---------- */
  const U = metric => metric
    ? { t: "°C", w: "km/h", p: "mm", pr: "hPa", snow: "cm", tempDrop: 5.5, warm: 15.5, warmLate: 10, cold: -4, meat: 4.4, heavyRain: 4, lightRain: 1, heavySnow: 2, wind: [5, 20, 32], gust: 48, kmh: 1 }
    : { t: "°F", w: "mph", p: "in", pr: "inHg", snow: "in", tempDrop: 10, warm: 60, warmLate: 50, cold: 25, meat: 40, heavyRain: 0.15, lightRain: 0.04, heavySnow: 0.8, wind: [3, 12, 20], gust: 30, kmh: 1.609 };
  const presFmt = (hpa, metric) => metric ? `${Math.round(hpa)} hPa` : `${(hpa * 0.02953).toFixed(2)} inHg`;

  /* ---------- weather codes (WMO) ---------- */
  const CODES = {
    0: ["Clear", "☀️", "🌙"], 1: ["Mostly clear", "🌤️", "🌙"], 2: ["Partly cloudy", "⛅", "☁️"], 3: ["Overcast", "☁️", "☁️"],
    45: ["Fog", "🌫️"], 48: ["Freezing fog", "🌫️"],
    51: ["Light drizzle", "🌦️"], 53: ["Drizzle", "🌦️"], 55: ["Heavy drizzle", "🌧️"], 56: ["Freezing drizzle", "🌧️"], 57: ["Freezing drizzle", "🌧️"],
    61: ["Light rain", "🌦️"], 63: ["Rain", "🌧️"], 65: ["Heavy rain", "🌧️"], 66: ["Freezing rain", "🌧️"], 67: ["Heavy freezing rain", "🌧️"],
    71: ["Light snow", "🌨️"], 73: ["Snow", "🌨️"], 75: ["Heavy snow", "❄️"], 77: ["Snow grains", "🌨️"],
    80: ["Light showers", "🌦️"], 81: ["Showers", "🌧️"], 82: ["Heavy showers", "🌧️"], 85: ["Snow showers", "🌨️"], 86: ["Heavy snow showers", "❄️"],
    95: ["Thunderstorm", "⛈️"], 96: ["Thunderstorm, hail", "⛈️"], 99: ["Thunderstorm, hail", "⛈️"]
  };
  const code = (c, day = 1) => { const x = CODES[c] || ["—", "·"]; return { text: x[0], icon: (!day && x[2]) ? x[2] : x[1] }; };
  const CARD = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const card8 = d => CARD[Math.round(((d % 360) + 360) % 360 / 45) % 8];
  const angDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return d > 180 ? 360 - d : d; };
  const CARD_DEG = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };

  /* ---------- cache ---------- */
  const keyFor = (lat, lng, metric) => `${lat.toFixed(2)},${lng.toFixed(2)},${metric ? "m" : "i"}`;
  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE) || "{}"); } catch { return {}; } }
  function writeCache(k, v) {
    const c = readCache(); c[k] = v;
    const keys = Object.keys(c).sort((a, b) => c[b].fetched - c[a].fetched);
    keys.slice(6).forEach(x => delete c[x]);  // keep the 6 newest places
    try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch { /* full: forecast still works, just not offline */ }
  }
  function cached(lat, lng, metric) { return readCache()[keyFor(lat, lng, metric)] || null; }

  /* ---------- forecast ---------- */
  async function forecast(lat, lng, metric, force) {
    const k = keyFor(lat, lng, metric), old = readCache()[k];
    if (!force && old && Date.now() - old.fetched < FRESH_MS) return old;
    const q = new URLSearchParams({
      latitude: lat.toFixed(4), longitude: lng.toFixed(4), hourly: HOURLY, daily: DAILY,
      current: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day",
      temperature_unit: metric ? "celsius" : "fahrenheit", wind_speed_unit: metric ? "kmh" : "mph", precipitation_unit: metric ? "mm" : "inch",
      timezone: "auto", timeformat: "unixtime", forecast_days: "16", past_days: "2"
    });
    let j;
    try {
      const r = await fetch("https://api.open-meteo.com/v1/forecast?" + q);
      if (!r.ok) throw new Error("Forecast service said " + r.status);
      j = await r.json();
    } catch (e) {
      if (old) return Object.assign({}, old, { stale: true });
      throw new Error("Couldn't get the forecast. Check your signal and try again.");
    }
    const h = j.hourly, d = j.daily;
    const hours = h.time.map((t, i) => ({
      t: t * 1000, temp: h.temperature_2m[i], feels: h.apparent_temperature[i], rh: h.relative_humidity_2m[i], dew: h.dew_point_2m[i],
      pop: h.precipitation_probability[i], precip: h.precipitation[i], rain: h.rain[i], snow: h.snowfall[i], snowDepth: h.snow_depth[i],
      code: h.weather_code[i], cloud: h.cloud_cover[i], vis: h.visibility[i], pres: h.pressure_msl[i],
      wind: h.wind_speed_10m[i], dir: h.wind_direction_10m[i], gust: h.wind_gusts_10m[i], day: h.is_day[i]
    }));
    const days = d.time.map((t, i) => ({
      t: t * 1000, code: d.weather_code[i], hi: d.temperature_2m_max[i], lo: d.temperature_2m_min[i],
      fhi: d.apparent_temperature_max[i], flo: d.apparent_temperature_min[i],
      sunrise: d.sunrise[i] * 1000, sunset: d.sunset[i] * 1000, precip: d.precipitation_sum[i], rain: d.rain_sum[i],
      snow: d.snowfall_sum[i], pop: d.precipitation_probability_max[i], wind: d.wind_speed_10m_max[i],
      gust: d.wind_gusts_10m_max[i], dir: d.wind_direction_10m_dominant[i]
    }));
    const c = j.current || {};
    const out = {
      lat, lng, metric, off: j.utc_offset_seconds || 0, tz: j.timezone_abbreviation || "", fetched: Date.now(),
      current: { t: (c.time || Date.now() / 1000) * 1000, temp: c.temperature_2m, feels: c.apparent_temperature, rh: c.relative_humidity_2m,
        precip: c.precipitation, rain: c.rain, snow: c.snowfall, code: c.weather_code, cloud: c.cloud_cover, pres: c.pressure_msl,
        wind: c.wind_speed_10m, dir: c.wind_direction_10m, gust: c.wind_gusts_10m, day: c.is_day },
      hours, days
    };
    writeCache(k, out);
    return out;
  }

  /* ---------- places ---------- */
  async function geocode(q) {
    q = (q || "").trim();
    if (!q) throw new Error("Type a zip code or town.");
    if (/^\d{5}(-\d{4})?$/.test(q)) {
      try {
        const r = await fetch(`https://api.zippopotam.us/us/${q.slice(0, 5)}`);
        if (r.ok) {
          const j = await r.json(), p = j.places && j.places[0];
          if (p) return { name: `${p["place name"]}, ${p["state abbreviation"]} ${q.slice(0, 5)}`, zip: q.slice(0, 5), lat: +p.latitude, lng: +p.longitude };
        }
      } catch { /* fall through to the second service */ }
    }
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=en&format=json`);
    const j = r.ok ? await r.json() : {};
    const g = j.results && j.results[0];
    if (!g) throw new Error(`Couldn't find “${q}”. Try a 5-digit zip code.`);
    return { name: [g.name, g.admin1, g.country_code !== "US" ? g.country_code : ""].filter(Boolean).join(", "), zip: /^\d/.test(q) ? q : "", lat: g.latitude, lng: g.longitude };
  }

  async function alerts(lat, lng) {
    try {
      const r = await fetch(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`, { headers: { Accept: "application/geo+json" } });
      if (!r.ok) return [];
      const j = await r.json();
      return (j.features || []).map(f => f.properties).map(p => ({
        event: p.event, headline: p.headline, severity: p.severity, ends: p.ends || p.expires, desc: p.description, instr: p.instruction
      }));
    } catch { return []; }   // outside the US, or offline
  }

  /* ---------- time helpers (show times in the forecast place's own time zone) ---------- */
  const fmtT = (ms, off) => new Date(ms + off * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  const fmtH = (ms, off) => new Date(ms + off * 1000).toLocaleTimeString([], { hour: "numeric", timeZone: "UTC" });
  const fmtDay = (ms, off, long) => new Date(ms + off * 1000).toLocaleDateString([], { weekday: long ? "long" : "short", month: long ? "short" : undefined, day: long ? "numeric" : undefined, timeZone: "UTC" });
  const localDate = (ms, off) => { const d = new Date(ms + off * 1000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours() + d.getUTCMinutes() / 60 }; };

  /* ---------- sun & moon ---------- */
  const PHASES = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  const PHASE_ICON = ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘"];
  const astroCache = new Map();
  // dayStart: the forecast place's local midnight (ms). legal: {before, after} minutes.
  function astro(lat, lng, dayStart, legal) {
    const key = `${lat.toFixed(3)},${lng.toFixed(3)},${dayStart},${legal.before},${legal.after}`;
    if (astroCache.has(key)) return astroCache.get(key);
    const noon = new Date(dayStart + 12 * 3600000);
    const s = SunCalc.getTimes(noon, lat, lng);
    const ok = d => d instanceof Date && !isNaN(d) ? d.getTime() : null;
    const sunrise = ok(s.sunrise), sunset = ok(s.sunset);
    const illum = SunCalc.getMoonIllumination(noon);
    // moon rise/set within this local day: search by sampling altitude (SunCalc's own day is UTC based)
    let over = null, under = null, maxA = -9, minA = 9, rise = null, set = null, prev = null;
    for (let m = 0; m <= 24 * 60; m += 10) {
      const t = dayStart + m * 60000, a = SunCalc.getMoonPosition(new Date(t), lat, lng).altitude;
      if (a > maxA) { maxA = a; over = t; }
      if (a < minA) { minA = a; under = t; }
      if (prev !== null) {
        if (prev < 0 && a >= 0 && rise === null) rise = t - 5 * 60000;
        if (prev >= 0 && a < 0 && set === null) set = t - 5 * 60000;
      }
      prev = a;
    }
    const idx = Math.round(illum.phase * 8) % 8;
    const H = 3600000;
    const out = {
      sunrise, sunset, dawn: ok(s.dawn), dusk: ok(s.dusk),
      legalStart: sunrise && sunrise - legal.before * 60000, legalEnd: sunset && sunset + legal.after * 60000,
      dayLen: sunrise && sunset ? sunset - sunrise : null,
      moon: { phase: PHASES[idx], icon: PHASE_ICON[idx], illum: Math.round(illum.fraction * 100), rise, set, over, under },
      majors: [over, under].filter(Boolean).map(t => [t - H, t + H]),
      minors: [rise, set].filter(Boolean).map(t => [t - H / 2, t + H / 2])
    };
    astroCache.set(key, out);
    return out;
  }

  /* ---------- species & seasons ---------- */
  const SPECIES = {
    whitetail: { n: "Whitetail deer", w: { tod: 1, temp: 1, pres: 1, precip: 1, wind: 1, fog: 1, cloud: 1, rut: 1, moon: 1 } },
    mule: { n: "Mule deer", w: { tod: 1, temp: 1, pres: 0.8, precip: 0.9, wind: 0.8, fog: 0.6, cloud: 0.8, rut: 1, moon: 1 } },
    elk: { n: "Elk", w: { tod: 1.1, temp: 1.2, pres: 0.8, precip: 0.7, wind: 0.8, fog: 0.6, cloud: 1, rut: 1, moon: 0.8 } },
    turkey: { n: "Turkey", w: { tod: 1.2, temp: 0.5, pres: 0.5, precip: 1.2, wind: 1.5, fog: 0.6, cloud: 0.6, rut: 0, moon: 0 } },
    bear: { n: "Black bear", w: { tod: 0.9, temp: 0.8, pres: 0.7, precip: 0.8, wind: 1, fog: 0.5, cloud: 0.6, rut: 0, moon: 0.5 } },
    waterfowl: { n: "Ducks & geese", w: { tod: 1, temp: 1.4, pres: 1, precip: 0.6, wind: -1.2, fog: 0.3, cloud: 1.2, rut: 0, moon: 0.4 } },
    predator: { n: "Coyotes & predators", w: { tod: 1, temp: 1, pres: 0.8, precip: 0.8, wind: 1.3, fog: 0.5, cloud: 0.6, rut: 0, moon: 0.6 } }
  };
  const dayOfYear = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000);

  // rutPeak "MM-DD" (peak breeding for the user's area). Returns {key, name, note, bonus, midday}
  function rutPhase(y, m, d, rutPeak) {
    const [pm, pd] = (rutPeak || "11-12").split("-").map(Number);
    // days from this season's peak (season crosses new year)
    let peak = Date.UTC(m < 7 ? y - 1 : y, pm - 1, pd);
    if (pm < 7) peak = Date.UTC(m < 7 ? y : y + 1, pm - 1, pd); // southern late rut (Dec–Feb peaks)
    const x = Math.round((Date.UTC(y, m - 1, d) - peak) / 86400000);
    if (x >= -42 && x < -21) return { key: "prerut", name: "Pre-rut", note: "Bucks making rubs and scrapes, still patterned on food.", bonus: 4, midday: 0 };
    if (x >= -21 && x < -10) return { key: "seeking", name: "Seeking", note: "Bucks cruise and check scrapes, more daylight movement.", bonus: 8, midday: 6 };
    if (x >= -10 && x < 0) return { key: "chasing", name: "Chasing", note: "Bucks chase does any time of day. Sit long, all day if you can.", bonus: 14, midday: 12 };
    if (x >= 0 && x < 12) return { key: "peak", name: "Peak breeding", note: "Bucks locked down with does; movement can drop, then spike as does are bred.", bonus: 8, midday: 8 };
    if (x >= 12 && x < 24) return { key: "post", name: "Post-rut", note: "Worn-out bucks rest and feed. Back to food sources.", bonus: -2, midday: 0 };
    if (x >= 24 && x < 36) return { key: "second", name: "Second rut", note: "Unbred does and young does come into heat about 28 days later.", bonus: 5, midday: 4 };
    return null;
  }

  // plain-language season for the species (northern hemisphere)
  function season(species, y, m, d, rutPeak) {
    const doy = dayOfYear(y, m, d), r = rutPhase(y, m, d, rutPeak);
    if (species === "whitetail" || species === "mule") {
      if (r) return { name: r.name, note: r.note, rut: r };
      if (doy >= 244 && doy < 283) return { name: "Early season", note: "Bachelor groups on summer food. Hot days push movement to the last light." };
      if (doy >= 283 && doy < 300) return { name: "October lull", note: "Acorns drop and deer go quieter. Cold snaps break the lull." };
      if (m === 12 || m === 1 || m === 2) return { name: "Late season", note: "Food is king. Cold afternoons put deer on food plots early." };
      if (m >= 5 && m <= 6) return { name: "Fawning & antler growth", note: "Does drop fawns late May–June. Bucks in velvet." };
      return { name: "Off season", note: "Good time to scout, hang stands and plant plots." };
    }
    if (species === "elk") {
      if (doy >= 244 && doy < 283) return { name: "Elk rut", note: "Bulls bugling and gathering cows. Peak mid-to-late September." };
      if (m >= 10 && m <= 12) return { name: "Post-rut / migration", note: "Snow pushes elk down to lower winter range." };
      return { name: "Off season", note: "Elk are spread out on summer range." };
    }
    if (species === "turkey") {
      if (m === 4 || m === 5) return { name: "Spring breeding", note: "Gobblers most vocal at first light, hens leave them mid-morning: a good late-morning window." };
      if (m >= 10 && m <= 11) return { name: "Fall flocks", note: "Birds in flocks. Scatter and call them back." };
      return { name: "Off season", note: "Flocks on food; listen for roost sites." };
    }
    if (species === "bear") {
      if (m >= 8 && m <= 10) return { name: "Fall feeding", note: "Bears eat almost around the clock before denning. Find the food (acorns, corn, apples)." };
      if (m === 12 || m <= 3) return { name: "Denning", note: "Most bears are denned. Warm spells can get some moving." };
      if (m === 4 || m === 5) return { name: "Spring emergence", note: "Hungry bears on green-up and carrion." };
      return { name: "Summer", note: "Bears roam widely; breeding season is June–July." };
    }
    if (species === "waterfowl") {
      if (m >= 10 || m === 1) return { name: "Migration", note: "New birds arrive behind cold fronts and strong north winds." };
      return { name: "Off season", note: "Local birds only." };
    }
    if (species === "predator") {
      if (m === 1 || m === 2) return { name: "Coyote breeding", note: "Coyotes pair up and respond well to howls and challenge calls." };
      if (m >= 11 || m <= 3) return { name: "Prime fur", note: "Cold weather means hungry predators and the best calling." };
      return { name: "Pup season", note: "Adults feed pups; pup distress calls work in late summer." };
    }
    return { name: "", note: "" };
  }

  /* ---------- movement score ----------
     Rules of thumb hunters and biologists broadly agree on (dawn/dusk, cold fronts, the hours after a
     storm, wind, heat), weighted per species. Moon / solunar effects are small and debated, so small here. */
  function scoreHour(fc, i, opt) {
    const hs = fc.hours, h = hs[i], u = U(fc.metric), sp = SPECIES[opt.species] || SPECIES.whitetail, W = sp.w;
    const L = localDate(h.t, fc.off);
    const dayStart = h.t - L.h * 3600000;
    const a = astro(fc.lat, fc.lng, Math.round(dayStart / 60000) * 60000, opt.legal);
    const R = []; let s = 46;
    const add = (v, txt, k) => { const w = W[k] ?? 1; const x = v * w; if (Math.abs(x) >= 1) { s += x; R.push({ v: Math.round(x), txt }); } };
    const M = 60000;

    // time of day
    const night = a.sunrise && a.sunset ? (h.t < a.sunrise - 45 * M || h.t > a.sunset + 45 * M) : !h.day;
    const dist = a.sunrise ? Math.min(Math.abs(h.t + 30 * M - a.sunrise), Math.abs(h.t + 30 * M - a.sunset)) / M : 999;
    const rut = (opt.species === "whitetail" || opt.species === "mule") ? rutPhase(L.y, L.m, L.d, opt.rutPeak) : null;
    if (opt.species === "turkey") {
      if (night) add(-40, "Roosted at night", "tod");
      else if (a.sunrise && h.t >= a.sunrise - 30 * M && h.t < a.sunrise + 3 * 3600000) add(22, "Morning: turkeys fly down and gobble", "tod");
      else if (a.sunset && h.t > a.sunset - 2 * 3600000) add(6, "Evening: birds head to roost", "tod");
    } else if (opt.species === "predator") {
      if (night) add(12, "Night: predators hunt in the dark", "tod");
      if (dist <= 90) add(14, "Dawn/dusk: peak predator activity", "tod");
    } else if (opt.species === "waterfowl") {
      if (a.sunrise && Math.abs(h.t + 30 * M - a.sunrise) <= 90 * M) add(20, "First light: birds leave the roost to feed", "tod");
      else if (night) add(-20, "Dark: birds on the roost", "tod");
    } else {
      if (dist <= 60) add(20, "Dawn/dusk: peak movement", "tod");
      else if (dist <= 120) add(12, "Close to dawn/dusk", "tod");
      else if (!night) add(rut ? -12 + rut.midday : -12, rut && rut.midday > 0 ? "Midday, but the rut keeps bucks moving" : "Midday: deer usually bedded", "tod");
      else add(-4, "Night (outside legal light)", "tod");
    }

    // temperature vs yesterday, heat, cold
    const y = hs[i - 24];
    if (y) {
      const dT = h.temp - y.temp;
      if (dT <= -u.tempDrop) add(14, `Cold snap: ${Math.round(-dT)}${u.t} colder than yesterday`, "temp");
      else if (dT <= -u.tempDrop / 2) add(7, `Cooler than yesterday (${Math.round(-dT)}${u.t})`, "temp");
      else if (dT >= u.tempDrop) add(-7, `${Math.round(dT)}${u.t} warmer than yesterday`, "temp");
    }
    const fall = L.m >= 10 || L.m <= 1;
    if (opt.species !== "waterfowl" && opt.species !== "predator") {
      if (fall && h.temp >= u.warm) add(-12, `Warm (${Math.round(h.temp)}${u.t}): short, late movement`, "temp");
      else if ((L.m === 12 || L.m === 1) && h.temp >= u.warmLate) add(-6, "Warm for late season", "temp");
      if ((L.m === 12 || L.m <= 2) && h.temp <= u.cold && !night && a.sunset && h.t > a.sunset - 3 * 3600000) add(6, "Cold afternoon: deer hit food early", "temp");
    } else if (h.temp <= u.cold) add(8, "Cold: birds and predators feed hard", "temp");

    // pressure
    const p3 = hs[i - 3] ? h.pres - hs[i - 3].pres : 0;
    const win = hs.slice(Math.max(0, i - 12), i + 1).map(x => x.pres);
    const climbed = win.length ? h.pres - Math.min(...win) : 0;
    const stormAhead = hs.slice(i + 1, i + 7).some(x => x.pop >= 60 && x.precip > 0);
    if (p3 >= 1 && climbed >= 3) add(14, "Pressure climbing after a front", "pres");
    else if (p3 >= 1) add(5, "Rising pressure", "pres");
    else if (p3 <= -2 && stormAhead) add(6, "Pressure falling fast: feeding ahead of the storm", "pres");
    else if (p3 <= -1) add(-4, "Falling pressure", "pres");
    else if (h.pres >= 1022) add(3, "High, steady pressure", "pres");

    // rain, snow, storms
    const rainNow = (h.rain || 0), snowNow = (h.snow || 0);
    if (h.code >= 95) add(-25, "Thunderstorms: animals hunker down (and get off your stand)", "precip");
    else if (rainNow >= u.heavyRain) add(-18, "Heavy rain: deer bed down", "precip");
    else if (rainNow > 0 && rainNow < u.lightRain) add(2, "Light rain: deer often keep moving", "precip");
    if (snowNow >= u.heavySnow) add(-14, "Heavy snow: deer hunker down", "precip");
    else if (snowNow > 0) add(6, "Light snow: good movement", "precip");
    const wetNow = rainNow > 0 || snowNow > 0;
    if (!wetNow && stormAhead) add(8, "Storm on the way: animals feed before it", "precip");
    if (!wetNow && hs.slice(Math.max(0, i - 4), i).some(x => (x.rain || 0) + (x.snow || 0) >= u.lightRain)) add(12, "Storm just ended: animals get up to feed", "precip");

    // wind
    const [calm, ok, strong] = u.wind;
    if (opt.species === "waterfowl") {
      if (h.wind >= ok && h.wind <= strong * 1.3) add(10, "Good wind: birds fly low and work decoys", "wf");
      else if (h.wind < calm) add(-6, "Bluebird calm: birds fly high", "wf");
    } else {
      if (h.wind > strong) add(-18, `Strong wind (${Math.round(h.wind)} ${u.w}): deer bed tight`, "wind");
      else if (h.wind > ok) add(-8, `Breezy (${Math.round(h.wind)} ${u.w})`, "wind");
      else if (h.wind < calm) add(2, "Calm air", "wind");
      else add(3, "Light, steady wind", "wind");
      if (h.gust > u.gust) add(-5, "Gusty", "wind");
    }

    // fog and clouds
    if (h.vis != null && h.vis < 1000) add(4, "Fog: animals feel safe moving later", "fog");
    if (!night && dist > 120 && h.cloud >= 80) add(4, "Overcast: more daylight movement", "cloud");
    if (!night && dist > 120 && h.cloud <= 15 && h.temp >= u.warm * 0.9) add(-3, "Bright and warm", "cloud");

    // rut
    if (rut) add(rut.bonus, `${rut.name}`, "rut");

    // moon (small, optional)
    if (opt.moon) {
      if (a.majors.some(([x, z]) => h.t + 30 * M >= x && h.t + 30 * M <= z)) add(5, "Solunar major (moon overhead/underfoot)", "moon");
      else if (a.minors.some(([x, z]) => h.t + 30 * M >= x && h.t + 30 * M <= z)) add(3, "Solunar minor (moonrise/moonset)", "moon");
    }

    return { score: Math.max(0, Math.min(100, Math.round(s))), reasons: R.sort((p, q) => Math.abs(q.v) - Math.abs(p.v)), night, legal: a.legalStart && h.t + 3600000 > a.legalStart && h.t < a.legalEnd };
  }

  // best windows in a local day: runs of hours scoring >= 62 inside legal light (±1 h)
  function dayWindows(fc, dayStartMs, opt) {
    const out = [], hs = fc.hours;
    let run = null;
    for (let i = 0; i < hs.length; i++) {
      const h = hs[i];
      if (h.t < dayStartMs || h.t >= dayStartMs + 86400000) continue;
      const sc = scoreHour(fc, i, opt);
      if (sc.score >= 62 && (sc.legal || opt.species === "predator")) {
        if (!run) run = { a: h.t, b: 0, sum: 0, n: 0, best: -1, peak: h.t };
        run.b = h.t + 3600000; run.sum += sc.score; run.n++;
        if (sc.score > run.best) { run.best = sc.score; run.peak = h.t; }
      } else if (run) { out.push(run); run = null; }
    }
    if (run) out.push(run);
    return out.map(r => ({ start: r.a, end: r.b, avg: Math.round(r.sum / r.n), peak: r.peak }))
      .sort((p, q) => q.avg - p.avg).slice(0, 3).sort((p, q) => p.start - q.start);
  }
  function dayScore(fc, dayStartMs, opt) {
    const v = [];
    fc.hours.forEach((h, i) => { if (h.t >= dayStartMs && h.t < dayStartMs + 86400000) { const s = scoreHour(fc, i, opt); if (s.legal || opt.species === "predator") v.push(s.score); } });
    if (!v.length) return null;
    v.sort((p, q) => q - p);
    const top = v.slice(0, 4);
    return Math.round(top.reduce((p, q) => p + q, 0) / top.length);
  }

  /* ---------- helpers for the app ---------- */
  const nowIndex = fc => { const n = Date.now(); let k = 0; fc.hours.forEach((h, i) => { if (h.t <= n) k = i; }); return k; };
  function trend(fc, i) {
    const h = fc.hours[i], p = fc.hours[i - 3];
    if (!p) return { d: 0, word: "steady", arrow: "→" };
    const d = h.pres - p.pres;
    return d >= 1 ? { d, word: d >= 2.5 ? "rising fast" : "rising", arrow: "↑" } : d <= -1 ? { d, word: d <= -2.5 ? "falling fast" : "falling", arrow: "↓" } : { d, word: "steady", arrow: "→" };
  }
  // stand wind check: winds = ["NW","W"] (wind blowing FROM); returns good | ok | bad | unknown
  function standWind(winds, dir) {
    if (!winds || !winds.length || dir == null) return "unknown";
    const best = Math.min(...winds.map(w => angDiff(CARD_DEG[w] ?? 0, dir)));
    return best <= 30 ? "good" : best <= 60 ? "ok" : "bad";
  }
  // next rain/snow for the tracking warning, within `hrs` hours
  function nextPrecip(fc, hrs = 12) {
    const i0 = nowIndex(fc);
    for (let i = i0; i < Math.min(fc.hours.length, i0 + hrs + 1); i++) {
      const h = fc.hours[i];
      if ((h.pop >= 50 && h.precip > 0) || h.precip >= U(fc.metric).lightRain) return { t: h.t, pop: h.pop, snow: (h.snow || 0) > 0 && (h.rain || 0) === 0, hours: Math.max(0, Math.round((h.t - Date.now()) / 3600000)) };
    }
    return null;
  }
  function snapshot(fc, t = Date.now()) {
    if (!fc) return null;
    let k = 0; fc.hours.forEach((h, i) => { if (h.t <= t) k = i; });
    const h = fc.hours[k]; if (!h) return null;
    const L = localDate(h.t, fc.off), tr = trend(fc, k), y = fc.hours[k - 24];
    const a = astro(fc.lat, fc.lng, Math.round((h.t - L.h * 3600000) / 60000) * 60000, { before: 30, after: 30 });
    return { t: h.t, metric: fc.metric, temp: h.temp, feels: h.feels, wind: h.wind, dir: h.dir, pres: h.pres, trend: tr.word,
      dT: y ? +(h.temp - y.temp).toFixed(1) : null, cloud: h.cloud, code: h.code, precip: h.precip, moon: a.moon.phase, illum: a.moon.illum };
  }

  return { forecast, cached, geocode, alerts, astro, scoreHour, dayWindows, dayScore, season, rutPhase, SPECIES, code, card8, CARD, CARD_DEG,
    fmtT, fmtH, fmtDay, localDate, nowIndex, trend, standWind, nextPrecip, snapshot, presFmt, U, angDiff };
})();
