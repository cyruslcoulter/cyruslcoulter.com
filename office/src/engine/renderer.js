import { CityCopy } from '../weather/glass.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { QUALITY } from '../config.js';

/**
 * The far city pass draws only the city layer. three.js builds shadow maps inside the
 * first render that finds a light flagged for update, and only from objects visible to
 * that render's camera, so letting the city pass go first produced sun and downlight
 * shadow maps with no office in them (the floor took full sun through the walls by day).
 * Hold shadow updates during this pass; the interior pass builds them from the office.
 */
class CityRenderPass extends RenderPass {
    render(renderer, ...rest) {
        const auto = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        try { super.render(renderer, ...rest); } finally { renderer.shadowMap.autoUpdate = auto; }
    }
}

/**
 * WebGL2 renderer with an HDR (half-float, MSAA) post chain:
 *   scene -> GTAO ambient occlusion -> restrained bloom -> ACES filmic + sRGB output.
 */
export class OfficeRenderer {
    constructor(canvas, qualityName = 'high') {
        this.canvas = canvas;
        const r = new THREE.WebGLRenderer({
            canvas, antialias: false, powerPreference: 'high-performance', stencil: false,
            alpha: false, preserveDrawingBuffer: false,
        });
        if (!r.capabilities.isWebGL2) throw new Error('WebGL2 is required');
        r.outputColorSpace = THREE.SRGBColorSpace;
        r.toneMapping = THREE.ACESFilmicToneMapping;
        r.toneMappingExposure = 0.5;
        r.shadowMap.enabled = true;
        r.shadowMap.type = THREE.PCFShadowMap;
        r.shadowMap.autoUpdate = true;
        r.info.autoReset = false;
        this.renderer = r;
        this.qualityName = qualityName;
        this.quality = QUALITY[qualityName];
        this.composer = null;
        this.info = { frameMs: 0, fps: 0 };
    }

    /**
     * Two depth ranges in one frame: the city (6 m .. 40 km) is drawn first with its
     * own camera, then the depth buffer is cleared and the office (5 cm .. 160 m) is
     * drawn over it. Each range keeps full depth precision, so neither distant roads
     * nor close-up furniture z-fight.
     */
    setupPipeline(scene, camera, cityCamera = null) {
        this.scene = scene;
        this.camera = camera;
        this.cityCamera = cityCamera;
        this.buildComposer();
    }

    buildComposer() {
        for (const p of this.composer?.passes || []) p.dispose?.();
        this.composer?.dispose();
        const q = this.quality;
        const r = this.renderer;
        const { w, h } = this.size();
        r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
        r.setSize(w, h, false);
        const pr = r.getPixelRatio();
        const target = new THREE.WebGLRenderTarget(w * pr, h * pr, {
            type: THREE.HalfFloatType, samples: q.msaa, colorSpace: THREE.LinearSRGBColorSpace,
        });
        const composer = new EffectComposer(r, target);
        composer.setPixelRatio(pr);
        composer.setSize(w, h);
        if (this.cloudPass) {
            // Volumetric clouds first: the sky in the city pass composites them.
            this.cloudPass.setQuality(q.clouds ?? null);
            this.cloudPass.camera = this.cityCamera ?? this.camera;
            composer.addPass(this.cloudPass);
        }
        if (this.cityCamera) {
            composer.addPass(new CityRenderPass(this.scene, this.cityCamera));
            this.cityCopy = new CityCopy();
            composer.addPass(this.cityCopy);
            const interior = new RenderPass(this.scene, this.camera);
            interior.clear = false;
            interior.clearDepth = true;
            composer.addPass(interior);
        } else composer.addPass(new RenderPass(this.scene, this.camera));
        if (q.ao) {
            const ao = new GTAOPass(this.scene, this.camera, w * pr, h * pr);
            ao.output = GTAOPass.OUTPUT.Default;
            ao.blendIntensity = 0.85;
            ao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: q.aoSamples, distanceFallOff: 1.0 });
            ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
            // The G-buffer pass uses an override material, which would turn alpha-tested
            // foliage into solid quads and treat glass as an occluder. Skip both.
            const scene = this.scene;
            ao._overrideVisibility = function () {
                const cache = this._visibilityCache;
                scene.traverse((o) => {
                    if (!o.visible) return;
                    const mat = o.material;
                    if (o.isPoints || o.isLine || o.isLine2 || o.userData.noAO || mat?.transparent || mat?.alphaTest > 0) {
                        o.visible = false;
                        cache.push(o);
                    }
                });
            };
            composer.addPass(ao);
            this.ao = ao;
        } else this.ao = null;
        if (q.bloom) {
            // High threshold: only sun glints, lamp lenses and the sky bloom slightly.
            const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.1, 0.5, 0.95);
            composer.addPass(bloom);
        }
        composer.addPass(new OutputPass());
        this.composer = composer;
    }

    setQuality(name) {
        if (!QUALITY[name] || name === this.qualityName) return false;
        this.qualityName = name;
        this.quality = QUALITY[name];
        this.buildComposer();
        return true;
    }

    size() {
        const w = this.canvas.clientWidth || window.innerWidth;
        const h = this.canvas.clientHeight || window.innerHeight;
        return { w, h };
    }

    resize() {
        const { w, h } = this.size();
        for (const cam of [this.camera, this.cityCamera]) {
            if (!cam) continue;
            cam.aspect = w / h;
            cam.updateProjectionMatrix();
        }
        this.renderer.setSize(w, h, false);
        this.composer.setPixelRatio(this.renderer.getPixelRatio());
        this.composer.setSize(w, h);
    }

    render(dt) {
        if (this.cityCamera) {
            this.cityCamera.position.copy(this.camera.position);
            this.cityCamera.quaternion.copy(this.camera.quaternion);
            if (this.cityCamera.fov !== this.camera.fov) { this.cityCamera.fov = this.camera.fov; this.cityCamera.updateProjectionMatrix(); }
            this.cityCamera.updateMatrixWorld();
        }
        // Count both depth ranges and all post passes in the performance HUD.
        this.renderer.info.reset();
        this.composer.render(dt);
    }

    dispose() {
        for (const p of this.composer?.passes || []) p.dispose?.();
        this.composer?.dispose();
        this.renderer.dispose();
        this.renderer.forceContextLoss();
    }
}
