# Asset provenance — Interactive Office

Every asset shipped with the office is listed here with its origin and licence.

## Libraries (bundled into `build/office.js`)

| Asset | Version | Licence | Use |
| --- | --- | --- | --- |
| three.js (core + addons: GLTFLoader, meshopt decoder, EffectComposer, GTAOPass, UnrealBloomPass, OutputPass, Sky, RectAreaLight uniforms, RoundedBoxGeometry, BufferGeometryUtils) | 0.187.0 | MIT | Rendering |
| meshoptimizer decoder (via three addons) | bundled with three 0.187.0 | MIT | GLB geometry decompression |

## Build tools (not shipped)

| Tool | Version | Licence |
| --- | --- | --- |
| Blender as a Python module (`bpy`) | 5.3.1 | GPL-3.0-or-later (tool only; output models are ours) |
| gltfpack | 1.3.0 | MIT |
| esbuild | 0.28.2 | MIT |
| NumPy, OpenCV | — | BSD / Apache-2.0 |

## Textures (`assets/textures/`)

All generated procedurally by `tools/gen_textures.py` for this project (no third-party
imagery). Owned by the site author.

| Set | Physical size | Maps |
| --- | --- | --- |
| `floor_concrete` | 2.0 m | albedo, normal, ORM |
| `wall_concrete` | 2.0 m | albedo, normal, ORM |
| `ceiling_concrete` | 2.0 m | albedo, normal, ORM |
| `walnut` | 0.6 x 2.4 m | albedo, normal, ORM |
| `rug_wool` | 0.4 m | albedo, normal, ORM |
| `brushed_metal` | 0.4 m | normal, ORM |
| `powder_coat` | 0.25 m | normal, ORM |
| `chair_mesh`, `chair_fabric`, `felt` | 0.12–0.2 m | albedo, normal, ORM |
| `leaf_0..2` | per leaf (UV 0–1) | albedo + alpha, normal, ORM |
| `mulch` | 0.3 m | albedo, normal, ORM |

## Models (`assets/models/`)

Modelled procedurally in Blender by `tools/model_props.py` for this project, then
compressed with `tools/pack_models.sh`. Owned by the site author.

`desk_set.glb` (desk, monitor pair and arm, keyboard, mouse, desk mat, notebook, pen,
mug, phone), `chair.glb`, `television.glb`, `plant.glb` (Strelitzia nicolai and
planter), `hardware.glb` (door lever, downlight trim).

## City (Phase 2)

Generated procedurally in the browser by `src/city/` (original code for this project):
street plan, buildings and landmarks (Meridian Tower, Lakeshore Trust Center, Harbor
Twins, Calder Spire, Columbia Building, Confluence Sky Gardens, Pearl River Center),
roads, bridges, rail, water, trees, traffic and aircraft. No third-party models,
textures or data. The architecture is original; the influences named in the brief
(Shanghai, Shenzhen, Guangzhou, Chongqing, Chicago, New York, Singapore) are stylistic
only, and no real building is reproduced.

## Runtime content

- Display images: the homepage background currently published through `/api/layout`
  (the site owner's own content). Falls back to the site's existing `/sunset.webp`.
- Sky: analytic Preetham sky model (three.js `Sky`), no image.

## Third-party libraries considered but not used in Phase 1

Poly Haven and ambientCG (both CC0) were the first choice for scanned materials and HDR
skies, but the build environment's network blocks those hosts. Replacing the procedural
sets with CC0 scans is a drop-in change (same file names and `textures.json` sizes).
Record each scan's asset page URL here if that happens.

## Phase 3 environment

- The atmospheric scattering and gradient noise functions use the existing [Three.js Sky](https://threejs.org/docs/pages/Sky.html) in three 0.187.0, MIT. The project supplies the layered cloud projection, shadow field, precipitation, water and city shader changes. Retain the Three.js license with the bundle.
- Considered [Takram's volumetric clouds](https://github.com/takram-design-engineering/three-geospatial/tree/main/packages/clouds). The office uses local coordinates and two depth ranges. The layered approach shares the existing renderer and avoids a geospatial pipeline and a full-screen march.
- Reviewed [Codrops RainEffect](https://github.com/codrops/RainEffect). These drops are original instanced geometry on the two office walls. No Codrops code, textures or audio are distributed.
- All environmental audio is synthesized at runtime with [Web Audio](https://developer.mozilla.org/en-US/docs/Web/API/PannerNode). No recordings, third-party audio libraries, music or external asset requests were added.

## Office 2

The owner supplied a floor plan and two interior PC photographs. They informed placement
and proportions only. The photos and plan are excluded from the build and repository.
All five new GLBs come from the project's `tools/studio.py` Blender geometry, processed
with gltfpack. Product names and simplified markings identify the equipment shown.

| Runtime asset | Source |
| --- | --- |
| `studio_desk.glb` | Project-designed walnut desk, generic 27-inch bezels, dual gas arms, peripherals, stand, speakers and wiring |
| `studio_pc.glb` | Original geometry based on the owner photos and listed components. No downloaded CAD or logos |
| `studio_fig.glb` | Seeded branches, violin-shaped leaf meshes with vein geometry, planter and pebbles |
| `studio_rail.glb`, `studio_hangers.glb` | Original rollers, rail, dampers, plates and fastening hardware |
| `studio_stipple.ktx2`, `studio_coat.ktx2`, `studio_tray.ktx2` | Project `tools/studio_maps.py`, seeded height field, coating ORM and projected tray occlusion bake. Basis Universal UASTC with full mip chains |
| `basis_transcoder.js`, `basis_transcoder.wasm` | [Binomial Basis Universal](https://github.com/BinomialLLC/basis_universal) from three 0.187.0 examples, Apache 2.0. See `build/basis-LICENSE.txt` |
| Other visible materials and sounds | Existing Office 1 PBR sets, chair, TV and site wallpaper system. Procedural glass, gypsum, contact falloff, LED paths, color controls, Web Audio carriage and early reflections are project code |

Product references used for sizing or appearance include the [Phanteks XT Pro](https://phanteks.com/product/xt-pro-black/),
[Shadow Wings 2](https://www.bequiet.com/en/lp/shadowwings2),
[Peerless Assassin 120 SE](https://www.thermalright.com/product/peerless-assassin-120-se/),
[MSI Ventus 3X](https://www.msi.com/Graphics-Card/GeForce-RTX-4070-Ti-SUPER-16G-VENTUS-3X/Specification),
[Keychron K5 QMK](https://www.keychron.com/collections/mechanical-keyboards/products/keychron-k5-qmk-wireless-mechanical-keyboard-version-2),
[HyperX Pulsefire Haste](https://supportcenter.hyperx.com/eu_ES/articles/pulsefire-haste/hyperx-pulsefire-haste-specifications/68d6917a7579af534d677480),
[Creative Pebble](https://en.creative.com/p/speakers/creative-pebble) and
[Meta Quest 3](https://www.meta.com/quest/quest-3/). Dimensions for obscured details
and accessories use the owner scale references or visual estimates.
