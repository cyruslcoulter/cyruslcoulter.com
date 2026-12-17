# Interactive Office — Phase 1

A first-person, physically based executive corner office about 70 storeys above a
fictional 2046 city. Desktop only. Development entry: **Edit Layout → Office**
(opens `/office.html` in a new tab).

## Layout

| Folder | Contents |
| --- | --- |
| `src/` | Engine source (ES modules, bundled with three.js into `build/office.js`) |
| `src/config.js` | Room dimensions, furniture positions, player metrics, quality tiers |
| `src/engine/` | Renderer + post chain, asset registry, materials, first-person controller |
| `src/world/` | Architecture, lighting circuits, reflection probes, displays, exterior, furnishings |
| `src/ui/` | Loading line, entry/Escape menu, single-dot crosshair |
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

## Extension points for later phases

- **City (Phase 2):** replace `Exterior.city` in `src/world/exterior.js`; sky, haze and
  the sky reflection probe stay.
- **Weather / time of day:** `LightingRig.setSunDirection()`, `setLevel(circuit, level)`,
  `Exterior.sky` uniforms and `Exterior.haze`. Re-run `EnvironmentProbes.build()` after a
  large lighting change.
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
Append `?stats` to the office URL for an fps / draw-call readout, or `?quality=low|medium|high|ultra`.
