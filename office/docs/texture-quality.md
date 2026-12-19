# Texture quality brief

A standing brief for every texture and material change in the office, Office 2 and the
city. Read it before touching a material. The test is a still frame next to a
photograph of the real material, at the distance the visitor actually sees it from.

## What "best in class" means here

Current real-time work (Unreal/Unity archviz, Microsoft Flight Simulator 2024, the
better three.js product viewers) shares a short list of habits:

1. **Scanned source, not synthesised.** Albedo, normal and roughness come from
   photogrammetry or calibrated scans (Poly Haven, CC0), never from noise functions.
   Procedural work is reserved for *variation on top of* a scan.
2. **Correct physical scale.** Every set carries its real-world size in metres
   (`textures.json`). A plank is a plank wide, a concrete pore is a pore. No
   "repeat 4x because it looked fine".
3. **Matched texel density.** Surfaces that meet (floor and wall, desk top and edge)
   should resolve detail at the same rate. Target ~512 px/m for walls and floors seen
   from 1-4 m, ~1024 px/m for things within arm's reach (desk, chair, keyboard).
4. **No visible repetition.** Large surfaces break tiling with stochastic or hex-tiled
   sampling (Heitz and Neyret 2018; Mikkelsen 2022, "Practical Real-Time Hex-Tiling"):
   each region of the surface samples the texture at a random offset and rotation, and
   the regions blend. Normal maps are where this matters most.
5. **Macro variation.** A second, much larger, low-frequency layer of tone and
   roughness variation (dirt, sun-fade, trowel marks, wear paths) so a 6 m wall never
   reads as one 2 m tile repeated three times.
6. **Roughness is the material.** Most "CG look" is flat roughness. Every surface
   gets a scanned roughness map; glossy surfaces get micro variation (smudges,
   fingerprints) in roughness only.
7. **Albedo in measured ranges.** Nothing darker than ~0.03 or brighter than ~0.85
   linear except emitters. Walnut ~0.05-0.12, concrete ~0.25-0.35, white paint ~0.8.
8. **Ambient occlusion in crevices.** Use the scan's AO channel for the
   micro-crevices and keep baked or contact AO for the macro.
9. **Sharp at grazing angles.** Full anisotropic filtering (16x), trilinear
   mipmaps, and no normal-map shimmer at distance: fade normal strength with mip
   level or distance.
10. **Linear workflow.** Colour maps in sRGB, data maps (normal, ORM) linear; channel
    pack AO, roughness and metal in R, G and B (glTF ORM).
11. **Deliverable size.** WebP for this pipeline (already wired and cached). 2K for
    walls and floors, 1K-2K for furniture, 512 for small props. Budget: keep the whole
    office under ~40 MB of texture downloads; KTX2/Basis is the next step if VRAM bites.

## How to check

- Render a close (0.5 m), a mid (2 m) and a far (6 m) view of each changed surface,
  at noon and at night.
- At the far view, squint: no grid of repeats may be visible.
- At the close view, there must be detail at the pixel level: pores, grain, fibres.
- Compare against a reference photograph of the real material and note the
  differences before calling it done.

## City texture changes

The city is seen from 30 m (nearest roofs and towers) to several kilometres, almost
always from above, so scanned detail is used where it can be resolved and the
weathering that survives distance is procedural and macro-scale. Code:
`src/city/detail.js` (loader + shared GLSL) and the facade, ground and detail
shaders in `src/city/materials.js`.

### Scans (Poly Haven, CC0)

Nine 1k scans, box-filtered to 512 px and packed into two texture arrays (one
layer per material, one download each, ~1.3 MB in total):

| layer | scan | tile (m) | used for |
|---|---|---|---|
| CONCRETE | `concrete_wall_008` | 2.71 | precast panels, residential, parapets, overruns, garages, river banks |
| STONE | `sandstone_blocks_04` | 3.0 | limestone/stone cladding, residential stone, riverside promenade |
| BRICK | `red_brick` | 1.4 | masonry towers (70 %), some residential |
| METAL | `corrugated_iron_02` | 2.7 | plant screens (ribs laid horizontal = louvre blades), casing tops |
| ASPHALT_AERIAL | `aerial_asphalt_01` | 30 | roads, crossings, lots: sealed cracks, tyre marks, patch seams |
| ASPHALT | `asphalt_02` | 3.0 | close aggregate and fine cracks on the same surfaces |
| PAVING | `concrete_floor_worn_001` | 3.0 | sidewalks, TPO mottling, roof pavers, plant/coping grime |
| GRAVEL | `gravel_stones` | 2.0 | roof ballast, rail ballast |
| BITUMEN | `bitumen` | 20 | EPDM/bitumen roofs (lap seams), TPO streaking |

- `office/assets/textures/city_detail_color.webp` (512 x 4608, 0.75 MB): albedo as a
  per-channel ratio to the scan mean (x0.4, sRGB), scan AO baked in as cavity, the
  tile-scale blotches partly high-passed (periodic FFT Gaussian) so a tile never
  reads as a repeat. A ratio, not a colour: each building keeps its own tint and
  the far mips average to exactly 1, so distant towers keep their tone.
