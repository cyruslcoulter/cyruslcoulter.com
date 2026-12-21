import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ASSET_ROOT } from '../config.js';
import { CLOUDS } from './clouds.js';

/**
 * Volumetric clouds: a raymarched cloud slab between the cloud base and top, rendered
 * at reduced resolution with temporal accumulation and composited by the sky shader.
 *
 * Shape: the shared advected weather field (clouds.js) says where cloud can form, so
 * building shadows and the light meter keep agreeing with the sky. A tileable 3D
 * Perlin-Worley volume (tools/cloud_noise.py) shapes the masses and a Worley detail
 * volume erodes their edges: wispy bases, cauliflower tops (Schneider, "The real-time
 * volumetric cloudscapes of Horizon Zero Dawn", SIGGRAPH 2015).
 * Light: Beer-Lambert extinction toward the sun with a "powder" darkening of thin
 * edges, a two-lobe Henyey-Greenstein phase (silver lining toward the sun), sky and
 * ground ambient by height, and at night the city's own glow on the cloud base.
 * Type follows the weather: fair-weather cumulus, a flatter stratus deck as cover
 * closes in, deep dark-based cloud when it rains.
 */
export class CloudPass extends Pass {
    constructor(cityUniforms, skyUniforms) {
        super();
        this.needsSwap = false;
        this.clear = false;
        this.cityUniforms = cityUniforms;
        this.skyUniforms = skyUniforms;
        this.settings = null;
        this.targets = [];
        this.frame = 0;
        this.size = new THREE.Vector2(1, 1);
        this.prevVP = new THREE.Matrix4();
        this.camera = null;
        const shape = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
        const detail = new THREE.Data3DTexture(new Uint8Array(1), 1, 1, 1);
        detail.format = THREE.RedFormat;
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                ...cityUniforms,
                uShape: { value: shape }, uDetail: { value: detail },
                uInvProj: { value: new THREE.Matrix4() }, uInvView: { value: new THREE.Matrix4() },
                uPrevVP: { value: new THREE.Matrix4() }, uPrev: { value: null }, uHistory: { value: 0 },
                uCam: { value: new THREE.Vector3() }, uSteps: { value: 32 }, uFrame: { value: 0 },
                uEnergy: skyUniforms.uEnergy, uFlash: skyUniforms.uFlash, uStrike: skyUniforms.uStrike,
                uMist: skyUniforms.uMist, uClock: { value: 0 },
            },
            vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: FRAGMENT,
            depthTest: false, depthWrite: false,
        });
        this.quad = new FullScreenQuad(this.material);
        this.ready = this.load(shape, detail);
    }

    async load(shape, detail) {
        const buf = new Uint8Array(await (await fetch(ASSET_ROOT + 'textures/cloud_noise.bin')).arrayBuffer());
        const S = 64, D = 32;
        const mk = (data, n, format) => {
            const t = new THREE.Data3DTexture(data, n, n, n);
            t.format = format;
            t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
            t.minFilter = t.magFilter = THREE.LinearFilter;
            t.unpackAlignment = 1;
            t.needsUpdate = true;
            return t;
        };
        this.material.uniforms.uShape.value = mk(buf.subarray(0, S * S * S * 4), S, THREE.RGBAFormat);
        this.material.uniforms.uDetail.value = mk(buf.subarray(S * S * S * 4, S * S * S * 4 + D * D * D), D, THREE.RedFormat);
        shape.dispose(); detail.dispose();
        this.loaded = true;
    }

    /** settings: { scale, steps } or null to fall back to the flat cloud deck. */
    setQuality(settings) {
        this.settings = settings;
        this.enabled = !!settings;
        this.disposeTargets();
        this.skyUniforms.uCloudOn.value = 0;
    }

    setSize(width, height) {
        this.size.set(width, height);
        this.disposeTargets();
    }

    disposeTargets() {
        for (const t of this.targets) t.dispose();
        this.targets = [];
    }

    render(renderer) {
        const s = this.settings, cam = this.camera;
        if (!s || !cam || !this.loaded) { this.skyUniforms.uCloudOn.value = 0; return; }
        const w = Math.max(16, Math.ceil(this.size.x * s.scale)), h = Math.max(16, Math.ceil(this.size.y * s.scale));
        if (!this.targets.length) {
            for (let i = 0; i < 2; i++) this.targets.push(new THREE.WebGLRenderTarget(w, h, {
                type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
            }));
            this.history = false;
        }
        const [cur, prev] = this.frame % 2 ? [this.targets[1], this.targets[0]] : [this.targets[0], this.targets[1]];
        const u = this.material.uniforms;
        cam.updateMatrixWorld();
        u.uInvProj.value.copy(cam.projectionMatrixInverse);
        u.uInvView.value.copy(cam.matrixWorld);
        u.uCam.value.setFromMatrixPosition(cam.matrixWorld);
        u.uPrevVP.value.copy(this.prevVP);
        u.uPrev.value = prev.texture;
        u.uHistory.value = this.history ? 0.88 : 0;
        u.uSteps.value = s.steps;
        u.uFrame.value = this.frame % 64;
        u.uClock.value = performance.now() / 1000;
        const rt = renderer.getRenderTarget();
        renderer.setRenderTarget(cur);
        this.quad.render(renderer);
        renderer.setRenderTarget(rt);
        // Rotation-only view-projection: clouds are kilometres away, so translation
        // inside the office does not move them on screen.
        const view = new THREE.Matrix4().extractRotation(cam.matrixWorldInverse);
        this.prevVP.multiplyMatrices(cam.projectionMatrix, view);
        this.history = true;
        this.frame++;
        const sky = this.skyUniforms;
        sky.uCloudTex.value = cur.texture;
        sky.uCloudOn.value = 1;
        sky.uCloudRes.value.copy(this.size);
    }

    /** Probe captures (cube cameras) cannot use a screen-space result: flat deck there. */
    flat(fn) {
        const on = this.skyUniforms.uCloudOn.value;
        this.skyUniforms.uCloudOn.value = 0;
        try { return fn(); } finally { this.skyUniforms.uCloudOn.value = on; }
    }

    dispose() {
        this.disposeTargets();
    }

    destroy() {
        this.disposeTargets();
        this.quad.dispose();
        this.material.uniforms.uShape.value?.dispose();
        this.material.uniforms.uDetail.value?.dispose();
        this.material.dispose();
    }
}

