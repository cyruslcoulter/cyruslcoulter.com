import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { ROOM } from '../config.js';

/**
 * Temporary Phase 1 exterior: physically based sky (Preetham with clouds), aerial
 * haze and an instanced field of procedurally windowed towers sized to read
 * correctly from ~280 m up. Phase 2 replaces `city` with the full metropolis; the
 * sky and haze stay and are driven by the future weather system.
 */
export class Exterior {
    constructor(scene, sunDirection) {
        this.scene = scene;
        this.group = new THREE.Group();
        this.group.name = 'Exterior';
        scene.add(this.group);

        const sky = new Sky();
        sky.name = 'Sky';
        sky.scale.setScalar(9000);
        const u = sky.material.uniforms;
        u.turbidity.value = 3.2;
        u.rayleigh.value = 1.1;
        u.mieCoefficient.value = 0.0045;
        u.mieDirectionalG.value = 0.82;
        u.sunPosition.value.copy(sunDirection);
        if (u.cloudCoverage) {
            u.cloudCoverage.value = 0.32;
            u.cloudDensity.value = 0.45;
            u.cloudScale.value = 0.00016;
        }
        this.sky = sky;
        this.group.add(sky);

        // Aerial perspective: very light exponential haze tinted to the horizon.
        this.haze = new THREE.FogExp2(0xb4c3cf, 0.00029);
        scene.fog = this.haze;

        this.city = buildCity();
        this.group.add(this.city);
    }

    update(dt) {
        const u = this.sky.material.uniforms;
        if (u.time) u.time.value += dt;
    }

    dispose() {
        this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
        for (const t of this.city.userData.textures) t.dispose();
        this.scene.remove(this.group);
        this.scene.fog = null;
    }
}

function rand(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function facadeTexture(seed, variant) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 512;
    const g = c.getContext('2d');
    const r = rand(seed);
    // 256 px = 24 m wide (16 bays), 512 px = 48 m tall (12 floors).
    const bays = variant === 1 ? 8 : 16, floors = 12;
    const bw = 256 / bays, fh = 512 / floors;
    const base = variant === 2 ? [74, 78, 84] : variant === 1 ? [128, 122, 112] : [56, 66, 78];
    g.fillStyle = `rgb(${base.join(',')})`;
    g.fillRect(0, 0, 256, 512);
    for (let f = 0; f < floors; f++) {
        for (let b = 0; b < bays; b++) {
            const lit = r();
            const sky = 0.55 + 0.45 * r();
            let col;
            if (variant === 1) col = [44 + 30 * sky, 52 + 30 * sky, 60 + 34 * sky];
            else col = [70 + 70 * sky, 88 + 72 * sky, 104 + 76 * sky];
            if (lit < 0.06) col = [190, 170, 130];
            g.fillStyle = `rgb(${col.map((v) => v | 0).join(',')})`;
            const inset = variant === 1 ? bw * 0.18 : 1;
            g.fillRect(b * bw + inset, f * fh + (variant === 1 ? fh * 0.2 : 2), bw - inset * 2, fh * (variant === 1 ? 0.55 : 0.78));
        }
        g.fillStyle = 'rgba(30,32,36,0.8)';
        g.fillRect(0, f * fh, 256, variant === 1 ? 4 : 3);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
}

function buildCity() {
    const group = new THREE.Group();
    group.name = 'TemporaryCity';
    const street = -ROOM.floorAboveStreet;
    const textures = [facadeTexture(11, 0), facadeTexture(12, 1), facadeTexture(13, 2)];
    group.userData.textures = textures;
    const r = rand(2046);

    // Ground: dark asphalt-and-roof mosaic far below.
    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(16000, 16000),
        new THREE.MeshStandardMaterial({ color: 0x3a3c3e, roughness: 0.95 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = street;
    group.add(ground);

    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const counts = [520, 260, 260];
    textures.forEach((tex, variant) => {
        const mat = new THREE.MeshStandardMaterial({
            map: tex, roughness: variant === 1 ? 0.85 : 0.35, metalness: variant === 1 ? 0 : 0.35,
            emissive: 0x000000,
        });
        // World-space facade mapping so instances of any size keep true floor heights.
        mat.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vCityPos;\nvarying vec3 vCityN;')
                .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
                    vec4 cityWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
                    vCityPos = cityWorld.xyz;
                    vCityN = normalize( mat3( modelMatrix * instanceMatrix ) * objectNormal );`);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vCityPos;\nvarying vec3 vCityN;')
                .replace('#include <map_fragment>', `
                    vec3 an = abs( vCityN );
                    vec2 fuv = an.x > an.z ? vCityPos.zy : vCityPos.xy;
                    fuv /= vec2( 24.0, 48.0 );
                    vec4 sampledDiffuseColor = texture2D( map, fuv );
                    if ( an.y > 0.5 ) sampledDiffuseColor.rgb = vec3( 0.09, 0.092, 0.095 );
                    diffuseColor *= sampledDiffuseColor;`);
        };
        const mesh = new THREE.InstancedMesh(box, mat, counts[variant]);
        const m4 = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        let placed = 0;
        while (placed < counts[variant]) {
            // Polar placement; keep the immediate surroundings open for the view.
            const ang = r() * Math.PI * 2;
            const dist = 160 + Math.pow(r(), 0.7) * 3200;
            const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
            const w = 22 + r() * 38, d = 22 + r() * 38;
            const tallBias = dist < 900 ? 1.0 : 0.75;
            const h = (35 + Math.pow(r(), 2.2) * 420) * tallBias;
            q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (r() < 0.8 ? 0 : r() * 0.6));
            m4.compose(new THREE.Vector3(x, street, z), q, new THREE.Vector3(w, h, d));
            mesh.setMatrixAt(placed, m4);
            const tint = 0.82 + r() * 0.3;
            mesh.setColorAt(placed++, new THREE.Color(tint, tint * (0.97 + r() * 0.05), tint * (0.95 + r() * 0.08)));
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.frustumCulled = false;
        group.add(mesh);
    });
    return group;
}
