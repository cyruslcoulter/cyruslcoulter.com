import { CLOUDS, cloudUniforms } from '../weather/clouds.js';
import * as THREE from 'three';
import { STREET_Y } from './plan.js';
import { STYLE } from './geometry.js';

/**
 * Shared environment uniforms for every city material. Phase 3's weather/time system
 * drives the city only through these (see CityEnvironment in index.js).
 */
export function createCityUniforms() {
    return {
        ...cloudUniforms(),
        uReduced: { value: 1 }, uDeck: { value: 0 },
        uWind: { value: new THREE.Vector2() }, uRain: { value: 0 },
        uTime: { value: 0 },
        uNight: { value: 0 },                 // 0 = day, 1 = full night
        uOccOffice: { value: 0.9 },           // fraction of office floors lit
        uOccRes: { value: 0.5 },              // fraction of apartments lit
        uDayInterior: { value: 0.035 },       // daylight luminance of interiors seen through glass
        uWet: { value: 0 },                   // 0..1 wet surfaces (rain)
        uSnow: { value: 0 },                  // 0..1 snow on horizontal surfaces
        uSeason: { value: 0 },                // 0 summer .. 1 late autumn (foliage)
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uHazeColor: { value: new THREE.Color(0.55, 0.64, 0.75) },
        uSunHazeColor: { value: new THREE.Color(1.0, 0.86, 0.66) },
        uHazeDensity: { value: 3.912 / 32000 }, // Koschmieder: 3.912 / visibility (m)
        uHazeHeight: { value: 1100 },         // scale height of the haze layer (m)
        uCityShadow: { value: null },
        uCityShadowMatrix: { value: new THREE.Matrix4() },
        uCityShadowOn: { value: 0 },
        uLightLevel: { value: 1 },            // global dimmer for city lights
        uTraffic: { value: 1 },               // fraction of road vehicles running
    };
}

// Only the sun and image-based light matter at city scale: strip the office's
// spot / area / point lights and its room shadow map from city programs. three.js
// substitutes light counts into the source after includes are resolved, so the
// includes are inlined here first and the count tokens replaced with zero.
const ZERO_LIGHTS = ['NUM_SPOT_LIGHTS', 'NUM_RECT_AREA_LIGHTS', 'NUM_POINT_LIGHTS', 'NUM_SPOT_LIGHT_SHADOWS',
    'NUM_SPOT_LIGHT_MAPS', 'NUM_SPOT_LIGHT_COORDS', 'NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS', 'NUM_POINT_LIGHT_SHADOWS',
    'NUM_DIR_LIGHT_SHADOWS'];
function inlineIncludes(src) {
    for (let i = 0; i < 4 && src.includes('#include <'); i++) {
        src = src.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (m, name) => THREE.ShaderChunk[name] ?? m);
    }
    return src;
}
function stripLights(src) {
    src = inlineIncludes(src);
    for (const t of ZERO_LIGHTS) src = src.replace(new RegExp('\\b' + t + '\\b', 'g'), '0');
    return src;
}
function withCityLights(m) {
    const patch = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
        patch(shader, renderer);
        shader.vertexShader = stripLights(shader.vertexShader);
        shader.fragmentShader = stripLights(shader.fragmentShader);
    };
    return m;
}

const COMMON = `
${CLOUDS}
uniform float uDeck, uRain;
uniform vec2 uWind;
uniform float uTime, uNight, uOccOffice, uOccRes, uDayInterior, uWet, uSnow, uSeason, uLightLevel, uTraffic;
uniform vec3 uSunDir, uHazeColor, uSunHazeColor;
uniform float uHazeDensity, uHazeHeight;
uniform sampler2D uCityShadow;
uniform mat4 uCityShadowMatrix;
uniform float uCityShadowOn;
varying vec3 vCityPos;
vec3 gCityN = vec3(0.0, 1.0, 0.0);
float cityHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float cityNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(cityHash(i), cityHash(i + vec2(1, 0)), f.x), mix(cityHash(i + vec2(0, 1)), cityHash(i + vec2(1, 1)), f.x), f.y);
}
float cloudShadow(vec3 wp) {
    float h = max(0.,uBase-wp.y)/max(.065,uSunDir.y);
    float mass = massAt(wp.xz+h*uSunDir.xz-uDrift);
    return (1.-.72*smoothstep(.85,1.22,mass+uCloud))/uLocal;
}
float cityShadowAt(vec3 wp, vec3 n) {
    if (uCityShadowOn < 0.5) return 1.0;
    vec4 sc = uCityShadowMatrix * vec4(wp + n * 1.2, 1.0);
    vec3 c = sc.xyz / sc.w * 0.5 + 0.5;
    if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
    float s = 0.0;
    vec2 t = 1. / vec2(textureSize(uCityShadow,0));
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
        float d = texture2D(uCityShadow, c.xy + vec2(float(i), float(j)) * t).r;
        s += c.z - 0.0008 > d ? 0.0 : 1.0;
    }
    return s / 9.0;
}
// Aerial perspective: height-dependent extinction plus sun-tinted in-scattering.
vec3 cityAtmosphere(vec3 col, vec3 wp) {
    vec3 d = wp - cameraPosition;
    float dist = length(d);
    vec3 V = d / max(dist, 1e-3);
    float hAvg = max(0.0, 0.5 * (wp.y + cameraPosition.y) - ${STREET_Y.toFixed(1)});
    float density = uHazeDensity * exp(-hAvg / uHazeHeight);
    float T = exp(-dist * density);
    float sunAmt = pow(max(dot(V, uSunDir), 0.0), 6.0) * (1.0 - uNight);
    vec3 scatter = mix(uHazeColor, uSunHazeColor, sunAmt);
    if (uDeck < -.01 && V.y < -.001) {
        vec2 plane = cameraPosition.xz + V.xz*(uDeck-cameraPosition.y)/V.y - uDrift;
        float froth = cityNoise(plane/188.)*.66+cityNoise(plane/54.)*.24+cityNoise(plane/21.)*.1;
        float veil = smoothstep(-42.,46.,uDeck-wp.y+96.*(froth-.5));
        scatter = mix(scatter,uHazeColor*(.72+.48*froth),veil);
        T *= 1.-veil;
    }
    // Bound specular outliers before the half-float probe convolution.
    if (any(isnan(col)) || any(isinf(col))) col = vec3(.12);
    return clamp(col * T + scatter * (1.0 - T),0.,12.);
}
`;