const FRAGMENT = /* glsl */`
precision highp float;
precision highp sampler3D;
uniform sampler3D uShape, uDetail;
uniform sampler2D uPrev;
uniform mat4 uInvProj, uInvView, uPrevVP;
uniform vec3 uCam, uSunDir, uHazeColor, uSunHazeColor, uStrike;
uniform float uSteps, uFrame, uHistory, uNight, uEnergy, uFlash, uMist, uRain, uHazeDensity, uClock, uTime;
uniform vec2 uWind;
varying vec2 vUv;
${CLOUDS}

float remap(float x, float a, float b, float c, float d) { return c + (x - a) / max(b - a, 1e-4) * (d - c); }
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

float gBase, gThick, gStrat, gStorm;

// Height profile: rounded cumulus tops and flat bases; a stratus deck is a flat slab.
float profile(float h) {
    float cu = smoothstep(0.0, 0.07, h) * smoothstep(1.0, 0.45, h);
    float st = smoothstep(0.0, 0.18, h) * smoothstep(1.0, 0.75, h);
    return mix(cu, st, gStrat);
}

float density(vec3 p, bool fine) {
    float h = (p.y - gBase) / gThick;
    if (h < 0.0 || h > 1.0) return 0.0;
    vec2 q = p.xz - uDrift;
    float cov = smoothstep(0.8, 1.2, massAt(p.xz) + uCloud);
    if (cov < 0.01) return 0.0;
    // Shape: Perlin-Worley masses (3.2 km tile), eroded by its own Worley octaves.
    vec3 sp = vec3(q.x, (p.y - gBase) * 1.3 + uClock * 0.6, q.y) / 3200.0;
    vec4 n = texture(uShape, sp);
    float fbm = n.g * 0.625 + n.b * 0.25 + n.a * 0.125;
    float shape = remap(n.r, fbm - 1.0, 1.0, 0.0, 1.0);
    float base = remap(shape * profile(h), 1.0 - cov, 1.0, 0.0, 1.0) * cov;
    if (base <= 0.0 || !fine) return max(base, 0.0);
    // Detail: wisps under the base, billows over the top; wind shears it.
    vec3 dp = vec3(q.x, p.y, q.y) / 560.0 + vec3(uWind.x, 0.0, uWind.y) * h * 0.02 + uClock * 0.004;
    float d = texture(uDetail, dp).r;
    d = mix(d, 1.0 - d, clamp(h * 5.0, 0.0, 1.0));
    return clamp(remap(base, d * mix(0.35, 0.18, gStrat), 1.0, 0.0, 1.0), 0.0, 1.0);
}

void main() {
    vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec4 view = uInvProj * clip;
    vec3 rd = normalize((uInvView * vec4(view.xyz / view.w, 0.0)).xyz);
    vec4 res = vec4(0.0);

    gStrat = smoothstep(0.55, 0.92, uCloud);
    gStorm = smoothstep(0.25, 0.8, uRain);
    gBase = max(uBase, uCam.y + 60.0);
    gThick = mix(mix(1100.0, 650.0, gStrat), 2600.0, gStorm);

    if (rd.y > 0.012) {
        float t0 = (gBase - uCam.y) / rd.y;
        float t1 = (gBase + gThick - uCam.y) / rd.y;
        t1 = min(t1, t0 + 16000.0);
        if (t0 < 60000.0) {
            float steps = uSteps;
            float dt = (t1 - t0) / steps;
            // Interleaved-gradient jitter, rotated each frame: the history blend turns it
            // into extra samples instead of grain.
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFrame * 5.588, vec2(0.06711056, 0.00583715))));
            float t = t0 + dt * ign;
            vec3 L = uNight > 0.5 ? -uSunDir : uSunDir;            // moon opposite the sun
            L.y = max(L.y, 0.06); L = normalize(L);
            float mu = dot(rd, L);
            float phase = mix(hg(mu, 0.62), hg(mu, -0.25), 0.28) * 4.0 + 0.25;
            float day = 1.0 - uNight;
            float twilight = (1.0 - smoothstep(0.0, 0.22, abs(uSunDir.y))) * day;
            vec3 sun = mix(vec3(1.25, 1.22, 1.15), vec3(2.0, 0.95, 0.45), twilight) * uEnergy * 2.1;
            sun = mix(sun, vec3(0.05, 0.065, 0.09), uNight);
            vec3 skyAmb = mix(uHazeColor * 0.62, vec3(0.02, 0.025, 0.04), uNight);
            vec3 groundAmb = mix(uHazeColor * 0.26, vec3(0.15, 0.11, 0.085), uNight);  // city glow on the base
            float sigma = mix(0.045, 0.06, gStorm);
            float T = 1.0;
            vec3 col = vec3(0.0);
            float firstHit = -1.0;
            for (int i = 0; i < 64; i++) {
                if (float(i) >= steps || T < 0.012) break;
                vec3 p = uCam + rd * t;
                float d = density(p, true);
                if (d > 0.002) {
                    if (firstHit < 0.0) firstHit = t;
                    float h = (p.y - gBase) / gThick;
                    // Sun march: six samples, growing toward the top of the slab.
                    float od = 0.0, ls = gThick * 0.06;
                    vec3 lp = p;
                    for (int j = 0; j < 6; j++) {
                        lp += L * ls;
                        od += density(lp, j < 2) * ls;
                        ls *= 1.55;
                    }
                    // Beer-Lambert toward the sun, plus a softer second term standing in for
                    // multiple scattering (Wrenninge): bases go grey, never black.
                    float Tl = max(exp(-od * sigma), 0.3 * exp(-od * sigma * 0.22));
                    float powder = 1.0 - exp(-d * sigma * 90.0);
                    vec3 amb = mix(groundAmb, skyAmb, clamp(h * 1.4, 0.0, 1.0)) * mix(1.0, 0.55, gStorm);
                    vec3 S = sun * phase * Tl * mix(0.55, 1.0, powder) + amb;
                    S += vec3(0.5, 0.62, 1.0) * uFlash * (0.3 + 1.5 * pow(max(0.0, dot(rd, uStrike)), 6.0)) * (1.0 - h);
                    float st = d * sigma;
                    float Ts = exp(-st * dt);
                    col += T * S * (1.0 - Ts);
                    T *= Ts;
                }
                t += dt;
            }
            float a = 1.0 - T;
            // Aerial perspective: distant cloud fades into the horizon haze.
            float dist = firstHit > 0.0 ? firstHit : t0;
            float haze = exp(-dist * uHazeDensity * 0.35) * (1.0 - uMist * 0.8);
            col = mix(uHazeColor * a, col, haze);
            res = vec4(col, a) * smoothstep(0.012, 0.06, rd.y);
        }
    }
    // Temporal accumulation (rotation-only reprojection; clouds are far away).
    if (uHistory > 0.0) {
        vec4 pc = uPrevVP * vec4(rd, 0.0);
        if (pc.w > 0.0) {
            vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
            if (all(greaterThan(puv, vec2(0.002))) && all(lessThan(puv, vec2(0.998))))
                res = mix(res, texture2D(uPrev, puv), uHistory);
        }
    }
    gl_FragColor = res;
}
`;
