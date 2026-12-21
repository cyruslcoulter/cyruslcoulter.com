# Clouds

## Volumetric (screen, `src/weather/volumetric.js`)

A cloud slab between the weather's cloud base and top, raymarched in a reduced-
resolution pass before the city pass; the sky shader composites it.

- **Where cloud forms:** the shared advected weather field (`clouds.js`, `massAt`) plus
  the weather's cloud amount. The same field casts the cloud shadows on the city and
  drives the light meter at the desk, so the sky and the ground keep agreeing.
- **Shape:** tileable 3D noise from `tools/cloud_noise.py` (`assets/textures/cloud_noise.bin`):
  a Perlin-Worley volume (64^3, plus three Worley octaves to erode it) and a Worley
  detail volume (32^3). Wispy bases and billowing tops come from inverting the detail
  with height (Schneider, *The real-time volumetric cloudscapes of Horizon Zero Dawn*,
  SIGGRAPH 2015).
- **Type follows the weather:** rounded fair-weather cumulus (~1.1 km deep), a flatter
  stratus deck as the cover closes in (~650 m), deep dark-based cloud when it rains
  (~2.6 km).
- **Light:** Beer-Lambert toward the sun (six samples), with a softer second term
  standing in for multiple scattering; a two-lobe Henyey-Greenstein phase (silver
  lining toward the sun); a "powder" term that darkens thin edges facing the sun; sky
  and ground ambient by height. At night the moon is weak and the base is lit by the
  city's glow. Lightning flashes light the cloud from inside.
- **Cost:** half resolution on ultra/high (48/40 steps), a third on medium (28), off on
  low (flat deck). Interleaved-gradient jitter is accumulated over frames with a
  rotation-only reprojection (the clouds are kilometres away).

## Flat deck (fallback and reflections)

The sky shader keeps the old projected deck for the low tier and for every cube-map
capture (reflection probes cannot read a screen-space result). `Environment.flatClouds`
switches it on around probe bakes.
