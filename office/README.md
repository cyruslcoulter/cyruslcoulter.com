# Interactive Office — Calder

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
| `assets/textures/` | Procedural PBR maps (WebP and KTX2) + `textures.json` (physical size of each set) |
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
  runs the computer), `wall`, `vestibule`, `monitor-1` through `monitor-4` and `wall-2`. Each has `setPower`, `setOwnerBrightness`,
  `setSource(texture, { fit })`; displays without an `app` show the site wallpaper,
  resolved from `/api/layout` (read only) and shared as one image upload.
- **Wall display apps:** `WallHost.register({ id, name, create(host) -> { texture,
  update?, dispose } })` (`src/screens/wall.js`). Built in: Wallpaper, Website. E on the
  Office 1 wall opens the live homepage in a same-origin iframe laid exactly over the panel
  (`src/screens/web-overlay.js`); Q is power.
- **Computer apps:** add an entry to `APPS` in `src/screens/computer.js`
  (`{ id, name, glyph, draw(ui, os, area) }`). `os` is the services object in
  `main.js`: lighting, displays, weather, audio, graphics, site, system.
- **Screen UI:** `src/screens/canvas-ui.js` — canvas render-to-texture, immediate-mode
  widgets, input mapped from raycast UVs; redraws only when something changed.
- **Plug doors and hall** use `src/world/hidden-room.js` and `src/world/plug.js`.
  Games launch from the original screen on the north return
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

## Office 2

From the owner session, face the lower walnut panels in Office 1 and press E. After the panel
retracts, enter the passage and press E on the illuminated button beside the other door.
Use E on monitor 3 or the wall, and Esc, E or a click outside the display to step back.
The nine keys beside the entrance toggle zones with E and dim them with the wheel.

### Adding a connected room

1. Define bounds and a local-to-world transform in `src/config.js`. Check the near tower,
   the city sectors, the far camera and the player's collider radius before cutting a bay.
   Static architecture uses metre UVs and merges by material in `world/suite.js`.
2. Attach a group to the existing scene, register its footprint and blockers in
   `suiteColliders`, and extend the portal visibility rules in `HiddenRoom.update`.
   Keep the opening blocked until all its resources and interaction targets are ready.
3. Load detail assets from the gated root with `loadSuite`. Use the existing renderer,
   asset manager and quality tier. Give each enclosure its own material instances,
   projection bounds and PMREM. Capture just one face per animation frame, precompile
   materials and prepare raycasts before enabling the door. Dispose all acquired resources.
4. Register screens on the existing DisplaySystem, pass the local WallHost and room
   number to Computer, and register hit targets against the physical screen meshes.
   New apps belong in the shared registry. New sources use `display.setSource(texture, {fit})`.
5. Extend the tests for private routes, movement and collisions. In a desktop owner session
   use `?quality=high&stats&seed=721&weather=clear&time=day`. The HUD counts all passes,
   samples the GPU asynchronously where available, and counts visible animation frames
   longer than 33 ms while streaming and during the first opening. Inspect
   `__office.hiddenRoom.stream` and `__office.metrics.opening` for totals and maxima.

### Plug door API

`new Plug(panel, stationX, slideSign, colliders, sfx)` shares a single scalar drive across
the renderer, audio and physical leaf. `operate()` reverses the target. `update(dt, player)`
integrates acceleration at up to 1/120 s per step and checks the next footprint before
moving. `setOpen(boolean)` is for initialization and restoration. The fixed opening
collider stays in the array until p reaches 0.95. The leaf stays solid throughout.
The strike return on the original wall can close the door after it has disappeared.

### Lighting zone API

`lighting.setLevel('studio0', .25)` and `lighting.level('studio0')` access the StudioLights
controller. Indices 0–8 select cove, slats, desk, monitors, TV, base, doorway, fig and PC.
Use `lighting.studio.use('Warm Study')` to recall a preset. For a custom edit, set
`config.zones[i]` fields `on`, `value`, `hex`, `end`, `temp`, `fx`, `speed` and `dir`,
then call `sync()`. Levels and speed range from 0 to 1. Direction is 1 or −1.
The effect index follows EFFECTS. `save(name)` records a named copy. Both computers
use the same controller and a guarded browser key, `calder.studio.v1`.
Four area emitters stay registered. One additive batch supplies the paths and
low-strength falloff. A local diffuse estimate updates twice a second with a
400 ms time constant. The existing high-tier bloom pass remains shared.

### Decisions

- North faces the generated skyline. The plan's horizontal axis is mirrored across
  the west connection of Office 1. Local (x,z) maps to (−6.9−x, 1.85+z). The 4.8 × 6 m
  room sits within the tower and looks through a recessed bay. The 0.9 m clear route
  runs in front of the glass with the specified fig occupying only its corner.
- Both leaves retract 80 mm before sliding 1.15 m. The door facing Office 2 parks north.
  Its 60 mm slab clears the wall by about 20 mm. The rail stays fixed across the unseat.
  The 1.2 m hall flares at button positions. The original games display moved to a side
  return at 46% scale. Its source, session return and game code are unchanged.
- The current repository already includes the mesh chair, working game vestibule and
  a live website overlay. Office 1 keeps its original plant and live website. Office 2
  gets the fig and a read-only published tile view in saved order. Its four monitor
  faces use wallpaper until monitor 3 is engaged. Controls for both rooms share the apps.
- The PC sits on the viewer's right with the intake to the right in the glass view.
  The photos set component placement. The exact card trim, seven case-fan blades,
  hidden expansion cards and cables, headset stand, key legends and etched emblem are
  visual approximations. The tower is unlit by default. Fan animation defaults on.
  The rig uses 12° monitor steps, a 1.106 m screen centre and a 3.6 × 2.28 m rug.
- Warm Study uses 25% cove and 11% desk. Hall safety lighting stays warm even with
  the accent circuits off. Mono shares one static hue. The second glass tint defaults
  clear. Hex entry and naming use browser dialogs. The saved preset button cycles user
  presets. The environment, sensitivity, volume and master weather settings are shared.
- New surface maps are KTX2. Existing office textures and chair/TV geometry stay shared.
  Reflection probes use a daylight sky approximation at capture and intensity adjustment
  thereafter. The room uses analytic contact falloff alongside GTAO on supported tiers.
  Spill from applications is approximated by neutral light, with the wallpaper sampled
  separately. The light strips use additive geometry and the existing bloom pipeline.

### Regenerating the studio

From `office/`, use Blender 4.3 with the glTF exporter and the same meshopt toolchain.
The texture generator requires Python with NumPy, SciPy and Pillow. Keep the two Basis
transcoder files from the installed three package in `build/`.

```sh
blender -b -t 4 -noaudio --factory-startup --python-exit-code 1 --python tools/studio.py
for f in assets/models/raw/studio*.glb; do
    gltfpack -i "$f" -o "assets/models/$(basename "$f")" -cc -kn -km -kv -vtf -vp 16
done
python tools/studio_maps.py /path/to/basisu
npm run build
```