function patchCommon(shader, uniforms, { vertexWorld = true } = {}) {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCityPos;');
    if (vertexWorld) {
        shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
            {
                vec4 cw = vec4( transformed, 1.0 );
                #ifdef USE_INSTANCING
                    cw = instanceMatrix * cw;
                #endif
                vCityPos = ( modelMatrix * cw ).xyz;
            }`);
    }
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + COMMON)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
            'getDirectionalLightInfo( directionalLight, directLight );',
            'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= cloudShadow(vCityPos) * cityShadowAt( vCityPos, gCityN );'))
        .replace('#include <logdepthbuf_fragment>', 'gCityN = normalize( cross( dFdx( vCityPos ), dFdy( vCityPos ) ) );\n#include <logdepthbuf_fragment>')
        .replace('#include <fog_fragment>', 'gl_FragColor.rgb = cityAtmosphere( gl_FragColor.rgb, vCityPos );');
}

/** Building facades: windows with interior depth, night occupancy, roofs. */
export function facadeMaterial(uniforms, envMap) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, envMap, envMapIntensity: 1, flatShading: true });
    m.name = 'cityFacade';
    m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute vec4 aF; attribute vec4 aP; attribute vec4 aC;
                varying vec4 vF; varying vec4 vP; varying vec4 vC; flat varying float vSeed;`)
            .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvF = aF; vP = aP; vC = aC; vSeed = aF.z;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
                varying vec4 vF; varying vec4 vP; varying vec4 vC; flat varying float vSeed;
                ${FACADE_GLSL}`)
            .replace('#include <color_fragment>', '#include <color_fragment>\nFacade fo = facadeShade(); diffuseColor.rgb = fo.albedo;')
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = fo.rough;')
            .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = fo.metal;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = fo.emissive;')
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize( normal + ( viewMatrix * vec4( fo.dn, 0.0 ) ).xyz );');
        patchCommon(shader, uniforms);
    };
    m.customProgramCacheKey = () => 'city-facade';
    return withCityLights(m);
}

const FACADE_GLSL = `
struct Facade { vec3 albedo; float rough; float metal; vec3 emissive; vec3 dn; };
vec3 lightTemp(float k) { // 0 = 2700 K warm .. 1 = 5000 K neutral
    return mix(vec3(1.0, 0.70, 0.42), vec3(1.0, 0.93, 0.86), k);
}
// Interior mapping: trace the view ray into a box room behind the window.
vec3 room(vec2 f, vec2 cellSize, vec3 V, vec3 N, float r, float lit, vec3 lightCol, out float depthShade) {
    vec3 T = normalize(vec3(-N.z, 0.0, N.x));
    vec3 B = vec3(0.0, 1.0, 0.0);
    if (abs(N.y) > 0.5) { T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 0.0, 1.0); }
    vec3 d = vec3(dot(V, T), dot(V, B), dot(V, -N));
    d.z = max(d.z, 0.05);
    float depth = 5.0 + r * 6.0;
    vec3 p = vec3(f * cellSize, 0.0);
    // Parallel rays never intersect that wall. Avoid -infinity at
    // axis-aligned cube probe pixels, which would poison the whole mip chain.
    float tx = abs(d.x)<1e-5 ? 1e6 : d.x > 0.0 ? (cellSize.x * 1.6 - p.x) / d.x : (-p.x - cellSize.x * 0.6) / d.x;
    float ty = abs(d.y)<1e-5 ? 1e6 : d.y > 0.0 ? (cellSize.y - p.y) / d.y : -p.y / d.y;
    float tz = depth / d.z;
    float t = max(0.,min(min(tx, ty), tz));
    vec3 h = p + d * t;
    vec3 wallC = mix(vec3(0.42, 0.40, 0.37), vec3(0.30, 0.31, 0.33), r);
    vec3 c;
    float lightAmt;
    if (t == ty && d.y > 0.0) {          // ceiling with linear luminaires
        float lum = smoothstep(0.08, 0.0, abs(fract(h.z / 2.4) - 0.5) - 0.06);
        c = vec3(0.55) + lum * lit * 4.0;
        lightAmt = 1.0;
    } else if (t == ty) {                 // floor
        c = vec3(0.16, 0.15, 0.14) * (0.8 + 0.4 * r);
        lightAmt = 0.6;
    } else if (t == tz) {                 // back wall, with furniture silhouettes
        float desk = step(h.y, 0.8 + r * 0.4) * step(0.3, fract(h.x / 2.3 + r));
        c = mix(wallC, vec3(0.08), desk * 0.7);
        lightAmt = 0.75;
    } else {
        c = wallC * 0.85;
        lightAmt = 0.7;
    }
    depthShade = exp(-t * 0.06);
    return c * mix(vec3(1.0), lightCol, lit) * lightAmt;
}

// Box-filtered step: coverage of x >= edge over a pixel footprint of width w.
float aaStep(float edge, float x, float w) { return clamp((x - edge) / w + 0.5, 0.0, 1.0); }
// Thin repeating line (seams, joints, mortar): 1 on the line. Fades to its mean
// coverage once the period approaches the pixel size, so it never aliases.
float aaLine(float x, float period, float width, float px) {
    float d = abs(fract(x / period + 0.5) - 0.5) * period;
    float line = 1.0 - smoothstep(width * 0.5 - px * 0.5, width * 0.5 + px * 0.5, d);
    return mix(line, width / period, smoothstep(period * 0.12, period * 0.4, px));
}