- `office/assets/textures/city_detail_data.webp` (0.59 MB): RG = GL tangent normal,
  B = 0.5 + roughness deviation from the scan mean (roughness stays calibrated per
  material in the shader; the scan only adds variation).
- Packing recipe: download `<id>_{diff,nor_gl,rough,ao}_1k.jpg`, `reduce(2)` (box
  filter, tiling-safe), sRGB->linear, `alb *= 1 - k + k*ao`, divide by a periodic
  Gaussian low-pass (sigma 48 px) to the power 0.35-0.8 per layer, divide by the
  mean, encode; stack layers vertically in the order of `DETAIL_LAYERS`.
- Loaded with `fetch` + `createImageBitmap` (no premultiply, no colour conversion),
  unpacked into two `DataArrayTexture`s with trilinear mips and 8x anisotropy.
  Neutral 1x1 layers are bound until they arrive and stay bound if the download
  fails, so the city can never break on a missing file. VRAM: ~25 MB.

### Sampling rules

- All lookups use `textureGrad` with gradients taken in uniform control flow (the
  style branches diverge, where implicit derivatives are undefined).
- Large areas (roads, sidewalks, gravel, TPO) use `cityDetail2`: the same layer at
  a second scale, rotated 37 degrees, blended by a 50 m noise mask, so no grid of
  repeats survives. Roofs get a per-building offset and run along the building axis.
- Normal detail fades out once its features drop below a pixel (`detFade`); albedo
  and roughness fade through the mips. A shimmer test (2 cm camera shifts from the
  office, per-pixel difference) measured slightly *less* frame-to-frame change than
  before (mean 0.27 vs 0.33 on the east view), because the aliasing procedural
  louvres were replaced by the filtered metal scan.

### Per surface

- **Facades (opaque):** tile sizes snap to whole repeats per floor and bay, so the
  scan's joints register with the window grid. Concrete and stone are panels: each
  panel samples its own random piece of the scan (the uv jump sits on a sealed
  joint, drawn with `aaLine`), with +-10 % panel-to-panel tone. Brick and metal
  run continuously. Bright palette entries are compressed (luminance above 0.42)
  into the measured 0.3-0.5 range so sunlit faces keep texture instead of clipping.
- **Weathering:** a dark tongue under every sill that continues past the head of
  the window below (strength per window and per building "age"), long soot
  curtains (4 m wide, ~80 m long) that still read from a kilometre, broad 30 m
  tonal drift, a splash/soot zone over the first ~4.5 m, plus the existing fine
  streaks and per-floor drift. All averaged once windows go sub-pixel.
- **Curtain walls:** spandrels are now opaque shadow-box glass (darker, smoother,
  more mirror-like than vision glass, no room behind) and mullions anodised
  aluminium. Panes keep their tilt and tint drift and add an IGU pillow bow (sign
  per building), roller waves (0.31 m pitch, faded with distance), a haze film
  thickening toward the bottom of each pane, and a per-floor/per-bay tilt that
  survives when single panes are sub-pixel.
- **Window dressing:** office roller blinds and venetians (slats filtered with
  `aaLine`), residential curtains drawn from the jambs with folds; three fabric
  colours; lit rooms glow through them at night.
- **Roofs:** TPO 0.50 with worn-concrete mottling and bitumen streaking, welded
  seams and heavier dirt; gravel from the scan (two-scale); EPDM/bitumen with the
  scanned lap seams along the building axis; pavers 0.34 with scan grain; plant
  casing tops in galvanised steel. Normals fade beyond ~10 cm per pixel.
- **Streets:** aerial + close asphalt scans (base albedo 0.06-0.09), utility-cut
  patches with sealed edges, an oil drip line per lane, lane and crosswalk paint
  worn by the wheel paths and the aggregate. Sidewalks: worn-concrete scan, 1.5 m
  slabs with per-pour tone. Promenade: stone flags. Rail ballast: gravel scan.
- **Plant, copings, fins, cranes (detail material):** worn-concrete grime and
  roughness projected on each face's dominant plane; light casings compressed to
  ~0.5 albedo.

### Cost

- Download +1.34 MB, VRAM ~25 MB (two 512 x 512 x 9 RGBA8 arrays with mips).
- No new draw calls, attributes or geometry. Fragment cost: walls 2 fetches, roofs
  2-6, paved ground 6-8, other ground 0-4, plant 2. Asphalt is only sampled on
  paved kinds.

## Integration notes (Office 1, Office 2 and city merged)

- GPU texture memory with both offices and the city loaded was ~449 MB. Roughness/AO
  maps (floor, wall, walnut) and the Office 2 paint set were cut to 1024 px: roughness
  and fine stipple are low-frequency enough that 2048 px bought nothing visible.
  Keep albedo and normal at 2048 on the big surfaces. If a tool regenerates these
  sets at 2048, downsize the ORM again.
- Floor: concrete_floor_01 at 1.2 m with contrast 0.32 and a 1.1x highlight knee. At
  2 m and higher contrast the aggregate read as terrazzo chips, not ground concrete.
- The first high-quality frame takes ~9 minutes in the headless software renderer
  (shader compilation), so QA renders need a timeout well above 600 s. This is not a
  crash; a real GPU compiles the same shaders in about a second.
