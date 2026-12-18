# Interactive Office — Phases 1–3

A first-person, physically based executive corner office about 70 storeys (300 m) above
Calder, a fictional 2046 American metropolis. Desktop only. Development entry:
**Edit Layout → Office** (opens `/office.html` in a new tab).

Access: every office URL is routed to `api/office.mjs`, which serves the page, bundle,
models and textures only with the HttpOnly session cookie issued when the layout
editor is unlocked with the publishing password. Without it, `/office.html` returns
a 403 notice and assets return 403. Arcade and Solstice use the same gate. When
adding game files, update the allowlist in the handler and the private file routes
and function bundle in `vercel.json`.

## Layout

| Folder | Contents |
| --- | --- |
| `src/` | Engine source (ES modules, bundled with three.js into `build/office.js`) |
| `src/config.js` | Room dimensions, furniture positions, player metrics, quality tiers |
| `src/engine/` | Renderer + post chain, asset registry, materials, first-person controller |
| `src/world/` | Architecture, lighting circuits, reflection probes, displays, exterior, furnishings |
| `src/weather/` | Seeded forecast, cloud field, precipitation, glass, lighting coordination and spatial audio |
| `src/ui/` | Loading line, entry/Escape menu, single-dot crosshair |
| `src/city/` | Calder: plan (streets, river, districts), building generator and landmarks, ground and infrastructure, traffic, shaders, environment control |
| `assets/textures/` | Procedural PBR maps (WebP) + `textures.json` (physical size of each set) |
| `assets/models/` | Meshopt-compressed GLBs built in Blender |
| `tools/` | Reproducible asset pipeline (texture generator, Blender script, packer) |

## Build

`build/office.js` is committed because the site deploys as static files.

```sh
cd office
npm install --no-save
npm run build                 # bundle src/ -> build/office.js
npm run textures              # regenerate assets/textures (Python 3, numpy, opencv)
pip install bpy && npm run models   # Blender 5.x via bpy, then gltfpack (meshopt)
```

Bump the `?v=` on the import in `/office.html` when the bundle changes.

## Weather, lighting and sound

Open **Environment** at entry or press **Esc** during a visit. Use the seed to
replay the starting forecast. Weather and time overrides apply to this visit.
The master volume and reduced-flash preference persist under **Settings**.
Reduced flashes start enabled. Sound starts with the Enter office gesture.

Use `?seed=620&weather=rain&time=11&quality=high&stats` for repeatable visual QA.
Time accepts decimal solar hours or day, evening and night. Weather accepts
clear, partly, overcast, rain, storm, fog and snow. Seed 721 with fog places
a low deck beneath the office. Use a clock speed of zero to freeze solar time.
No query parameter bypasses the server gate.

`WEIGHTS` in `src/weather/model.js` holds the initial percentages. The forecast
interpolates correlated values within a weather family. Wetness and snowfall
have independent accumulation and decay. The city plan has its own fixed seed.
`Environment.change(key,value)` is the entry point for future in-room controls.
Use `environment.state` for live readings. `LightingRig.setLevel` controls the
sun, skylight, cove, downlights and display circuits separately.

The sky and building shaders sample a common wind-advected density field.
Local solar transmission uses matching bilinear samples on the CPU. Droplets
use one instanced draw and refract the resolved city buffer. The copy pass
runs only while water is present. Room probes refresh after owner input settles
or a substantial lighting change. Between captures the probe gain follows daylight.
Audio uses filtered noise, positional sources and distance-based scheduling.

## Extension points for later phases

- **City lighting:** every window has a fixed random threshold, so raising or lowering
  `uOccOffice` / `uOccRes` turns windows on and off gradually and never in sync.
  Offices switch floor by floor, homes window by window. `uLightLevel` dims all city
  lights (street lights, signals, crowns); aviation beacons stay on.
- **Interactions (E / scroll):** `InteractionSystem.add({ id, objects, distance, prompt(hit),
  action(hit), wheel?(dy), silent? })` in `main.js`. One BVH-accelerated ray
  (three-mesh-bvh) from the crosshair; the nearest solid surface wins, so nothing works
  through walls, glass or furniture. `prompt` returning null hides the prompt; `silent`
  targets still respond to E (the concealed latch before it is discovered).
- **Displays:** `DisplaySystem.get(id)` for `monitor-left`, `monitor-right` (primary,
  runs the computer), `wall`, `vestibule`. Each has `setPower`, `setOwnerBrightness`,
  `setSource(texture, { fit })`; displays without an `app` show the site wallpaper,
  resolved from `/api/layout` (read only) and shared as one image upload.
- **Wall display apps:** `WallHost.register({ id, name, create(host) -> { texture,
  update?, dispose } })` (`src/screens/wall.js`). Built in: Wallpaper, Website. E on the
  wall opens the live homepage in a same-origin iframe laid exactly over the panel
  (`src/screens/web-overlay.js`); Q is power.
- **Computer apps:** add an entry to `APPS` in `src/screens/computer.js`
  (`{ id, name, glyph, draw(ui, os, area) }`). `os` is the services object in
  `main.js`: lighting, displays, weather, audio, graphics, site, system.
- **Screen UI:** `src/screens/canvas-ui.js` — canvas render-to-texture, immediate-mode
  widgets, input mapped from raycast UVs; redraws only when something changed.
- **Concealed door / vestibule:** `src/world/hidden-room.js` (touch latch + motorised
  pivot; colliders swap on open/close). Games launch from the vestibule screen
  (`src/screens/games.js`), saving the room to sessionStorage (`src/state.js`); the
  arcade links back with `/office.html?return`.

## QA

`tests/office.test.cjs` checks the access and mobile gates, that the homepage never
requests office files, and runs a randomized walk that asserts the player stays inside
the room and clear of furniture at the correct walking speed and eye height.
Append `?stats` to the office URL for an fps / draw-call readout, `?quality=low|medium|high|ultra`,
or `?time=day|evening|night`.

## City rendering notes

Realism rules for buildings, roofs and facades live in `docs/city-realism.md`; read it
before changing `src/city`. New per-building detail must draw from its own random
stream (see `roof()`), never the shared one, or every building after it moves.


- Two depth ranges per frame: the city renders with its own camera (6 m – 40 km), then
  the depth buffer is cleared and the office renders (5 cm – 160 m). No z-fighting at
  either scale.
- Static tiers by distance from the office (near < 950 m, mid < 3.2 km, far) — the
  viewer never leaves the room, so there are no runtime LOD swaps or popping. Geometry
  is merged per tier × 16 azimuth sectors for frustum culling. The quadrant behind the
  tower (never visible through either glass wall) is not generated at all.
- Facades are one shader: window grid per building, interior-mapped rooms behind the
  glass, blinds, mechanical floors, reflective coated glass from a city reflection
  probe, and distance-aware filtering so far facades do not shimmer.
- City shadow depth maps refresh after solar movement of about 1.15° at 2048² or 4096².
- Traffic, trains and boats follow lane/track/channel paths stored in a float texture;
  positions are computed in the vertex shader (≈22k movers, no per-frame CPU cost).
