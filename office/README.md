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
- **Displays:** `DisplaySystem.get('wall' | 'monitor-left' | 'monitor-right').setSource()`
  accepts an image, canvas, video or texture. `setBrightness(nits)` adjusts output.
- **Interactions (E):** objects with `userData.interactive` are hit-tested from the
  crosshair; register a handler in `main.js` (`handlers.set(name, fn)`).
- **Concealed door:** the `ConcealedDoor` group pivots on its hinge edge; the volume
  reserved behind the walnut wall is `CONCEALED_DOOR.reservedSpace` in `config.js`.

## QA

`tests/office.test.cjs` checks the access and mobile gates, that the homepage never
requests office files, and runs a randomized walk that asserts the player stays inside
the room and clear of furniture at the correct walking speed and eye height.
Append `?stats` to the office URL for an fps / draw-call readout, `?quality=low|medium|high|ultra`,
or `?time=day|evening|night`.

## City rendering notes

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
