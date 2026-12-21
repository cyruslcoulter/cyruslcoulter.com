// Architectural layout for the Phase 1 executive office. All units are metres.
// Three.js world axes: +Y up, origin at the centre of the finished floor.
//
//          N (z = -2.4)  glass  ───────────────┐ plant (NE glass corner)
//   desk ┌──────────────────────────────────────┤
//  (NW)  │                                      │
// walnut │               rug                    │ glass  E (x = +2.7)
//  wall  │                                      │
//  W     │ [concealed door]                     │
//  x=-2.7│                                      │
//        └─[entrance]───────[ 98" display ]─────┘
//               S (z = +2.4) architectural concrete wall
//
// The office sits roughly 70 storeys (~280 m) above street level.

export const ROOM = Object.freeze({
    minX: -2.7, maxX: 2.7,       // 5.4 m between the walnut wall and the east glazing
    minZ: -2.4, maxZ: 2.4,       // 4.8 m between the north glazing and the concrete wall
    height: 3.0,                 // finished floor to concrete soffit
    floorAboveStreet: 300,       // ~70 storeys
});

export const GLAZING = Object.freeze({
    northPanels: 4,              // 1.35 m modules
    eastPanels: 4,               // 1.20 m modules
    mullionFace: 0.05,           // narrow matte-black steel mullions
    mullionDepth: 0.14,
    headHeight: 0.06,            // head and sill channels
    sillHeight: 0.04,
});

export const WALNUT = Object.freeze({
    module: 0.6,                 // panel width; reveals land on the module grid
    reveal: 0.006,
    thickness: 0.019,
    transom: 2.216,                // horizontal reveal line shared by every panel
    shadowGap: 0.018,            // recessed base reveal at the floor
});

// Concealed door: two lower panels on the walnut wall form the leaf.
export const CONCEALED_DOOR = Object.freeze({
    hingeZ: .042, width: 1.116, height: 2.216,
    // Volume reserved behind the walnut wall for the future gaming room.
    reservedSpace: { minX: -8.7, maxX: -2.75, minZ: -2.4, maxZ: 4.2, height: 3.0 },
});

export const ENTRANCE = Object.freeze({ centreX: -1.9, width: 1.0, height: 2.4 });

export const DESK = Object.freeze({
    // Short end against the walnut wall, user faces north toward the city.
    centre: [-2.7 + 0.9 + 0.01, -1.125], length: 1.8, depth: 0.85, height: 0.74,
});

export const CHAIR = Object.freeze({ position: [-1.75, -0.45], yaw: 0.12 });

export const DISPLAY = Object.freeze({
    // 147-inch class (50% larger than 98-inch), centred on the open stretch of concrete wall.
    centreX: 0.75, centreY: 1.42, activeWidth: 2.1675 * 1.5, activeHeight: 1.2192 * 1.5, scale: 1.5,
});

export const PLANT = Object.freeze({ position: [2.12, -1.86] });

export const RUG = Object.freeze({
    centre: [-0.5, -0.55], width: 4.0, depth: 2.8, thickness: 0.012,
});

export const PLAYER = Object.freeze({
    eyeHeight: 1.64,
    radius: 0.27,                // keeps the near plane well clear of every surface
    walkSpeed: 1.35,             // m/s, an unhurried indoor walk
    acceleration: 9.0,
    bobAmplitude: 0.006,         // metres; deliberately minimal
    bobFrequency: 1.85,          // steps per second
    spawn: { x: -1.9, z: 1.85, yaw: -0.38, pitch: -0.04 },
});

export const LIGHT_KELVIN = 2850;

// Quality tiers. "ultra" targets the RTX 4070 Ti Super class reference system at 1440p.
export const QUALITY = Object.freeze({
    ultra: { pixelRatio: 1.5, msaa: 4, shadowMap: 4096, ao: true, aoSamples: 16, bloom: true, probeSize: 256, anisotropy: 16, clouds: { scale: 0.5, steps: 48 } },
    high: { pixelRatio: 1.0, msaa: 4, shadowMap: 4096, ao: true, aoSamples: 12, bloom: true, probeSize: 256, anisotropy: 16, clouds: { scale: 0.5, steps: 40 } },
    medium: { pixelRatio: 1.0, msaa: 2, shadowMap: 2048, ao: true, aoSamples: 8, bloom: false, probeSize: 128, anisotropy: 8, clouds: { scale: 0.34, steps: 28 } },
    low: { pixelRatio: 0.75, msaa: 0, shadowMap: 1024, ao: false, aoSamples: 0, bloom: false, probeSize: 64, anisotropy: 4, clouds: null },
});
export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];

export const ASSET_ROOT = new URL('../assets/', import.meta.url).href;

// The plan looks into the suite from the existing west wall. Reflect the
// plan's x axis, keeping north parallel to Calder's generated north facade.
export const STUDIO = Object.freeze({
    minX:-9.3,maxX:-4.5,minZ:-2.4,maxZ:4.85,height:3,   // glass on the same line as Office 1
    at:(x,z)=>[-6.9-x,1.85+z],
    desk:[-7.3,4.45], chair:[-7.45,3.6], plant:[-8.85,-1.95],
    tv:[-9.3,1.45,1.85], rug:[-7.3,3.67,3.6,2.28],
});
export const HALL = Object.freeze({minX:-4.5,maxX:-2.7,minZ:0,maxZ:1.2,height:3});
export const SLAT = Object.freeze({width:.042,depth:.068,pitch:.085});