Facade facadeShade() {
    Facade o;
    o.dn = vec3(0.0);
    float style = floor(vF.y + 0.5);
    // Flat, not interpolated: the building seed is amplified (x9137) into hash inputs,
    // and interpolation rounding made every pixel hash differently -> crawling speckle.
    float seed = vSeed;
    float profile = floor(vF.w + 0.5);
    float floorH = vP.x, bayW = vP.y, glassType = vP.z, baseH = vP.w;
    vec3 tint = vC.rgb;
    float refl = vC.a;
    vec3 N = gCityN;
    vec3 V = normalize(vCityPos - cameraPosition);
    float v = vCityPos.y - (${STREET_Y.toFixed(1)});
    float u = vF.x;
    o.emissive = vec3(0.0);
    o.metal = 0.0;

    // Roofs ------------------------------------------------------------------
    // Seen from the office these fill most of the view: a membrane chosen per building
    // (white TPO with welded seams, gravel ballast, black EPDM, concrete pavers), with
    // dirt, ponding and drains. Every pattern fades to its mean below pixel size.
    if (N.y > 0.6 || style == ${STYLE.ROOF}.0 || style == ${STYLE.GREEN_ROOF}.0) {
        vec2 rp = vCityPos.xz;
        vec2 fwp = fwidth(rp);
        float px = max(max(fwp.x, fwp.y), 1e-3);
        float bh = cityHash(vec2(seed * 977.0, 5.1));
        float kind = floor(bh * 4.0);
        float n = cityNoise(rp * 0.35) * 0.6 + cityNoise(rp * 2.1) * 0.4;
        float blot = cityNoise(rp * 0.11 + seed * 31.0) * 0.65 + cityNoise(rp * 0.43 + seed * 7.0) * 0.35;
        float axis = cityHash(vec2(seed, 9.0)) < 0.5 ? rp.x : rp.y;
        float other = cityHash(vec2(seed, 9.0)) < 0.5 ? rp.y : rp.x;
        vec3 c; float rough;
        if (kind < 0.5) {            // white / light-grey TPO, seams every 3 m
            c = vec3(0.60, 0.61, 0.60) * (0.95 + 0.1 * bh);
            c *= 1.0 - 0.12 * aaLine(axis, 3.0, 0.09, px);
            c *= 1.0 - 0.28 * smoothstep(0.45, 0.85, blot);            // dirt and footpaths
            rough = 0.62;
        } else if (kind < 1.5) {     // river-gravel ballast
            float grit = mix(cityHash(floor(rp * 9.0)), 0.5, smoothstep(0.03, 0.12, px));
            c = vec3(0.30, 0.29, 0.27) * (0.8 + 0.4 * grit) * (0.85 + 0.3 * n);
            c *= 1.0 - 0.2 * smoothstep(0.55, 0.9, blot);
            rough = 0.96;
        } else if (kind < 2.5) {     // black EPDM / bitumen, lap seams and patch repairs
            c = vec3(0.075, 0.075, 0.08) * (0.9 + 0.2 * n);
            c += vec3(0.05) * aaLine(axis, 2.4, 0.12, px);
            c = mix(c, vec3(0.13, 0.13, 0.13), smoothstep(0.62, 0.7, blot) * 0.6);
            rough = 0.7;
        } else {                     // concrete pavers on pedestals, 0.6 m grid
            vec2 cellR = floor(rp / 0.6);
            float pv = mix(cityHash(cellR + seed), 0.5, smoothstep(0.05, 0.2, px));
            c = vec3(0.44, 0.43, 0.41) * (0.9 + 0.2 * pv) * (0.9 + 0.2 * n);
            float joint = max(aaLine(axis, 0.6, 0.012, px), aaLine(other, 0.6, 0.012, px));
            c *= 1.0 - 0.45 * joint;
            c *= 1.0 - 0.18 * smoothstep(0.55, 0.9, blot);
            rough = 0.88;
        }
        // Drains: a darker ring of staining every ~12 m.
        float drain = 1.0 - smoothstep(0.4, 2.2, length(fract(rp / 12.0 + seed) - 0.5) * 12.0);
        c *= 1.0 - 0.25 * drain * (1.0 - smoothstep(0.3, 1.0, px));
        if (style == ${STYLE.GREEN_ROOF}.0) { c = mix(vec3(0.045, 0.075, 0.03), vec3(0.09, 0.12, 0.05), n) * (1.0 - 0.4 * uSeason) + vec3(0.06, 0.03, 0.0) * uSeason; rough = 0.9; }
        // Rain ponds in the low spots before the rest of the roof is wet through.
        float pond = uWet * smoothstep(0.58, 0.72, blot + 0.1 * n);
        c = mix(c, vec3(0.82), smoothstep(.0,.82,uSnow*(.65+.85*n)) * smoothstep(0.6, 0.9, N.y));
        o.albedo = c * (1.0 - 0.35 * uWet) * (1.0 - 0.45 * pond);
        o.rough = mix(mix(rough, .12+.21*n, uWet), 0.04, pond);
        o.dn = vec3(0.0);
        return o;
    }

    vec2 cell = vec2(u / bayW, v / floorH);
    vec2 id = floor(cell);
    vec2 f = fract(cell);
    float bid = seed * 9137.0;
    float rnd = cityHash(id + bid);
    float floorRnd = cityHash(vec2(id.y * 1.7, bid));
    vec2 fw = max(fwidth(cell), vec2(1e-4));
    // How many windows one screen pixel spans. Per-window detail (which window is lit,
    // the room behind it) is only resolvable when a window covers several pixels;
    // below that it aliases, so it fades to its average (windows under ~6 px), and
    // window edges are box-filtered.
    float blur = smoothstep(0.12, 0.4, max(fw.x, fw.y));
    // Floors themselves become sub-pixel far away: average whole floors too.
    float floorBlur = smoothstep(0.3, 0.9, fw.y);

    float glassFrac = 0.0;     // window coverage of this pixel
    float avgFrac = 0.0;       // average coverage for distant blending
    vec3 wallCol = tint;
    float wallRough = 0.75;
    float wallMetal = 0.0;
    float mech = 0.0;
    bool isGlassFacade = style == ${STYLE.CURTAIN}.0 || style == ${STYLE.GLASS}.0 || style == ${STYLE.LOBBY}.0 || style == ${STYLE.CROWN}.0;

    // Mechanical floor every ~20-30 floors on towers.
    float mechEvery = 18.0 + floor(cityHash(vec2(bid, 3.0)) * 12.0);
    if (isGlassFacade && style != ${STYLE.LOBBY}.0 && mod(id.y, mechEvery) == mechEvery - 1.0 && v > 40.0) mech = 1.0;

    if (style == ${STYLE.CURTAIN}.0) {
        float mul = 0.06 / bayW;
        float spand = 0.30;
        glassFrac = aaStep(mul, f.x, fw.x) * aaStep(f.x, 1.0 - mul, fw.x) * aaStep(spand, f.y, fw.y) * aaStep(f.y, 0.97, fw.y);
        avgFrac = (1.0 - 2.0 * mul) * (0.97 - spand);
        wallCol = tint * 0.35 + 0.03;
        wallRough = 0.25; wallMetal = 0.6;
    } else if (style == ${STYLE.GLASS}.0 || style == ${STYLE.CROWN}.0) {
        float mul = 0.035 / bayW;
        glassFrac = aaStep(mul, f.x, fw.x) * aaStep(f.x, 1.0 - mul, fw.x) * aaStep(0.035, f.y, fw.y);
        avgFrac = (1.0 - 2.0 * mul) * 0.965;
        wallCol = vec3(0.12); wallRough = 0.35; wallMetal = 0.7;
    } else if (style == ${STYLE.LOBBY}.0) {
        vec2 lc = vec2(u / (bayW * 2.0), v / (floorH * 2.0));
        vec2 lf = fract(lc);
        glassFrac = step(0.03, lf.x) * step(lf.x, 0.97) * step(0.02, lf.y);
        avgFrac = 0.9;
        wallCol = vec3(0.10); wallRough = 0.35; wallMetal = 0.7;
    } else if (style == ${STYLE.MASONRY}.0) {
        float ww = 0.22 + 0.08 * cityHash(vec2(bid, 7.0));
        glassFrac = aaStep(abs(f.x - 0.5), ww, fw.x) * aaStep(0.28, f.y, fw.y) * aaStep(f.y, 0.86, fw.y);
        avgFrac = 2.0 * ww * 0.58;
        // Stone coursing and slight per-block colour variation.
        float course = smoothstep(0.02, 0.0, abs(fract(v / 0.6) - 0.5) - 0.48);
        wallCol = tint * (0.88 + 0.24 * cityNoise(vec2(u, v) * 0.15)) * (1.0 - 0.15 * course);
        // Recess shadow above each window head.
        wallCol *= 1.0 - 0.45 * step(abs(f.x - 0.5), ww) * smoothstep(0.92, 0.86, f.y) * step(0.84, f.y);
        wallRough = 0.85;
    } else if (style == ${STYLE.RESIDENTIAL}.0) {
        glassFrac = aaStep(abs(f.x - 0.5), 0.36, fw.x) * aaStep(0.16, f.y, fw.y) * aaStep(f.y, 0.92, fw.y);
        avgFrac = 0.72 * 0.76;
        float slab = step(f.y, 0.08);
        wallCol = mix(tint, tint * 1.15 + 0.03, slab);
        wallRough = 0.8;
    } else if (style == ${STYLE.RIBBON}.0) {
        float mul = step(0.025, fract(u / 1.5)) ;
        glassFrac = aaStep(0.34, f.y, fw.y) * aaStep(f.y, 0.92, fw.y) * mul;
        avgFrac = 0.56;
        wallCol = tint; wallRough = 0.7;
    } else if (style == ${STYLE.MECH}.0) {
        mech = 1.0;
    } else if (style == ${STYLE.CONSTRUCTION}.0) {
        float slab = step(f.y, 0.12), col = step(fract(u / 8.0), 0.06);
        glassFrac = (1.0 - slab) * (1.0 - col);
        avgFrac = 0.8;
        wallCol = vec3(0.52, 0.51, 0.49);
    } else if (style == ${STYLE.GARAGE}.0) {
        glassFrac = step(0.4, f.y) * step(f.y, 0.88) * step(0.04, fract(u / 8.0));
        avgFrac = 0.46;
        wallCol = vec3(0.47, 0.46, 0.44);
    } else {
        wallCol = tint;
        wallRough = 0.8;
    }
    if (mech > 0.5) {
        float louver = 0.5 + 0.5 * sin(v * 18.0);
        wallCol = tint * vec3(0.38, 0.384, 0.386) * (0.8 + 0.3 * louver);
        glassFrac = 0.0; avgFrac = 0.0; wallRough = 0.6; wallMetal = 0.4;
    }

    // Lighting state of this window (fixed thresholds -> occupancy changes are gradual).
    float occ = profile == 1.0 ? uOccRes : profile == 3.0 ? 0.75 : profile == 2.0 ? 0.0 : uOccOffice;
    float phase = profile == 1.0 ? rnd : floorRnd;
    occ += .07*sin(uTime*(.013+.025*phase) + 570.*phase);
    float floorsOn = smoothstep(floorRnd-.009,floorRnd+.009,occ*1.1);
    float lit;
    if (profile == 1.0) lit = smoothstep(rnd-.008,rnd+.008,occ);                                // apartments: individual
    else lit = floorsOn * step(rnd, 0.92);                  // offices: floor by floor
    if (style == ${STYLE.LOBBY}.0) lit = 1.0;
    if (style == ${STYLE.CONSTRUCTION}.0) lit = step(rnd, 0.15);
    if (style == ${STYLE.GARAGE}.0) lit = 1.0;
    vec3 lightCol = lightTemp(profile == 1.0 ? cityHash(id + bid + 3.1) * 0.5 : 0.45 + 0.5 * cityHash(vec2(floorRnd, bid)));
    if (style == ${STYLE.GARAGE}.0) lightCol = vec3(1.0, 0.95, 0.85);

    // Interior seen through the glass.
    float ds;
    vec3 roomC = room(f, vec2(bayW, floorH), V, N, rnd, lit, lightCol, ds);
    // Blinds: lowered partly in some windows.
    float blind = cityHash(id + bid + 9.7);
    if (blind > 0.62 && f.y > 1.0 - (blind - 0.62) * 2.0) roomC = vec3(0.55, 0.53, 0.5) * mix(vec3(1.0), lightCol, lit);
    float nightGain = mix(uDayInterior, 3.15 * uLightLevel, uNight);
    // Averaged lighting keeps floor-by-floor structure so distant towers show lit and
    // dark floors rather than a uniform glow.
    float onAvg = profile == 1.0 ? occ * (0.4 + 1.2 * floorRnd) : floorsOn * 0.92;
    // Expected value over many floors (offices switch per floor at threshold floorRnd).
    float onMean = profile == 1.0 ? occ : clamp(occ * 1.1, 0.0, 1.0) * 0.92;
    onAvg = mix(onAvg, onMean, floorBlur);
    if (style == ${STYLE.LOBBY}.0) onAvg = 1.0;
    vec3 interior = roomC * ds * mix(uDayInterior, nightGain * lit*(.52+.95*cityHash(id+bid+4.75)), uNight);
    // Distant facades average their windows; lit interiors are a minority of the
    // facade area, so the averaged glow stays well below a single lit window.
    vec3 interiorAvg = vec3(0.3) * mix(uDayInterior, nightGain * onAvg * 0.31, uNight) * mix(vec3(1.0), lightTemp(0.4), uNight);

    // Glass optical response.
    float panelVar = cityHash(id * 1.31 + bid);
    vec3 glassAlb = isGlassFacade ? tint : vec3(0.13, 0.15, 0.17);
    // Pane-to-pane tint drift (coating batches), resolved panes only.
    glassAlb *= mix(0.9 + 0.2 * panelVar, 1.0, blur);
    float glassMetal = isGlassFacade ? max(refl, 0.45) : 0.42;
    float glassRough = 0.03 + 0.07 * panelVar;
    float cosT = clamp(dot(-V, N), 0.0, 1.0);
    float fres = pow(1.0 - cosT, 5.0);
    float transmit = (1.0 - glassMetal * 0.85) * (1.0 - fres);

    // ---- Depth cues and weathering (docs/city-realism.md) ----------------------------
    vec2 fwm = fwidth(vec2(u, v));
    float pxm = max(max(fwm.x, fwm.y), 1e-3);       // metres per pixel on this face
    bool punched = style == ${STYLE.MASONRY}.0 || style == ${STYLE.RESIDENTIAL}.0;
    float detail = 1.0 - blur;
    // Recessed windows: the reveal shades the head and jambs; less sky reaches the glass.
    if (punched) {
        float ww = style == ${STYLE.MASONRY}.0 ? 0.22 + 0.08 * cityHash(vec2(bid, 7.0)) : 0.36;
        float y0 = style == ${STYLE.MASONRY}.0 ? 0.28 : 0.16, y1 = style == ${STYLE.MASONRY}.0 ? 0.86 : 0.92;
        float head = smoothstep(0.0, 0.22, (y1 - f.y) / (y1 - y0));
        float jamb = smoothstep(0.0, 0.18, (ww - abs(f.x - 0.5)) / ww);
        float reveal = mix(1.0, 0.3 + 0.7 * head * jamb, detail);
        glassAlb *= reveal;
        glassMetal *= mix(1.0, 0.55 + 0.45 * head, detail);
    }
    // Curtain walls: the slab edge throws a dark band across the top of each pane.
    if (style == ${STYLE.CURTAIN}.0 || style == ${STYLE.GLASS}.0) {
        float slab = smoothstep(0.9, 0.97, f.y) * detail;
        glassAlb *= 1.0 - 0.6 * slab;
        glassMetal *= 1.0 - 0.5 * slab;
    }
    // Brick coursing on masonry when resolvable (0.075 m courses, 0.225 m bricks).
    if (style == ${STYLE.MASONRY}.0 && cityHash(vec2(bid, 11.0)) < 0.7) {
        float course = floor(v / 0.075);
        float bu = u / 0.225 + 0.5 * mod(course, 2.0);
        float brick = mix(cityHash(vec2(floor(bu), course) + bid), 0.5, smoothstep(0.02, 0.06, pxm));
        float mortar = max(aaLine(v, 0.075, 0.01, pxm), aaLine(bu * 0.225, 0.225, 0.01, pxm));
        wallCol *= (0.88 + 0.24 * brick);
        wallCol = mix(wallCol, vec3(0.55, 0.53, 0.5), mortar * 0.55);
    }
    // Grime: rain streaks run down from sills and parapets on opaque walls.
    if (!isGlassFacade) {
        float streak = cityNoise(vec2(u * 1.7 + bid, v * 0.045)) * cityNoise(vec2(u * 0.37 - bid, v * 0.11));
        wallCol *= 1.0 - 0.3 * smoothstep(0.2, 0.6, streak);
        wallCol *= mix(0.94 + 0.12 * floorRnd, 1.0, floorBlur);      // per-floor panel drift
    }
    // Street canyons: less sky reaches the lower floors.
    float canyon = mix(0.6, 1.0, smoothstep(0.0, 28.0, v - baseH * 0.0));

    float g = mix(glassFrac, avgFrac, blur);
    o.albedo = mix(wallCol, glassAlb, g) * canyon;
    o.rough = mix(wallRough, glassRough, g);
    o.metal = mix(wallMetal, glassMetal, g);
    // Glass panes are never perfectly coplanar: tilt each one by up to ~1.5 degrees so
    // the sky's reflection breaks up pane by pane. Only where panes are resolved.
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N) + vec3(1e-5));
    vec2 tilt = (vec2(cityHash(id + bid + 11.3), cityHash(id + bid + 17.9)) - 0.5) * 0.05;
    o.dn = (T * tilt.x + vec3(0.0, 1.0, 0.0) * tilt.y) * g * detail * (isGlassFacade ? 1.0 : 0.4);
    vec3 inside = mix(interior * glassFrac, interiorAvg * avgFrac, blur);
    o.emissive = inside * transmit;

    // Night architecture: crowns washed softly, lobbies glowing.
    // Only some owners light their crowns; warm white, graded upward.
    if (style == ${STYLE.CROWN}.0 && cityHash(vec2(bid, 21.0)) < 0.35) o.emissive += vec3(1.0, 0.86, 0.68) * 0.22 * uNight * uLightLevel * (0.3 + 0.7 * f.y) * (1.0 - g * 0.5);
    // Weather hooks.
    o.albedo *= 1.0 - 0.25 * uWet * (1.0 - g);
    o.rough = mix(o.rough, o.rough * 0.45, uWet);
    return o;
}
`;

/** Flat-coloured structural detail (fins, plant, cranes, decks). */
export function detailMaterial(uniforms, envMap) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2, envMap, flatShading: true });
    m.name = 'cityDetail';
    m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec4 aC; varying vec4 vC;')
            .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvC = aC;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec4 vC;')
            .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vC.rgb * (1.0 - 0.3 * uWet);')
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.75, 0.3, vC.a);')
            .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vC.a * 0.8;');
        patchCommon(shader, uniforms);
    };
    m.customProgramCacheKey = () => 'city-detail';
    return withCityLights(m);
}

export const GROUND = { SIDEWALK: 0, GRASS: 1, ROAD: 2, CROSSING: 3, LOT: 4, PROMENADE: 5, BALLAST: 6, HIGHWAY: 7, BANK: 8, LAND: 9 };

/** Ground surfaces: sidewalks, parks, roads with markings, lots, promenades. */
export function groundMaterial(uniforms) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, flatShading: true });
    m.name = 'cityGround';
    m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec4 aG; varying vec4 vG;')
            .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvG = aG;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
                varying vec4 vG;
                ${GROUND_GLSL}`)
            .replace('#include <color_fragment>', '#include <color_fragment>\nGround go = groundShade(); diffuseColor.rgb = go.albedo;')
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = go.rough;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = go.emissive;');
        patchCommon(shader, uniforms);
    };
    m.customProgramCacheKey = () => 'city-ground';
    return withCityLights(m);
}

