# Last Drop

**Follow it to the last drop.**

A free blood trail and hunting-property app for deer hunters. Web app and Android app, no account, no
subscription. Everything stays on your phone.

## What it does

- **Blood Cam.** Live camera filter that isolates red so blood specks jump out (blue, gray or muted-color
  view), circles red clusters, vibrates and shows **Blood detected!**, and drops a blood marker at your GPS
  with one tap. Sensitivity slider, dried-blood mode for dark blood, flashlight toggle.
- **GPS tracking on OpenStreetMap.** Start tracking a deer and your path records as you walk. Blood,
  shot spot, last seen, bed and recovered markers, with a note on what the blood looked like.
  OpenStreetMap, topo and satellite map styles; viewed tiles are kept for no-signal use.
- **Your property.** Stands, deer trails (drawn as lines), food plots (drawn as zones with acreage and
  crop), and sign: rubs, scrapes, bedding, crossings, water, trail cameras, access.
- **Range finder and direction.** Distance and compass bearing from any stand to any spot you tap, or to
  yourself as you walk to where the deer stood. Range rings around stands. A compass arrow guides you to
  any marker, stand or the last blood. Log the result as the shot for a deer.
- **Weather for hunters.** Forecast for your GPS spot, any stand, or any zip code: now, 48-hour hourly and
  16-day daily, with temperature, feels-like, humidity, dew point, cloud cover, rain and snow, fog and
  visibility, wind and gusts, and pressure with its trend. NWS alerts, animated radar (US), satellite clouds.
- **Movement forecast.** An hour-by-hour score for whitetail, mule deer, elk, turkey, bear, waterfowl or
  predators, built from dawn/dusk, cold snaps, pressure after a front, storms, wind, heat, fog and the rut
  (set your own peak rut date). Tap any hour to see why. Best windows for today and tomorrow, plus the season
  and rut phase.
- **Sun and moon.** Legal light (set your state's offsets), sunrise, sunset, civil dawn and dusk, moon phase,
  moonrise and moonset, solunar major and minor times.
- **Stands and wind.** Mark each stand's good winds; see which stands are huntable over the next 24 hours and
  a scent cone on the map. Tracking warnings when rain is coming or it's warm enough to worry about meat.
- **Your patterns.** Log “Deer seen” from the stand; every sighting and shot saves the weather, so after a few
  sits Last Drop shows the wind, pressure, temperature and time of day your deer actually move in.
- **Hunting alerts (Android).** Background notifications for a good sit (cold snap, pressure climbing after a
  front, storm just ended, with which stands have the right wind) and for thunderstorms.
- **Season log.** Every deer in every season with its own track, marks, weapon, hit, stand and outcome.
  Season totals, GPX export per deer, full backup and restore.

It is a color filter, not a blood test: red leaves, berries and red clay light up too. For a deer you
can't find, call a tracking dog.

## Install

- **Web:** [harborapps.github.io/Harbor/last-drop](https://harborapps.github.io/Harbor/last-drop/) → *Use it in your browser*.
- **Android:** **[Download the newest Last Drop APK](https://github.com/harborapps/Last-Drop/releases/latest/download/LastDrop.apk)**
  (always the latest). Open it on your phone and allow installs from your browser if asked.

## How it's built

`web/` is the whole app: plain HTML, CSS and JavaScript, [Leaflet](https://leafletjs.com) (BSD-2) for the
map, WebGL for the camera filter, [SunCalc](https://github.com/mourner/suncalc) (BSD-2) for sun and moon.
Weather uses free services with no keys: [Open-Meteo](https://open-meteo.com) (CC BY 4.0) forecasts and
geocoding, [Zippopotam.us](https://zippopotam.us) zip codes, the National Weather Service alerts API,
NOAA NEXRAD radar tiles from the Iowa Environmental Mesonet, and NASA GIBS satellite imagery.
`web/weather.js` has no page code in it, so a future iPhone app can reuse it as is. `android/` is a small Kotlin wrapper that ships `web/` inside the APK and
serves it from a secure local origin, adding file saving, the back button and keep-screen-on.

Every push to `main` that touches either builds a signed APK with GitHub Actions and publishes it as a
release. The web app is hosted on Harbor at `last-drop/app/`; copy `web/` there when it changes.
