import * as THREE from 'three';
import { register } from './patches.js';

/**
 * Repetition-free sampling for large tiled surfaces (walls, floors, ceilings).
 *
 * Hex-tiling after Heitz and Neyret (2018) and Mikkelsen, "Practical Real-Time
 * Hex-Tiling" (JCGT 2022): texture space is cut into a triangle grid; every grid
 * vertex owns a random offset, and each pixel blends the three samples of its triangle
 * with sharpened barycentric weights, biased toward the brighter sample so detail is
 * not averaged away. Offsets are translations only, so normal maps stay valid without
 * rotating their vectors. Samples use the unmodified UV derivatives (textureGrad), so
 * mipmapping and anisotropic filtering behave as if the texture tiled normally.
 *
 * A second, very low frequency layer ("macro") varies tone and roughness over metres,
 * so a whole wall never reads as one patch repeated.
 *
 * Every map the material uses (map, normal, roughness, AO) goes through the same
 * function with the same UVs, so all channels stay registered with each other.
 */
const GLSL = /* glsl */`
vec2 atHash( vec2 p ) {
    p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) );
    return fract( sin( p ) * 43758.5453 );
}
float atNoise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    float a = atHash( i ).x, b = atHash( i + vec2( 1, 0 ) ).x, c = atHash( i + vec2( 0, 1 ) ).x, d = atHash( i + vec2( 1, 1 ) ).x;
    return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}
// Barycentric weights and the three owning vertices of the triangle containing st.
void atGrid( vec2 st, out vec3 w, out vec2 v1, out vec2 v2, out vec2 v3 ) {
    st *= 3.4641016; // 2*sqrt(3): cell spacing in tiles
    vec2 sk = vec2( st.x - 0.57735027 * st.y, 1.15470054 * st.y );
    vec2 base = floor( sk );
    vec3 t = vec3( fract( sk ), 0.0 );
    t.z = 1.0 - t.x - t.y;
    float s = step( 0.0, -t.z ), s2 = 2.0 * s - 1.0;
    w = vec3( -t.z * s2, s - t.y * s2, s - t.x * s2 );
    v1 = base + vec2( s, s );
    v2 = base + vec2( s, 1.0 - s );
    v3 = base + vec2( 1.0 - s, s );
}
uniform float uAtCell;
uniform vec3 uAtAxis; // xy: which axes the offsets move along, z: cell scale along V
vec4 atSample( sampler2D tex, vec2 uv ) {
    vec2 dx = dFdx( uv ), dy = dFdy( uv );
    vec3 w; vec2 v1, v2, v3;
    atGrid( uv * vec2( 1.0, uAtAxis.z ) / uAtCell, w, v1, v2, v3 );
    vec4 c1 = textureGrad( tex, uv + atHash( v1 ) * uAtAxis.xy, dx, dy );
    vec4 c2 = textureGrad( tex, uv + atHash( v2 ) * uAtAxis.xy, dx, dy );
    vec4 c3 = textureGrad( tex, uv + atHash( v3 ) * uAtAxis.xy, dx, dy );
    // Sharpen the blend and favour the more contrasted sample (Mikkelsen's
    // luminance-weighted variant), which keeps the scan's crisp detail.
    vec3 lum = vec3( dot( c1.rgb, vec3( .299, .587, .114 ) ), dot( c2.rgb, vec3( .299, .587, .114 ) ), dot( c3.rgb, vec3( .299, .587, .114 ) ) );
    w = pow( w, vec3( 7.0 ) ) * mix( vec3( 1.0 ), 0.5 + lum, 0.6 );
    w /= max( w.x + w.y + w.z, 1e-5 );
    return c1 * w.x + c2 * w.y + c3 * w.z;
}
uniform float uAtMacro, uAtMacroScale;
float atMacro( vec2 uv ) {
    vec2 p = uv * uAtMacroScale;
    return ( atNoise( p ) * 0.6 + atNoise( p * 2.7 + 7.3 ) * 0.3 + atNoise( p * 7.9 - 3.1 ) * 0.1 ) - 0.5;
}
`;

/**
 * @param material  a MeshStandardMaterial / MeshPhysicalMaterial with tiled maps
 * @param cell      grid cell size in texture tiles (smaller hides more, blurs more)
 * @param macro     strength of the metre-scale tone/roughness variation (0..~0.2)
 * @param macroScale frequency of that variation in texture tiles
 * @param grain     for directional textures whose features run along V (wood grain):
 *                  offsets move only along V and cells are stretched along it, so
 *                  each grain line keeps its position across cell borders and only
 *                  the figure along it changes. Plain hex-tiling would cross-fade
 *                  parallel lines into ghosted doubles.
 */
export function antiTile(material, { cell = 0.75, macro = 0.08, macroScale = 0.35, grain = false } = {}) {
    const prev = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        prev?.call(material, shader, renderer);
        shader.uniforms.uAtCell = { value: cell };
        shader.uniforms.uAtMacro = { value: macro };
        shader.uniforms.uAtMacroScale = { value: macroScale };
        shader.uniforms.uAtAxis = { value: grain ? new THREE.Vector3(0, 1, 0.3) : new THREE.Vector3(1, 1, 1) };
        let f = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL);
        const swap = (chunk, from, to) => {
            f = f.replace(`#include <${chunk}>`, THREE.ShaderChunk[chunk].replace(from, to));
        };
        swap('map_fragment', 'texture2D( map, vMapUv )',
            'atSample( map, vMapUv ); sampledDiffuseColor.rgb *= 1.0 + uAtMacro * 2.0 * atMacro( vMapUv )');
        swap('normal_fragment_maps', 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz', 'vec3 mapN = atSample( normalMap, vNormalMapUv ).xyz');
        swap('roughnessmap_fragment', 'texture2D( roughnessMap, vRoughnessMapUv )',
            'atSample( roughnessMap, vRoughnessMapUv ); texelRoughness.g *= 1.0 - uAtMacro * 1.5 * atMacro( vRoughnessMapUv + 11.0 )');
        swap('aomap_fragment', 'texture2D( aoMap, vAoMapUv )', 'atSample( aoMap, vAoMapUv )');
        shader.fragmentShader = f;
    };
    material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + `|antitile${cell}-${macro}-${macroScale}`;
    material.needsUpdate = true;
    register(material, (copy) => antiTile(copy, { cell, macro, macroScale, grain }));
    return material;
}