const GROUND_GLSL = `
struct Ground { vec3 albedo; float rough; vec3 emissive; };
Ground groundShade() {
    Ground o;
    float kind = floor(vG.x + 0.5);
    float u = vG.y, v = vG.z, w = vG.w;   // across (m from centre), along (m), road width
    vec2 wp = vCityPos.xz;
    float n = cityNoise(wp * 0.05) * 0.6 + cityNoise(wp * 0.7) * 0.4;
    vec2 fw = vec2(fwidth(u), fwidth(v));
    float blur = smoothstep(0.25, 1.2, max(fw.x, fw.y));
    o.emissive = vec3(0.0);
    o.rough = 0.92;
    vec3 asphalt = mix(vec3(0.055, 0.056, 0.06), vec3(0.085, 0.085, 0.088), n);
    float lightPool = 0.0;
    if (kind == ${GROUND.ROAD}.0 || kind == ${GROUND.HIGHWAY}.0) {
        float half_ = w * 0.5;
        float lanes = kind == ${GROUND.HIGHWAY}.0 ? 3.0 : (w > 25.0 ? 2.0 : 1.0);
        float lw = 3.4;
        float au = abs(u);
        float paint = 0.0;
        // Double yellow centreline (or median on avenues / highways).
        float median = (w > 25.0 || kind == ${GROUND.HIGHWAY}.0) ? 1.6 : 0.0;
        float yellow = step(abs(au - median - 0.15), 0.08) + (median == 0.0 ? step(abs(au - 0.25), 0.07) : 0.0);
        // Dashed lane lines.
        for (float i = 1.0; i < 3.0; i++) {
            if (i >= lanes) break;
            paint += step(abs(au - median - i * lw), 0.08) * step(fract(v / 12.0), 0.25);
        }
        // Edge line and crosswalks near intersections (segment ends).
        paint += step(abs(au - (half_ - 2.2)), 0.08);
        vec3 c = asphalt;
        if (median > 0.0 && au < median && kind != ${GROUND.HIGHWAY}.0) c = mix(vec3(0.05, 0.08, 0.03), vec3(0.08, 0.1, 0.05), n);
        if (median > 0.0 && au < 0.4 && kind == ${GROUND.HIGHWAY}.0) c = vec3(0.4);
        paint *= 1.0 - blur * 0.8;
        yellow *= 1.0 - blur * 0.7;
        c = mix(c, vec3(0.55, 0.42, 0.12), clamp(yellow, 0.0, 1.0));
        c = mix(c, vec3(0.6), clamp(paint, 0.0, 1.0));
        // Tyre polish in the lanes.
        c *= 1.0 - 0.12 * smoothstep(0.6, 0.0, abs(fract((au - median) / lw) - 0.5) - 0.2);
        o.albedo = c;
        o.rough = mix(0.88, 0.25, uWet);
        lightPool = smoothstep(0.55, 0.0, abs(fract(v / 32.0) - 0.5)) * smoothstep(half_ * 0.2, half_, au);
    } else if (kind == ${GROUND.CROSSING}.0) {
        o.albedo = asphalt;
        float zebra = step(0.5, fract((u + v) / 1.2)) * step(abs(u), w * 0.5) * (1.0 - blur);
        o.albedo = mix(asphalt, vec3(0.55), zebra * step(w * 0.5 - 3.5, max(abs(u), abs(v))));
        lightPool = 0.6;
    } else if (kind == ${GROUND.GRASS}.0) {
        vec3 g1 = vec3(0.045, 0.075, 0.025), g2 = vec3(0.08, 0.10, 0.04);
        vec3 c = mix(g1, g2, n);
        c = mix(c, vec3(0.11, 0.07, 0.03), uSeason * 0.5);
        // Footpaths.
        float path = smoothstep(1.4, 0.8, abs(fract((wp.x + wp.y * 0.6) / 60.0 + 0.5 * cityNoise(wp * 0.01)) - 0.5) * 60.0);
        c = mix(c, vec3(0.32, 0.30, 0.27), path * (1.0 - blur));
        o.albedo = c;
        o.rough = 0.95;
    } else if (kind == ${GROUND.LOT}.0) {
        float stall = step(fract(u / 2.7), 0.06) * step(fract(v / 18.0), 0.3) * (1.0 - blur);
        o.albedo = mix(asphalt * 1.2, vec3(0.5), stall);
        lightPool = 0.4;
    } else if (kind == ${GROUND.PROMENADE}.0) {
        o.albedo = mix(vec3(0.34, 0.31, 0.27), vec3(0.42, 0.39, 0.34), n) * (0.95 + 0.1 * step(0.5, fract(v / 1.2)) * (1.0 - blur));
        lightPool = smoothstep(0.5, 0.0, abs(fract(v / 25.0) - 0.5)) * 0.8;
    } else if (kind == ${GROUND.BALLAST}.0) {
        vec3 c = mix(vec3(0.20, 0.19, 0.17), vec3(0.28, 0.26, 0.23), n);
        float rails = step(abs(abs(u) - 2.2), 0.08) + step(abs(abs(u) - 0.75), 0.06);
        rails *= step(abs(u), 3.0) ;
        o.albedo = mix(c, vec3(0.35, 0.33, 0.3), rails * (1.0 - blur));
    } else if (kind == ${GROUND.BANK}.0) {
        o.albedo = mix(vec3(0.24, 0.23, 0.21), vec3(0.32, 0.30, 0.27), n);
    } else if (kind == ${GROUND.LAND}.0) {
        o.albedo = mix(vec3(0.07, 0.075, 0.06), vec3(0.12, 0.115, 0.1), n);
    } else {
        // Sidewalk / plaza paving.
        vec3 c = mix(vec3(0.30, 0.29, 0.28), vec3(0.40, 0.39, 0.37), n);
        float joint = (step(fract(wp.x / 1.5), 0.04) + step(fract(wp.y / 1.5), 0.04)) * (1.0 - blur);
        o.albedo = c * (1.0 - 0.15 * clamp(joint, 0.0, 1.0));
        lightPool = 0.25;
    }
    o.albedo = mix(o.albedo, vec3(0.8), smoothstep(0.,.8,uSnow*(.66+n)) * (kind == ${GROUND.ROAD}.0 || kind == ${GROUND.HIGHWAY}.0 ? 0.3 : 0.9));
    o.albedo *= 1.0 - 0.3 * uWet;
    // Street lighting at night (warm LED pools).
    o.emissive = vec3(1.0, 0.78, 0.52) * lightPool * 0.06 * uNight * uLightLevel * (1.0 + uWet * (1.1 + 2.1*n));
    return o;
}
`;

