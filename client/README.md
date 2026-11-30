# Nocturne Field

A browser-based astrophotography field companion. Nocturne Field plans an
exposure, maps the light pollution around you, watches the clock for the next
worthwhile celestial event, captures the frame, and keeps the log — all
without an account, an API key, or a signal.

Everything runs in the browser. Your photographs, your notes, and your
coordinates stay on your device until you explicitly export them.

---

## What it does

### Sky / NPF — the exposure console

The centrepiece is the **NPF rule**, the modern replacement for the legacy
500 rule:

```
t = (35 × pixel pitch) ÷ (aperture × focal length × cos δ)
```

The console shows the NPF limit and the 500-rule limit side by side, so the
gap between them is visible rather than implied. On a modern sensor that gap
is usually large, and the legacy rule will show visible trailing.

- Fifteen generic sensor profiles across full frame, APS-C, Micro Four
  Thirds, 1-inch, and phone formats — plus any custom pixel pitch you enter.
- A suggested ISO that takes the sky brightness, aperture, and exposure into
  account.
- A **star-trail risk gauge**: a semicircular dial spanning 0× to 2× the NPF
  limit, split into Safe, Sweet Spot, Marginal Elongation, and Danger zones.
  Exact markers sit on the NPF and 500-rule positions. The drift is reported
  both in arcseconds and in sensor pixels.
- A **live sky simulator** drawn on a canvas: a seeded star field, three
  drifting cloud layers, a moonlight wash that follows the real lunar
  altitude, and star elongation that tracks the selected exposure in real
  time.
- A **0.5 s – 30 s exposure scrubber** with the risk caption and drift
  figures updating as you drag.
- A Bortle 1–9 light-pollution control with a sky-brightness estimate in
  magnitudes per square arcsecond, a lunar skyglow penalty, and a warning
  when the background may saturate before the NPF limit is reached.

### LP Map — the light pollution atlas

Three map surfaces, because a continuous tile stream is the wrong trade on a
weak or metered connection:

| Surface | Tiles fetched | Use it for |
| --- | --- | --- |
| **Live** | continuous | exploring, when the connection is good |
| **Snapshot** | 6–20 | a fixed frame you can save offline |
| **Schematic** | none | zero-bandwidth operation |

- **Live** is a Leaflet map with concentric Bortle radial bands at 5, 15, 35,
  and 70 km, and a pin for every site in the logbook.
- **Snapshot** composes a 640 × 420 frame at a 2× device pixel ratio from
  only the tiles that frame needs, with Site / Region / Area / Wide zoom
  presets and a PNG export.
- **Schematic** is a zero-tile SVG Web Mercator surface. It still draws the
  Bortle rings, the site marker, and the logbook pins, and it can be driven
  with the keyboard.
- Tap anywhere to probe it. The probe reads out the distance from the active
  site, an estimated Bortle class, a sky-adjusted NPF limit, and a starting
  ISO, and **one tap syncs it into the exposure console**.
- Keyless providers by default: Esri ArcGIS Online supplies the dark canvas,
  terrain, satellite, and hybrid surfaces, and the place-name overlay. No
  account or API key is needed. The OpenStreetMap tile servers answer some
  networks with a blank placeholder tile, and the hosted providers that do
  return imagery require a key, so neither is used for the imagery.
- Hosted APIs that need a key are handled with an explicit quota and
  authentication banner rather than a broken tile.

### Timers — the celestial calendar

- A live UTC countdown to the **99942 Apophis** close approach on
  **13 April 2029**, with field guidance for the encounter.
- Every **solar and lunar eclipse from 2027 through 2029**, filtered by type,
  with local and UTC display and an `.ics` calendar export for each event.
- The Apophis event is anchored to its published close-approach time, and the
  eclipses to published NASA prediction values. Local weather, horizon, and
  contact times still decide what you actually see.

### Logbook — the field archive

- Records observations with title, type, coordinates, shutter, aperture, ISO,
  focal length, and free-text notes.
- Imports **.jpg**, **.png**, **.webp**, **.tif**, and **.dng** originals and
  reads their EXIF and GPS blocks client-side. Exposure values, lens, camera
  body, and coordinates are filled in automatically and remain editable.
- Stores the **untouched original file** offline in IndexedDB. The file is
  never recompressed on the way in or on the way out.
- Exports a single original with a formatted telemetry caption, either
  through the Web Share sheet or as a download.
- Exports the whole logbook as **CSV** or **JSON**.

### Optics — the reference

- A sensor table with pixel pitch, crop factor, and sampling.
- A lens and telescope table showing the field of view and plate scale
  against the sensor currently loaded in the console, with a **one-tap load**
  that carries the optic straight into the calculator.
- A six-part night workflow checklist: raw capture, manual operation, working
  below the NPF limit, dark frames, daytime reconnaissance, and frame
  verification.

### Camera capture

An in-app camera built on `getUserMedia`:

- Rear or front camera, with the rule-of-thirds grid over the live preview.
- Torch and zoom when the device reports support for them.
- A high-resolution snapshot taken at the camera's native resolution.
- A clear, explained fallback to the **native camera application** when no
  camera is available or permission is declined. The original file can then be
  imported, where its EXIF block is read back in full.

The screen is held awake with the Wake Lock API while the camera is open.

---

## Getting started

```bash
cd client
npm install
npm run dev
```

Then open the URL Vite prints, normally <http://localhost:5173>.

