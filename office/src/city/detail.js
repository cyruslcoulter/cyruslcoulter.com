import * as THREE from 'three';
import { ASSET_ROOT } from '../config.js';

/**
 * Scanned detail for the city (Poly Haven, CC0), shared by every facade, roof and
 * ground pixel. Two texture arrays, one layer per material, 512 px each:
 *   city_detail_color.webp  albedo as a ratio to the scan's mean colour (x0.4, sRGB),
 *                           so it modulates each building's own tint and averages to 1
 *                           in the far mips (no tone shift with distance)
 *   city_detail_data.webp   RG tangent normal (GL), B = 0.5 + roughness deviation
 * Both are vertical strips (512 x 512*layers) unpacked into DataArrayTextures.
 * See docs/texture-quality.md ("City texture changes") for sources and scales.
 */
export const DETAIL_LAYERS = [
    // id                       scan                       metres per tile
    ['CONCRETE', 'concrete_wall_008', 2.71],
    ['STONE', 'sandstone_blocks_04', 3.0],
    ['BRICK', 'red_brick', 1.4],
    ['METAL', 'corrugated_iron_02', 2.7],
    ['ASPHALT_AERIAL', 'aerial_asphalt_01', 30.0],
    ['ASPHALT', 'asphalt_02', 3.0],
    ['PAVING', 'concrete_floor_worn_001', 3.0],
    ['GRAVEL', 'gravel_stones', 2.0],
    ['BITUMEN', 'bitumen', 20.0],
];
export const LAYER = Object.fromEntries(DETAIL_LAYERS.map(([k], i) => [k, i]));
export const LAYER_SIZE = Object.fromEntries(DETAIL_LAYERS.map(([k, , s]) => [k, s]));
const N = DETAIL_LAYERS.length;

function arrayTexture(data, size, colorSpace) {
    const t = new THREE.DataArrayTexture(data, size, size, N);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = colorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
}

/** Neutral 1x1 layers (ratio 1, flat normal, no roughness change) until the scans arrive. */
export function neutralDetail() {
    const col = new Uint8Array(4 * N), dat = new Uint8Array(4 * N);
    for (let i = 0; i < N; i++) { col.set([170, 170, 170, 255], i * 4); dat.set([128, 128, 128, 255], i * 4); }
    return { color: arrayTexture(col, 1, THREE.SRGBColorSpace), data: arrayTexture(dat, 1, THREE.NoColorSpace) };
}

async function strip(name) {
    const res = await fetch(ASSET_ROOT + 'textures/' + name + '.webp');
    if (!res.ok) throw new Error(name + ': ' + res.status);
    const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const w = bmp.width, h = bmp.height;
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    bmp.close?.();
    const px = ctx.getImageData(0, 0, w, h).data;
    if (h !== w * N) throw new Error(name + ': expected ' + N + ' layers');
    return { data: new Uint8Array(px.buffer, px.byteOffset, px.byteLength), size: w };
}

/**
 * Load both strips into the shared uniforms. Never throws: on any failure the city
 * keeps the neutral layers and renders exactly as it did without scans.
 */
export async function loadDetail(uniforms) {
    try {
        const [c, d] = await Promise.all([strip('city_detail_color'), strip('city_detail_data')]);
        const old = [uniforms.uDetCol.value, uniforms.uDetData.value];
        uniforms.uDetCol.value = arrayTexture(c.data, c.size, THREE.SRGBColorSpace);
        uniforms.uDetData.value = arrayTexture(d.data, d.size, THREE.NoColorSpace);
        old.forEach((t) => t?.dispose());
        return true;
    } catch (e) {
        console.warn('city: detail textures unavailable', e);
        return false;
    }
}

/**
 * GLSL shared by the facade, ground and detail materials. Sample with explicit
 * gradients (computed in uniform control flow) so branches never break the mips.
 *   cityDetail(uv, gx, gy, layer) -> albedo ratio, normal xy, roughness deviation
 * Two samples at unrelated scales/rotations hide the repeat of large-area layers.
 */
export const DETAIL_GLSL = `
uniform highp sampler2DArray uDetCol;
uniform highp sampler2DArray uDetData;
struct Det { vec3 alb; vec2 n; float r; };
Det cityDetail(vec2 uv, vec2 gx, vec2 gy, float layer) {
    Det d;
    vec3 p = vec3(uv, layer);
    d.alb = textureGrad(uDetCol, p, gx, gy).rgb * 2.5;
    vec3 t = textureGrad(uDetData, p, gx, gy).rgb;
    d.n = t.xy * 2.0 - 1.0;
    d.r = t.z - 0.5;
    return d;
}
// Same layer at two scales, the second rotated ~37 degrees and offset, blended by a
// low-frequency mask: no grid of repeats survives on roads, roofs and plazas.
Det cityDetail2(vec2 uv, vec2 gx, vec2 gy, float layer, float mask) {
    const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
    Det a = cityDetail(uv, gx, gy, layer);
    Det b = cityDetail(R * uv * 0.73 + vec2(0.37, 0.71), R * gx * 0.73, R * gy * 0.73, layer);
    b.n = transpose(R) * b.n;
    Det o;
    o.alb = mix(a.alb, b.alb, mask);
    o.n = mix(a.n, b.n, mask);
    o.r = mix(a.r, b.r, mask);
    return o;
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
// Fade factor for detail whose features are fine: 1 while a texel band of 'feature'
// metres spans several pixels, 0 once it is under a pixel (prevents normal shimmer).
float detFade(float px, float feature) { return 1.0 - smoothstep(feature * 0.25, feature, px); }
`;
