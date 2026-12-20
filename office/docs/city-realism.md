# Calder realism brief

The working prompt for every change to the city's buildings. Read it before touching
`src/city/buildings.js` or the facade/roof shaders.

## What the office actually sees

The office is high up, so most of the view is **looking down**. Roofs, parapets and rooftop
equipment fill more of the frame than facades. In overcast weather (the common case),
direct sun doesn't help with shape. Realism has to come from **material variety, small-scale
geometry that casts its own darkness, and glass that reflects the sky unevenly.**

## Why the old city read as "floating flat things"

1. **Bare roofs:** one flat grey cap, flush with the facade edge, no parapet and almost no
   equipment. Real roofs are the busiest surfaces in a city.
2. **Glass with perfectly planar panels:** one smooth reflection per face. Real curtain walls
   reflect the sky in a patchwork, because every pane is slightly out of plane.
3. **No depth cues on facades:** no shadow under the slabs, no window reveals, nothing
   darkening at street level, no grime. Every face is evenly lit, so the volumes look
   cardboard.
4. **Uniform materials:** stone has no brick or coursing up close, and concrete and panel
   buildings have no weathering streaks.

## Rules (in priority order)

### Roofs (near and mid tiers)

- Every flat roof has a **parapet**: an upstand about 1.1 m high and 0.3 m thick, with an
  inner face and a light metal coping. It gives a dark inside edge, which is the strongest
  "this is a real roof" cue from above.
- **Roof membrane**, chosen per building:
  - white or light-grey TPO with heat-welded seams every 3 m
  - grey river-gravel ballast
  - black EPDM or bitumen with lap seams
  - concrete pavers on pedestals in a 0.6 m grid

  All of them get ponding stains, dirt blotches, darkening at drains, and a wet sheen in
  rain.
- **Plant, near tier**, a believable mix laid out on a loose grid away from the edge:
  - the penthouse or elevator overrun, with louvres
  - stair bulkheads with a door
  - packaged rooftop HVAC units in rows, each with dark round fans on top
  - cooling towers: louvred boxes with large fan shrouds
  - duct runs and pipe racks joining them
  - skylights
  - solar arrays (tilted, rows, on low and mid roofs)
  - satellite dishes, masts and building-maintenance (BMU) rails on towers
- **Mid tier** keeps the parapet and one or two big equipment volumes. The far tier stays
  massing only.

### Facades

- **Curtain walls:**
  - each pane gets its own small normal tilt (≤ ±1.5°), so the sky reflection breaks up per
    pane
  - a slight tint variation from pane to pane
  - a dark shadow line under every spandrel and slab edge
  - mullions catch light up close
- **Punched windows** (masonry, residential): recessed. The glass is darker near the head
  and jambs, with less reflection. The sill and head lines throw a short shadow.
- **Masonry:** brick courses (0.075 m × 0.225 m with mortar) when resolvable, fading to the
  average colour with distance. Vertical rain-streak grime below sills.
- **Weathering:** concrete and panels get soot streaks and per-floor tint drift.
- **Ground contact:** the facade darkens over the first ~25 m above the street (canyon
  occlusion).
- **Distance:** never let sub-pixel detail alias. Every pattern fades to its average once
  its period is under about 4 px. Hash inputs must be flat varyings (no interpolated seeds).

### Lighting and colour

- Albedos stay physically plausible: concrete 0.3–0.45, white membrane 0.6–0.7, gravel
  0.25–0.35, dark glass 0.04–0.1.
- No new lights. The rooftop clutter shades itself through the existing sun, cloud and
  city-shadow terms and through its own dark fan wells and louvres.

## Budget

- The near tier can roughly double its triangles. Mid tier stays under +20%.
- No new draw calls per building; everything goes into the existing sector buckets.
- The shader stays a single pass. Texture fetches are limited to the two shared scanned-detail
  arrays (see "City texture changes" in `texture-quality.md`), sampled with explicit gradients.

## References

- Krecklau & Kobbelt: per-pixel procedural facades with interior ray casting, and 3D detail
  instanced where it is visible (graphics.rwth-aachen.de, Eurographics 2013).
- Esri CityEngine → Unreal workflow: real-time city realism comes from depth and shadow
  elements (window frames, interior walls behind glazing) layered onto simple volumes.

## Night (Calder after dark)

What real skylines do after dark, and how the city follows it:

- **Offices empty in stages, not whole floors at once.** Controls switch a floor quadrant
  at a time, tenants work late on some floors, and cleaning crews work through the
  evening (most office lights are off once cleaners finish, around 11 pm). The facade
  shader lights offices by zone (12-24 m of facade) with a per-floor tenant bias, runs a
  cleaning crew up through about half the towers (a floor every 2.5 min, `uClean`,
  7-11 pm), and leaves ~7% lit after midnight (security, stairs, the odd late tenant).
- **No regular stripes.** Floor and zone randomness uses an integer lattice hash:
  `fract(k * c)` hashes of a row index are quasi-periodic and lit every few floors.
- **Fixture colour by building:** neutral LED, cool LED, older fluorescent (green cast) or
  warm lamps, drifting zone to zone. Homes: mostly warm lamps, some LED, and a TV's
  cool flicker in a few living rooms.
- **Street lighting is white LED.** Cities have largely replaced orange sodium with LED
  (LA settled on 3000 K after complaints about 4000 K). City streets use 3000 K and are a
  little brighter; the riverside expressway keeps sodium, so the contrast reads.
- **Landmark crowns follow a lighting calendar**, as the Empire State Building does:
  signature white by default, holiday colours in horizontal tiers (December red/green,
  New Year gold, Valentine's, St Patrick's, July 4th, Halloween, Thanksgiving), set from
  today's date (`crownColors` in `src/city/index.js`). Ordinary tower tops: some owners
  wash them in signature white.
- Rejected: festoon string lights over roof gardens (the roofs carry plant, so strings
  would cross cooling towers, and at the office's distance they are a pixel).
