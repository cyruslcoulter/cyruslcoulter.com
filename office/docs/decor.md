# Decor brief: making the offices feel lived in

## What real offices do (research, Dec 2026)

- **Floating wood shelves** over a desk or along a bare wall, styled rather than filled.
  Stylists group objects in odd numbers (threes and fives), mix upright books with
  horizontal stacks, put a small object on top of a stack, keep taller pieces to the
  sides and leave a third to a half of each shelf empty so it reads calm, not cluttered.
  (Wayfair, Homes & Gardens, Livingetc, Apartment Therapy shelf-styling guides.)
- **Plants on shelves and in corners**: trailing or leafy plants soften shelving;
  low-light office staples are ZZ, snake plant, pothos/arrowhead vine and money tree,
  with a larger floor plant to anchor a corner. (WeWork, Home Depot, Almanac plant guides.)
- **Warm materials and soft seating**: wood, leather, textiles and a rug under a seating
  group; a reading chair with a side table by the window.
- **Gaming rooms**: a lounge facing the screen, floating shelves for collectibles and
  gear, plants to balance the tech, wall art that is not gaming-themed.
  (Angi, Homes & Gardens, Home Depot gaming-room guides.)

## Quality bar

Only photoscanned, physically based assets with their own base colour, roughness and
normal maps (Poly Haven, CC0). Rejected: anything ornate, rustic or kitsch that clashes
with the modern rooms (Victorian/gothic furniture, chesterfields, figurines), low-poly
or untextured items, and the whale statue (1.4 m, out of scale for a shelf).

## Pipeline

1. `tools/decor.py` (Blender as a module): imports the 2K glTF scans, keeps one variant
   of multi-variant plants, plants pot-less scans into planters built with the engine's
   shared UHD planter/soil/ceramic materials, sizes textures to their screen footprint
   (furniture and plants 2K, shelf props 1K), grounds every model at its footprint
   centre, and bakes 30 hand-picked books (layered cover + wear shader) into one atlas
   (colour 2048 x 4096, roughness and normal 2048).
2. `tools/pack_decor.mjs`: textures to KTX2, ETC1S at maximum quality for colour and
   roughness, UASTC for normals (at half the colour resolution); meshes quantized and
   meshopt-compressed. Video memory per texel drops from 4 bytes (decoded WebP) to
   0.5 to 1 byte, so about 70 textures stay around 150 MB on the GPU instead of ~1 GB.
3. `src/world/decor.js` places everything; the studio gets private material copies so
   it is lit by its own probe, box-projected reflections and the RGB/window bounce patch.

## Layout

Office 1: two staggered walnut shelves on the walnut wall above the desk (books, vases,
shell, camera, succulent, fern, photo frame); a mid-century lounge chair with a side
table by the east glass, a tall potted plant beside it; an arrowhead vine at the north
glass; a station clock over the entrance.

Office 2: two leather armchairs and a glass coffee table with a chess set facing the
TV on a rug; a slatted walnut credenza on the east wall (console, vases, calathea,
books, carved elephant) under an original abstract print; two floating shelves north
of the hall door (books, cassette player, vase, succulent, photo frame); a money tree,
an arrowhead vine and a tall potted plant; a clock over the hall door.
