# Solstice · Sunmarket

The Sunmarket architecture, scenery and materials below are distributed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). All assets are served by this site. The game has no third-party asset requests or runtime API keys.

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

## Solstice armory

The first-person assemblies, gloves and optics come from the [Ironline asset tree](https://github.com/cktang88/3d-fps/tree/a419182a64e71af864233a0122cf9914eec34ec0/public/assets/models) and its [credit ledger](https://github.com/cktang88/3d-fps/blob/a419182a64e71af864233a0122cf9914eec34ec0/README.md#credits--licences). The following art is [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/) unless marked CC0. The original authors retain copyright. The source rigs adapt the grip poses, geometry, markings and skinning, with baked occlusion. Solstice repacks the glTF, reduces some texture sizes, adjusts materials, combines attachments and magazines, splits connected trigger and bolt parts, animates the poses, bakes inventory images and simplifies the resulting meshes for world use. These credits cover the rig files, arm maps, armory.bin and armory.webp. No third-party animation clips are included.

- Gloved arms: "Fps arms" by bumstrum (DJMaesen) — https://sketchfab.com/3d-models/fps-arms-9452ce4cddde4110a4fd73e555a8e412
- Arm rig and grip templates by ccransh: "FPS AK-74m animations"
  (https://sketchfab.com/3d-models/fps-ak-74m-animations-94be8385c402474cacd39bc096c6ca14), "FPS pistol animations"
  (https://sketchfab.com/3d-models/fps-pistol-animations-0d7a343dcb6f401197a73c91aee93f6d), "FPS animations sniper
  rifle" (https://sketchfab.com/3d-models/fps-animations-sniper-rifle-c15ae8393d824f5b929e3f69691cdd31).
- Remington 870: "FPS Arms remington (shotgun)" by ccransh, 870 by tris09 —
  https://sketchfab.com/3d-models/fps-arms-remington-shotgun-e68ef617fe8a48cca8610d016ffd5881
- M4A1: "M4A1" by Firewarden — https://sketchfab.com/3d-models/m4a1-40d8ef818c7549a896371cbb1f64fec6
- SCAR-L: "FN Scar-L Assault Rifle" by Hitansh_3DArtist — https://sketchfab.com/3d-models/fn-scar-l-assault-rifle-ea1823de59684fd596d9f6726382f948
- MP5A5: "MP5 Submachine Gun" by Rotuma — https://sketchfab.com/3d-models/mp5-submachine-gun-a73b61932a0e4eecb5db5c63c158aa24
- VSS: "Special Sniper Rifle VSS Vintorez" by ArmsMuseum — CC0 — https://sketchfab.com/3d-models/special-sniper-rifle-vss-vintorez-4d5d8c1b7b79429abfa4816f18330089
- M24: "M24 Bounty Hunter Sniper Rifle" by Naudaff3D — https://sketchfab.com/3d-models/m24-bounty-hunter-sniper-rifle-d40e74e2259549f5b025807163f1028c
- AWM: "AWM" by erhanmatur — https://sketchfab.com/3d-models/awm-bacc05ad5c074c9daa3aa7ca02766a6c
- P226: "Sig Sauer P226" by Alexcanot — https://sketchfab.com/3d-models/sig-sauer-p226-e3d4f1ab22f342f4a0891743353c114c
- M1911: "M1911 pistol" by egorbelous — https://sketchfab.com/3d-models/m1911-pistol-80a0b8a6c4314da4a7b3a7cfe6cec1d4
- Red dot: "Generic Red Dot Scope / Rifle Attachment Lowpoly" by valterjherson1 — https://sketchfab.com/3d-models/generic-red-dot-scope-rifle-attachment-lowpoly-8bf2794c30d04fa0aed1e3df92cd8a9e
- Holographic: "EoTech EXPS3-0 Holographic Weapon Sight Lowpoly" by valterjherson1 — https://sketchfab.com/3d-models/eotech-exps3-0-holographic-weapon-sight-lowpoly-45e4fcdfb1b34756ab9e866564a12f66
- 3.5x scope: "Advanced Combat Optical Gunsight | Game Ready" by Argentavisss — https://sketchfab.com/3d-models/advanced-combat-optical-gunsight-game-ready-4675fc83ccc54c018d4d03ee1709e8f5
- Sniper scope: "Nightforce ATACR 4-20x50 F1 Riflescope" by ense7en — https://sketchfab.com/3d-models/nightforce-atacr-4-20x50-f1-riflescope-2ae2ddbc7ee049e3afcc3117f4ce6aa5

### Additional models, textures and sounds

- The AK uses the Ironline adaptation of the [Operation Steel Tide](https://github.com/AetherRadar/operation-steel-tide) model. Underlying guns by nisu, taradavies and Quaternius (Ultimate Guns) are CC0. The project edits are MIT.
- The field knife is Kenney's smooth knife from the Weapon pack, retrieved via [Shooter Asset Library](https://github.com/Touhid-HZ/shooter-asset-library/blob/1009454e3be1490de7e25a14191a3f3248b06a6d/ATTRIBUTION.md), with a new material split and UVs. The Tempest magazine uses [Flat Guns West](https://opengameart.org/content/cc0-flat-guns-west), auto shotgun. The blade uses [ambientCG Metal049A](https://ambientcg.com/view?id=Metal049A). Both the magazine donor and steel maps came through [FPS Asset Kit](https://github.com/petroulacl/fps-asset-kit/tree/a19b7458a593598211c95ec46ef4eb4b6d1f94d7). All are CC0.
- Powder sheet from Kenney Vleugels, [Particle Pack](https://kenney.nl/assets/particle-pack), CC0. The five muzzle images, smoke and spark were packed as WebP.
- The MP3 bank is cut, normalized, faded, resampled and indexed from [Ironline audio](https://github.com/cktang88/3d-fps/tree/a419182a64e71af864233a0122cf9914eec34ec0/public/assets/audio). The [Free Firearm Sound Library](https://github.com/buddingmonkey/FreeFirearmsSFXLibrary) supplied shots and mechanical sounds, with edits via Operation Steel Tide. [Kenney](https://kenney.nl) supplied the impact and interface sounds. Source recordings are CC0.

See [code licences](solstice-licenses.md) for runtime components and notices.