| Script | What it does |
| --- | --- |
| `npm run dev` | start the development server with hot reload |
| `npm run build` | produce a production bundle in `dist/` |
| `npm run preview` | serve the production bundle locally |
| `npm run lint` | run ESLint over the project |
| `npm test` | run 45 arithmetic assertions over the exposure engine |
| `npm run smoke` | drive the built app through every tab in headless Chrome |

The smoke test needs a running server and a local Chrome install:

```
npm run dev -- --port 5190 --host 127.0.0.1
npm run smoke -- http://127.0.0.1:5190
```

No environment variables are required. There is no `.env` file to copy and no
key to obtain.

---

## Project structure

```
client/
├─ index.html                  Document shell and entry point
├─ public/
│  └─ sw.js                    Offline service worker
├─ scripts/
│  ├─ check-math.mjs           45 arithmetic assertions over the engine
│  ├─ smoke.mjs                Headless Chrome walkthrough of every tab
│  └─ find-nan.mjs             Diagnostic scan for NaN SVG attributes
└─ src/
   ├─ main.jsx                 React root
   ├─ App.jsx                  Application shell, navigation, top bar
   ├─ index.css                Design tokens and base styles
   ├─ nocturne.css             Stylesheet entry point
   ├─ components/
   │  ├─ SkyWorkbench.jsx      Exposure console, gauge, and sky simulator
   │  ├─ LightPollutionMap.jsx Atlas, Bortle rings, probe, three surfaces
   │  ├─ StaticMapSnapshot.jsx Offline 640×420 @2× tile compositor
   │  ├─ CelestialTimers.jsx   Apophis and eclipse countdowns
   │  ├─ Logbook.jsx           Field archive, import, and export
   │  ├─ CameraCapture.jsx     In-app camera and native fallback
   │  └─ OpticsReference.jsx   Sensor and lens tables, workflow checklist
   ├─ lib/
   │  ├─ astronomy.js          NPF, 500 rule, drift, Bortle, twilight, moon
   │  ├─ store.js              Application state and derived values
   │  ├─ storage.js            IndexedDB archive with a localStorage fallback
   │  ├─ weather.js            Open-Meteo telemetry with an offline cache
   │  ├─ exif.js               Client-side EXIF and GPS extraction
   │  └─ snapshotGeometry.js   Web Mercator projection for the snapshot
   └─ styles/
      ├─ shell.css             Navigation, layout, shared components
      ├─ nocturne-sky.css      Console, simulator, and gauge
      ├─ map.css               Map surfaces and snapshot mode
      ├─ nocturne-views.css    Timers and optics
      └─ logbook.css           Logbook and camera capture
```

---

## Offline behaviour

Nocturne Field is built to work at a site with no signal.

- **Weather** is fetched from Open-Meteo, which needs no API key, and cached
  per location in `localStorage` for three hours. If the network is gone the
  console falls back to the cached reading, and then to a seasonal estimate,
  and says which one it is showing.
- **The moon and twilight** are computed locally. Nothing about the dark
  window depends on a network call.
- **The logbook** lives in IndexedDB. Where IndexedDB is unavailable — some
  private browsing modes and restrictive webviews — it degrades to a
  `localStorage` archive behind the same API.
- **The map** has a schematic surface that makes no tile requests at all, and
  a snapshot mode that makes only the handful of requests one frame needs.
- **The service worker** uses a network-first strategy for navigation and a
  cache-first strategy for same-origin assets, so the application shell
  opens without a connection.

---

## Privacy

- No account, no server, no telemetry, no analytics.
- Photographs are parsed in the browser and stored in the browser. Nothing is
  uploaded.
- The only outbound requests are to Open-Meteo for weather, to Esri ArcGIS
  Online for map imagery, and to the geolocation API on your device.
- Location is requested only when you ask for it, and it can be typed in
  manually instead.

---

## Accuracy and limits

These numbers are good enough to plan with, and they are not measurements.

- **NPF and the 500 rule** are analytical rules, not observations. Treat the
  NPF limit as the point at which trailing becomes visible, not as a hard
  boundary.
- **Bortle classes** on the map are a distance-decay heuristic from your
  active site, not a light-pollution survey. The same rings are drawn in every
  map mode.
- **Sky brightness** is estimated from the Bortle class and reduced by
  moonlight and lifted by cloud. It is an order-of-magnitude guide.
- **Lunar and twilight** calculations are low-precision implementations of
  the standard algorithms. They are accurate to a fraction of a degree, which
  is ample for planning, but verify contact times against a published
  ephemeris before travelling for an eclipse.
- **Apophis** uses the published close-approach time of 13 April 2029,
  21:46 UTC.
- **Suggested ISO** is a starting point. Every body behaves differently, and
  the histogram is the final authority.

---

## Browser support

- Current Chrome, Edge, Firefox, and Safari on desktop.
- Current Chrome and Safari on Android, and Chrome on iOS.
- `getUserMedia` is used for the camera and is optional. Every capture path
  has a fallback.
- IndexedDB is used for the archive and has a `localStorage` fallback.
- The Wake Lock API is used to hold the screen awake and is optional.
- The service worker is registered opportunistically and is skipped on
  insecure origins.

---

## A note on devices

Nocturne Field is device-agnostic. The sensor list describes formats rather
than models, the camera path uses the standard `getUserMedia` capabilities
rather than any vendor-specific API, and the torch and zoom controls appear
only when the device reports them. Nothing in the application assumes a
particular handset.
