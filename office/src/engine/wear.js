import * as THREE from 'three';
import { register } from './patches.js';

/**
 * Surface imperfections in roughness only (docs/texture-quality.md, rule 6): finger
 * grease, hairline scratches and dust from one shared, tiling mask
 * (tools/detail_maps.py: R grease, G scratches, B dust), sampled in the mesh's
 * metre-scale UVs. Each channel pulls roughness toward its own target, so grease can
 * dull a gloss surface (glass, lacquer, chrome) or polish a matte one (keycaps,
 * rubber, powder coat), as it does on real objects. Clear-coated materials get the
 * same change on the coat, which is where their visible gloss is.
 *
 * @param tex      the 'wear' texture (linear data)
 * @param size     physical size of the mask in metres (textures.json)
 * @param grease   [amount, target roughness]
 * @param scratch  [amount, target roughness]
 * @param dust     [amount, target roughness]
 * @param offset   UV offset so materials sharing the mask do not share smudges
 */
export function wear(material, tex, { size = 0.5, grease = [0, 0.5], scratch = [0, 0.5], dust = [0, 0.9], offset = [0, 0] } = {}) {
    const prev = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        prev?.call(material, shader, renderer);
        shader.uniforms.uWearMap = { value: tex };
        shader.uniforms.uWearXform = { value: new THREE.Vector3(1 / size, offset[0], offset[1]) };
        shader.uniforms.uWearGrease = { value: new THREE.Vector2(...grease) };
        shader.uniforms.uWearScratch = { value: new THREE.Vector2(...scratch) };
        shader.uniforms.uWearDust = { value: new THREE.Vector2(...dust) };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vWearUv;\nuniform vec3 uWearXform;')
            .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWearUv = uv * uWearXform.x + uWearXform.yz;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
                varying vec2 vWearUv;
                uniform sampler2D uWearMap;
                uniform vec2 uWearGrease, uWearScratch, uWearDust;
                vec3 wearMask;`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
                wearMask = texture2D( uWearMap, vWearUv ).rgb * vec3( uWearGrease.x, uWearScratch.x, uWearDust.x );
                roughnessFactor = mix( roughnessFactor, uWearGrease.y, wearMask.r );
                roughnessFactor = mix( roughnessFactor, uWearScratch.y, wearMask.g );
                roughnessFactor = mix( roughnessFactor, uWearDust.y, wearMask.b );`)
            .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
                #ifdef USE_CLEARCOAT
                material.clearcoatRoughness = mix( material.clearcoatRoughness, max( uWearGrease.y, material.clearcoatRoughness ), wearMask.r );
                material.clearcoatRoughness = mix( material.clearcoatRoughness, max( uWearScratch.y, material.clearcoatRoughness ), wearMask.g );
                material.clearcoatRoughness = mix( material.clearcoatRoughness, uWearDust.y, wearMask.b );
                #endif`);
    };
    material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|wear';
    material.needsUpdate = true;
    register(material, (copy) => wear(copy, tex, { size, grease, scratch, dust, offset }));
    return material;
}