/** River and lake: wind ripples, fresnel reflection of the sky/city probe. */
export function waterMaterial(uniforms, envMap) {
    const m = new THREE.MeshStandardMaterial({ color: 0x0c1a1f, roughness: 0.08, metalness: 0.0, envMap, envMapIntensity: 1.2,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    m.name = 'cityWater';
    m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            ;
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
                {
                    vec2 p = vCityPos.xz-uDrift*.08;
                    float t = uTime;
                    vec2 g = vec2(0.0);
                    g += (vec2(cityNoise(p * 0.08 + vec2(t * 0.05, 0.0)), cityNoise(p * 0.08 + vec2(0.0, t * 0.04) + 13.1)) - 0.5) * 0.35;
                    g += (vec2(cityNoise(p * 0.45 - t * 0.15), cityNoise(p * 0.45 + 7.3 + t * 0.12)) - 0.5) * 0.18;
                    g += uRain*.125*(vec2(cityNoise(p*1.4+t*2.),cityNoise(p*1.1-t*2.))-.5);
                    g *= (.71+.06*length(uWind)+.62*uRain) / (1.0 + length(vCityPos - cameraPosition) / 700.0);
                    vec3 nw = normalize(vec3(g.x, 1.0, g.y));
                    normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
                }`)
            .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
                {
                    vec3 V = normalize(cameraPosition - vCityPos);
                    float fres = 0.02 + 0.98 * pow(1.0 - max(V.y, 0.0), 5.0);
                    metalnessFactor = clamp(fres * 1.4, 0.0, 0.85);
                }`);
        patchCommon(shader, uniforms);
    };
    m.customProgramCacheKey = () => 'city-water';
    return withCityLights(m);
}

