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
