import * as THREE from 'three';
import { antiTile } from './antitile.js';

// Physically based material library. Albedo values follow measured reflectance
// ranges (e.g. walnut ~0.05-0.12, polished concrete ~0.25-0.35, black powder coat
// ~0.03) and every surface carries some roughness variation so nothing reads as CG.
export function createMaterials(assets) {
    const t = assets.track.bind(assets);
    const std = (o) => t(new THREE.MeshStandardMaterial(o));
    const phys = (o) => t(new THREE.MeshPhysicalMaterial(o));

    const floor = assets.pbrSet('floor_concrete');
    const wall = assets.pbrSet('wall_concrete');
    const ceiling = assets.pbrSet('ceiling_concrete');
    const walnut = assets.pbrSet('walnut');
    const rug = assets.pbrSet('rug_wool');
    const brushed = assets.pbrSet('brushed_metal', { albedo: false });
    const powder = assets.pbrSet('powder_coat', { albedo: false });
    const mesh = assets.pbrSet('chair_mesh');
    const fabric = assets.pbrSet('chair_fabric');
    const felt = assets.pbrSet('felt');
    const mulch = assets.pbrSet('mulch');

    const m = {};
    // Polished, densified and sealed concrete: low but not mirror-like reflections.
    m.floor = phys({ ...floor, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.5, 0.5),
        clearcoat: 0.35, clearcoatRoughness: 0.18, aoMapIntensity: 0.6 });
    m.wallConcrete = std({ ...wall, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8) });
    m.ceilingConcrete = std({ ...ceiling, roughness: 1, metalness: 0, color: 0xe8e6e2 });
    // Satin-lacquered walnut veneer.
    // Oiled, matt wall veneer: no lacquer layer, so grazing daylight does not grey it out.
    m.walnut = std({ ...walnut, roughness: 1.35, metalness: 0, normalScale: new THREE.Vector2(0.6, 0.6) });
    m.walnutDesk = phys({ ...walnut, roughness: 0.92, metalness: 0, normalScale: new THREE.Vector2(0.6, 0.6),
        clearcoat: 0.45, clearcoatRoughness: 0.22 });
    m.rug = std({ ...rug, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(1.6, 1.6), aoMapIntensity: 1 });
    m.rugBorder = std({ ...rug, roughness: 1, metalness: 0, color: 0x6c6862, normalScale: new THREE.Vector2(1.2, 1.2) });
    m.steel = std({ ...powder, color: 0x0b0b0c, roughness: 1, metalness: 0.0 });
    m.steelMullion = std({ ...powder, color: 0x0e0e0f, roughness: 0.9, metalness: 0.0 });
    m.brushed = std({ ...brushed, color: 0xc9c6c0, roughness: 1, metalness: 1, metalnessMap: brushed.roughnessMap,
        normalScale: new THREE.Vector2(0.35, 0.35) });
    m.chrome = std({ color: 0xe6e6e6, roughness: 0.07, metalness: 1 });
    m.aluDark = std({ color: 0x2a2a2d, roughness: 0.42, metalness: 1 });
    m.plastic = std({ color: 0x111112, roughness: 0.48, metalness: 0 });
    m.rubber = std({ color: 0x0f0f0f, roughness: 0.88, metalness: 0 });
    m.chairMesh = std({ ...mesh, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    m.chairFabric = std({ ...fabric, roughness: 1, metalness: 0 });
    m.felt = std({ ...felt, roughness: 1, metalness: 0 });
    // Scanned sets on big surfaces: hex-tiled so no repeat grid shows, plus a
    // metre-scale tone and roughness drift (docs/texture-quality.md).
    antiTile(m.floor, { cell: 0.7, macro: 0.07, macroScale: 0.45 });
    antiTile(m.wallConcrete, { cell: 0.7, macro: 0.08, macroScale: 0.5 });
    antiTile(m.ceilingConcrete, { cell: 0.8, macro: 0.05, macroScale: 0.6 });
    antiTile(m.walnut, { cell: 0.9, macro: 0.04, macroScale: 0.6 });
    antiTile(m.rug, { cell: 0.8, macro: 0.05, macroScale: 0.15 });
    m.keycap = std({ color: 0x1b1b1d, roughness: 0.62, metalness: 0 });
    m.ceramic = phys({ color: 0xd9d4ca, roughness: 0.22, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.12 });
    m.paper = std({ color: 0xe0dacb, roughness: 0.92, metalness: 0 });
    m.cover = std({ color: 0x18181a, roughness: 0.72, metalness: 0 });
    m.glassDark = phys({ color: 0x050506, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 });
    m.planter = std({ ...powder, color: 0x262628, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(2.5, 2.5) });
    m.mulch = std({ ...mulch, roughness: 1, metalness: 0 });
    m.pebble = std({ color: 0x1d1d1f, roughness: 0.55, metalness: 0 });
    m.stem = std({ color: 0x3e5b2c, roughness: 0.55, metalness: 0 });
    m.sheath = std({ color: 0x5e4a33, roughness: 0.85, metalness: 0 });
    m.led = std({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 0.6 });
    m.reveal = std({ color: 0x050505, roughness: 0.9, metalness: 0 });
    m.ventSlot = std({ color: 0x020202, roughness: 0.95, metalness: 0 });

    // Strelitzia leaves: alpha-tested tears, double-sided, with a cheap
    // transmission term so sunlit blades glow through from behind.
    m.leaves = [0, 1, 2].map((i) => {
        const set = {
            map: assets.texture('leaf_' + i + '_albedo', 'color'),
            normalMap: assets.texture('leaf_' + i + '_normal'),
            roughnessMap: assets.texture('leaf_' + i + '_orm'),
        };
        for (const tex of Object.values(set)) tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        const mat = std({ ...set, roughness: 1.25, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5,
            normalScale: new THREE.Vector2(0.8, 0.8) });
        addLeafTranslucency(mat);
        return mat;
    });

    // Interior side of architectural glass. Reflections come from the environment;
    // a slight green-grey tint matches low-iron laminated units.
    // Visible transmittance ~0.72: the pane darkens the view by its opacity and
    // adds specular reflection on top (premultiplied by the physical BRDF).
    m.glass = phys({ color: 0x0d1211, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.28,
        envMapIntensity: 1.0, specularIntensity: 1, ior: 1.52, depthWrite: false,
        side: THREE.DoubleSide });
    // The cove emitters sit inside a ceiling slot that hides them from the windows; an
    // area light has no occlusion, so keep its analytic highlight off the glazing.
    m.glass.onBeforeCompile = m.glassPatch = (shader) => {
        const inline = (src) => {
            for (let i = 0; i < 4; i++) src = src.replace(/^[ \t]*#include +<([\w./]+)>/gm, (mm, n) => THREE.ShaderChunk[n] ?? mm);
            return src.replace(/\bNUM_RECT_AREA_LIGHTS\b/g, '0');
        };
        shader.vertexShader = inline(shader.vertexShader);
        shader.fragmentShader = inline(shader.fragmentShader
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
                roughnessFactor += .008*(1.+sin(dot(vBoxWorld,vec3(5.1,1.3,4.2))));
                float grazing = 1.-abs(dot(normalize(vViewPosition),normalize(vNormal)));
                diffuseColor.a += (1.-diffuseColor.a)*pow(clamp(grazing,0.,1.),5.);`));
    };
    m.glass.customProgramCacheKey = () => 'glass-no-area';
    m.glass.userData.patchLast = true; // inline includes only after other patches
    m.screenGlass = phys({ color: 0x000000, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02 });
    return m;
}

/** Wrap-lighting translucency for thin foliage (approximates subsurface transmission). */
function addLeafTranslucency(material) {
    material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            #if NUM_DIR_LIGHTS > 0
            {
                vec3 L = directionalLights[ 0 ].direction;
                float back = clamp( -dot( normal, L ), 0.0, 1.0 );
                vec3 V = normalize( vViewPosition );
                float view = pow( clamp( dot( V, L ), 0.0, 1.0 ), 2.0 ) * 0.6 + 0.4;
                reflectedLight.directDiffuse += back * view * directionalLights[ 0 ].color * diffuseColor.rgb * vec3( 0.9, 1.15, 0.45 ) * 0.22;
            }
            #endif`,
        );
    };
    material.customProgramCacheKey = () => 'leaf-translucency';
}

/** Map Blender material names in the GLBs to the tuned library entries. */
export function bindModelMaterials(root, m) {
    const map = {
        walnut: m.walnutDesk, steel_black: m.steel, brushed_metal: m.brushed, chrome: m.chrome,
        aluminium_dark: m.aluDark, plastic_black: m.plastic, rubber: m.rubber, chair_mesh: m.chairMesh,
        chair_fabric: m.chairFabric, felt: m.felt, keycap: m.keycap, ceramic: m.ceramic, paper: m.paper,
        notebook_cover: m.cover, glass_dark: m.glassDark, planter: m.planter, mulch: m.mulch, pebble: m.pebble,
        stem: m.stem, sheath: m.sheath, leaf_0: m.leaves[0], leaf_1: m.leaves[1], leaf_2: m.leaves[2],
        status_led: m.led, screen: m.screenGlass,
    };
    const unknown = new Set();
    root.traverse((o) => {
        if (!o.isMesh) return;
        const name = o.material?.name;
        const old = o.material;
        if (map[name]) {
            o.material = map[name];
            old.dispose();
        } else unknown.add(name);
        if (name?.startsWith('leaf_')) o.castShadow = true;
    });
    if (unknown.size) console.warn('office: unmapped materials', [...unknown]);
}

/**
 * Parallax-corrected (box-projected) reflections for the interior: reflection rays are
 * intersected with the room's box before sampling the probe, so reflections of the
 * cove light, desk and walls sit where those objects are instead of at infinity.
 */
export function applyBoxProjection(materials, { min, max, probe }) {
    const done = new Set();
    for (const mat of materials) {
        if (!mat || done.has(mat) || !(mat.isMeshStandardMaterial)) continue;
        done.add(mat);
        const prev = mat.onBeforeCompile;
        const prevKey = mat.customProgramCacheKey?.bind(mat);
        const last = mat.userData.patchLast;
        mat.onBeforeCompile = (shader, renderer) => {
            if (!last) prev?.call(mat, shader, renderer);
            shader.uniforms.uBoxMin = { value: min };
            shader.uniforms.uBoxMax = { value: max };
            shader.uniforms.uProbePos = { value: probe };
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vBoxWorld;')
                .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBoxWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', `#include <common>
                    varying vec3 vBoxWorld;
                    uniform vec3 uBoxMin, uBoxMax, uProbePos;
                    vec3 boxProject( vec3 dir ) {
                        vec3 t1 = ( uBoxMax - vBoxWorld ) / dir, t2 = ( uBoxMin - vBoxWorld ) / dir;
                        vec3 tf = max( t1, t2 );
                        float t = min( min( tf.x, tf.y ), tf.z );
                        return normalize( vBoxWorld + dir * max( t, 0.0 ) - uProbePos );
                    }`)
                .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment)
                .replace('reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
                    'reflectVec = boxProject( transformDirectionByInverseViewMatrix( reflectVec, viewMatrix ) );');
            if (last) prev?.call(mat, shader, renderer);
        };
        mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|boxproj';
        mat.needsUpdate = true;
    }
}