/** Instanced street trees and park trees with seasonal colour. */
export function treeMaterial(uniforms) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
    m.name = 'cityTrees';
    m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            ;
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <color_fragment>', `#include <color_fragment>
                {
                    float n = cityNoise(vCityPos.xz * 0.9 + vCityPos.y);
                    vec3 autumn = mix(vec3(0.22, 0.09, 0.02), vec3(0.28, 0.17, 0.03), n);
                    diffuseColor.rgb = mix(diffuseColor.rgb * (0.75 + 0.5 * n), autumn, uSeason * step(0.35, cityHash(floor(vCityPos.xz / 6.0))));
                    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7), uSnow * smoothstep(0.3, 0.9, gCityN.y) * 0.7);
                }`);
        patchCommon(shader, uniforms);
    };
    m.customProgramCacheKey = () => 'city-trees';
    return withCityLights(m);
}

/**
 * Vehicles, trains and boats: positions are computed on the GPU from a path texture
 * (one row per lane / track / channel), so moving thousands of them costs no CPU.
 */
export function moverMaterial(uniforms, pathTex, rows) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.3 });
    m.name = 'cityMovers';
    const extra = { uPaths: { value: pathTex }, uPathRows: { value: rows } };
    m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, extra);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                uniform sampler2D uPaths; uniform float uPathRows; uniform float uTime, uTraffic;
                attribute vec4 aMeta;   // path row, length, speed, phase
                attribute vec4 aSize;   // length, width, height, kind (0 car 1 bus 2 train 3 boat)
                attribute vec4 aExtra;  // loop length, lateral offset, unused, unused
                attribute vec3 aTint;
                varying vec3 vLocal; varying vec4 vSize; varying vec3 vTint;
                vec4 pathAt(float row, float i) { return texture2D(uPaths, vec2((i + 0.5) / 64.0, (row + 0.5) / uPathRows)); }
            `)
            .replace('#include <beginnormal_vertex>', `
                float row = aMeta.x, len = aMeta.y;
                float s = mod(aMeta.w + uTime * aMeta.z, aExtra.x);
                float visibleK = step(s, len) * smoothstep(0.0, 10.0, s) * smoothstep(len, len - 10.0, s);
                if (aSize.w < 1.5) visibleK *= step(aExtra.z, uTraffic);
                // Binary search for the path segment containing arc length s.
                float lo = 0.0, hi = 63.0;
                for (int k = 0; k < 6; k++) {
                    float mid = floor((lo + hi) * 0.5);
                    if (pathAt(row, mid).w <= s) lo = mid; else hi = mid;
                }
                vec4 a = pathAt(row, lo), b = pathAt(row, lo + 1.0);
                float segL = max(b.w - a.w, 1e-3);
                vec3 pos = mix(a.xyz, b.xyz, clamp((s - a.w) / segL, 0.0, 1.0));
                vec3 fwd = normalize(b.xyz - a.xyz + vec3(0.0, 0.0, 1e-5));
                vec3 side = normalize(vec3(-fwd.z, 0.0, fwd.x));
                vec3 up = cross(side, fwd);
                pos += side * aExtra.y;
                vec3 objectNormal = normal;
                objectNormal = objectNormal.x * side + objectNormal.y * up + objectNormal.z * fwd;
                vLocal = position; vSize = aSize; vTint = aTint;
                #ifdef USE_TANGENT
                vec3 objectTangent = vec3( tangent.xyz );
                #endif
            `)
            .replace('#include <begin_vertex>', `
                vec3 pp = position;
                if (aSize.w > 2.5 && aSize.w < 3.5) {
                    // Boat: pointed bow, low hull, short wheelhouse/cabin set aft.
                    if (pp.y > 0.06) { pp.z = pp.z * 0.7 - 0.14; pp.x *= 0.82; pp.y = 0.05 + (pp.y - 0.05) * 1.35; }
                    else pp.x *= mix(1.0, 0.08, smoothstep(0.15, 0.5, pp.z));
                } else if (aSize.w > 3.5) {
                    // Wake: hull-wide at the stern end, spreading behind.
                    pp.x *= mix(1.0, 0.35, smoothstep(-0.5, 0.5, pp.z));
                    if (pp.y > 0.06) pp *= 0.0;
                }
                vec3 lp = pp * vec3(aSize.y, aSize.z, aSize.x) * visibleK;
                // Cabin taper for cars, raised superstructure aft for boats.
                vec3 transformed = pos + side * lp.x + up * (lp.y + aSize.z * 0.5) + fwd * lp.z;
                if (aSize.w > 3.5) transformed += up * 0.35;    // wake rides on the waves, not in them
                vCityPos = transformed;
            `);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLocal; varying vec4 vSize; varying vec3 vTint;')
            .replace('#include <color_fragment>', `#include <color_fragment>
                diffuseColor.rgb = vTint;
                float kind = vSize.w;
                // Glass band (windows / windscreens).
                float band = step(0.05, vLocal.y) * step(vLocal.y, 0.35);
                if (kind < 1.5) band *= step(abs(vLocal.z), 0.3);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.035, 0.04), band);
                // Boats: dark boot-top at the waterline.
                if (kind > 2.5 && kind < 3.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.07, 0.08), step(vLocal.y, -0.38));`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                {
                    float kind = vSize.w;
                    float front = step(0.48, vLocal.z), back = step(vLocal.z, -0.48);
                    float lamp = step(-0.2, vLocal.y) * step(vLocal.y, 0.05) * step(0.25, abs(vLocal.x));
                    vec3 e = vec3(0.0);
                    if (kind < 1.5) e = (front * vec3(1.0, 0.95, 0.85) * 6.0 + back * vec3(1.0, 0.05, 0.02) * 2.5) * lamp;
                    else if (kind < 3.5) e = vec3(1.0, 0.85, 0.6) * 0.8 * step(0.05, vLocal.y) * step(vLocal.y, 0.35);
                    totalEmissiveRadiance = e * uNight * uLightLevel;
                }`);
        patchCommon(shader, uniforms, { vertexWorld: false });
    };
    m.customProgramCacheKey = () => 'city-movers';
    return withCityLights(m);
}

/** Point lights rendered as sprites: street lights, signals, aviation beacons. */
export function pointLightsMaterial(uniforms) {
    return new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uPixelRatio: { value: 1 } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `
            uniform float uTime, uNight, uLightLevel, uPixelRatio, uReduced, uDeck;
            uniform float uHazeDensity, uHazeHeight;
            attribute vec3 aColor; attribute vec4 aMode; // mode, phase, size, dayVisible
            varying vec3 vColor; varying float vAlpha;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                float dist = -mv.z;
                float mode = aMode.x;
                float on = mix(aMode.w, 1.0, uNight) * uLightLevel;
                vec3 col = aColor;
                if (mode == 1.0) on *= mix(.55+.45*sin(uTime*2.7+aMode.y*6.28),.6,uReduced);            // aviation (30 fpm)
                if (mode == 2.0) {                                                         // traffic signal
                    float ph = fract(uTime / 60.0 + aMode.y);
                    col = ph < 0.45 ? vec3(0.2, 1.0, 0.4) : ph < 0.5 ? vec3(1.0, 0.7, 0.1) : vec3(1.0, 0.1, 0.05);
                }
                if (mode == 3.0) on *= mix(.25+.22*sin(uTime*2.+aMode.y*6.28),.3,uReduced);           // strobe
                float hazeT = exp(-dist * uHazeDensity * 0.6);
                vColor = col; vAlpha = on * hazeT * (uDeck < 0. ? smoothstep(uDeck-45.,uDeck+45.,(modelMatrix*vec4(position,1.)).y) : 1.);
                gl_PointSize = clamp(aMode.z * 900.0 / dist, 1.2, 9.0) * uPixelRatio;
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: `
            varying vec3 vColor; varying float vAlpha;
            void main() {
                vec2 p = gl_PointCoord - 0.5;
                float d = length(p);
                float a = smoothstep(0.5, 0.0, d);
                a = a * a;
                if (vAlpha * a < 0.003) discard;
                gl_FragColor = vec4(vColor * a * vAlpha * 3.0, 1.0);
            }`,
    });
}
