import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { ASSET_ROOT } from '../config.js';

// Central asset registry: every GPU resource created for the office is tracked here
// so leaving the environment releases textures, geometry and materials.
export class Assets {
    constructor(renderer, onProgress = () => {}) {
        this.renderer = renderer;
        this.manager = new THREE.LoadingManager();
        this.loaded = 0;
        this.total = 0;
        this.idleWaiters = [];
        this.manager.onStart = (_url, loaded, total) => { this.loaded = loaded; this.total = total; };
        this.manager.onProgress = (_url, loaded, total) => {
            this.loaded = loaded;
            this.total = total;
            onProgress(loaded / Math.max(total, 1));
            if (loaded >= total) this.idleWaiters.splice(0).forEach((fn) => fn());
        };
        this.manager.onError = (url) => console.warn('office: failed to load', url);
        this.textureLoader = new THREE.TextureLoader(this.manager);
        this.gltf = new GLTFLoader(this.manager);
        this.gltf.setMeshoptDecoder(MeshoptDecoder);
        this.textures = new Map();
        this.owned = new Set();
        this.maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
        this.anisotropy = Math.min(16, this.maxAnisotropy);
        this.sizes = {};
    }

    async init() {
        const res = await fetch(ASSET_ROOT + 'textures/textures.json');
        this.sizes = await res.json();
    }

    /** Resolves once every queued texture/model request has finished. */
    whenIdle() {
        if (this.loaded >= this.total) return Promise.resolve();
        return new Promise((resolve) => this.idleWaiters.push(resolve));
    }

    track(resource) {
        if (resource) this.owned.add(resource);
        return resource;
    }

    /** Load a texture once. kind: 'color' (sRGB) or 'data' (linear: normal/orm). */
    texture(name, kind = 'data') {
        const key = name + ':' + kind;
        if (this.textures.has(key)) return this.textures.get(key);
        let done;
        const ready = new Promise((resolve) => { done = resolve; });
        const tex = this.textureLoader.load(ASSET_ROOT + 'textures/' + name + '.webp', done, undefined, done);
        tex.userData.ready = ready; // resolves when the image has loaded (or failed)
        tex.colorSpace = kind === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = this.anisotropy;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        this.textures.set(key, tex);
        this.track(tex);
        return tex;
    }

    /**
     * A PBR texture set authored at a known physical size. UVs in the scene are
     * expressed in metres, so repeat = 1 / size gives correct real-world scale.
     */
    pbrSet(name, { albedo = true, normal = true, orm = true } = {}) {
        const size = this.sizes[name] ?? 1;
        const [sx, sy] = Array.isArray(size) ? size : [size, size];
        const set = {};
        const prep = (tex) => {
            tex.repeat.set(1 / sx, 1 / sy);
            return tex;
        };
        if (albedo) set.map = prep(this.texture(name + '_albedo', 'color'));
        if (normal) set.normalMap = prep(this.texture(name + '_normal'));
        if (orm) {
            const t = prep(this.texture(name + '_orm'));
            set.roughnessMap = t;
            set.aoMap = t;
        }
        return set;
    }

    /** One shared Basis transcoder for every KTX2 texture (glTF and standalone). */
    ktx2() {
        if (!this.ktx2Loader) {
            this.ktx2Loader = new KTX2Loader(this.manager).setTranscoderPath('/office/build/')
                .setWorkerLimit(2).detectSupport(this.renderer);
            this.gltf.setKTX2Loader(this.ktx2Loader);
        }
        return this.ktx2Loader;
    }

    async model(name) {
        const gltf = await this.gltf.loadAsync(ASSET_ROOT + 'models/' + name + '.glb');
        gltf.scene.traverse((o) => {
            if (o.isMesh) {
                this.track(o.geometry);
                o.castShadow = true;
                o.receiveShadow = true;
            }
        });
        return gltf.scene;
    }

    setAnisotropy(level) {
        this.anisotropy = Math.min(level, this.maxAnisotropy);
        for (const tex of this.textures.values()) {
            tex.anisotropy = this.anisotropy;
            tex.needsUpdate = true;
        }
    }

    dispose() {
        this.ktx2Loader?.dispose();
        this.ktx2Loader = null;
        for (const r of this.owned) r.dispose?.();
        this.owned.clear();
        this.textures.clear();
    }
}

/** Dispose every geometry/material/texture reachable from an object tree. */
export function disposeTree(root) {
    const seen = new Set();
    root.traverse((o) => {
        if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) {
            if (seen.has(m)) continue;
            seen.add(m);
            for (const v of Object.values(m)) if (v?.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
            m.dispose();
        }
    });
}

/**
 * Re-project UVs as a world-scale box mapping (1 UV unit = 1 m). grainAxis (0 = x,
 * 1 = y, 2 = z) is mapped to V so wood grain follows the long dimension.
 */
export function boxUV(geometry, { grainAxis = null, offset = [0, 0] } = {}) {
    const pos = geometry.attributes.position;
    const nrm = geometry.attributes.normal;
    const uv = new Float32Array(pos.count * 2);
    const p = [0, 0, 0];
    const n = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
        p[0] = pos.getX(i); p[1] = pos.getY(i); p[2] = pos.getZ(i);
        n[0] = Math.abs(nrm.getX(i)); n[1] = Math.abs(nrm.getY(i)); n[2] = Math.abs(nrm.getZ(i));
        const ax = n[0] > n[1] && n[0] > n[2] ? 0 : n[1] > n[2] ? 1 : 2;
        let [ui, vi] = [0, 1, 2].filter((a) => a !== ax);
        if (grainAxis !== null && ui === grainAxis) [ui, vi] = [vi, ui];
        uv[i * 2] = p[ui] + offset[0];
        uv[i * 2 + 1] = p[vi] + offset[1];
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geometry;
}
