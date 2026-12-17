# Solstice · Sunmarket

The following art is distributed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). All assets are served by this site. The game has no third-party asset requests or runtime API keys.

## Materials

[Poly Haven](https://polyhaven.com/license) provided the 1K diffuse, OpenGL normal and ARM textures for these four materials.

| Source | Game files |
| --- | --- |
| [Rectangular Paving](https://polyhaven.com/a/rectangular_paving) | limestone |
| [Worn Plaster Wall](https://polyhaven.com/a/worn_plaster_wall) | patina |
| [Brown Planks 03](https://polyhaven.com/a/brown_planks_03) | timber |
| [Patterned Cobblestone](https://polyhaven.com/a/patterned_cobblestone) | sett |

The WebP base maps include baked material occlusion. The matching `-normal.webp` files store tangent-space X and Y in red and green, with surface roughness in blue. The fragment shader reconstructs the perturbed normal. Keep these textures free of color grading.

## Models

[Quaternius, Fantasy Props MegaKit](https://quaternius.com/packs/fantasypropsmegakit.html) contributed the wooden crate, barrel, bench, cart, stall, two vases, bag, bottle shelf, large table, chair, fruit crate, wall lamp and pan, with furniture, metal, props and cloth trim sheets.

[Quaternius, Textured LowPoly Trees](https://quaternius.itch.io/textured-lowpoly-trees) contributed Tree 2 and Tree 5, bark and foliage. Source downloads came from the [CC0 mirror](https://github.com/zuujis-cc0/opengameart-quaternius-3d-art).

The models were triangulated, reoriented to Z-up, indexed and quantized into `market-props.bin`. Props use a shared 2048-pixel texture sheet in `bazaar.webp`, warm color adjustments and individual tints. The operators use a separate custom joint rig.

Each mesh uses little-endian unsigned 16-bit words, in the order defined in `market-props.js`. Four header words give the vertex count, index count, width/height and depth/height. Both ratios use a scale of 10,000. Each vertex contains normalized XYZ, a 3-bit material ID packed above a 13-bit U coordinate, and a 16-bit V coordinate. Local triangle indices follow each vertex block.
