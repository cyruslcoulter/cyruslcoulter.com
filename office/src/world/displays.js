import * as THREE from 'three';

/**
 * Display surfaces (two desk monitors and the 98-inch wall display). Each display
 * owns an emissive panel under a glossy glass layer; its content is a swappable
 * source (image now; canvas, video or an interactive UI in later phases) set via
 * setSource(). Brightness is given in nits and converted to scene emissive units.
 */
export class Display {
    constructor(id, screenMesh, { nits = 200, aspect = 16 / 9 } = {}) {
        this.id = id;
        this.mesh = screenMesh;
        this.aspect = aspect;
        this.nits = nits;
        this.material = new THREE.MeshPhysicalMaterial({
            color: 0x000000,
            emissive: 0xffffff,
            emissiveIntensity: 0,
            roughness: 0.04,
            metalness: 0,
            clearcoat: 1,
            clearcoatRoughness: 0.02,
            specularIntensity: 0.6,
        });
        this.material.name = 'display:' + id;
        screenMesh.material = this.material;
        screenMesh.castShadow = false;
        screenMesh.userData.display = id;
        this.texture = null;
        this.setBrightness(nits);
    }

    /**
     * Screen luminance relative to the room: calibrated so a ~200-nit panel sits just
     * below white at the day exposure instead of clipping and blooming. `adapt` is the
     * eye/camera adaptation (exposure) so screens do not flare when the room is dark.
     */
    setBrightness(nits, adapt = this.adapt ?? 1) {
        this.nits = nits;
        this.adapt = adapt;
        this.material.emissiveIntensity = this.texture ? (nits / 200) * 0.42 / adapt : 0;
    }

    /** Show an image/canvas/video element or texture, cropped to fill (object-fit: cover). */
    setSource(source) {
        let tex = source?.isTexture ? source : null;
        if (!tex && source) {
            tex = source instanceof HTMLVideoElement ? new THREE.VideoTexture(source)
                : source instanceof HTMLCanvasElement ? new THREE.CanvasTexture(source)
                    : new THREE.Texture(source);
            tex.needsUpdate = true;
        }
        if (this.texture && this.texture !== tex && this.ownsTexture) this.texture.dispose();
        this.ownsTexture = !source?.isTexture;
        this.texture = tex;
        if (tex) {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.flipY = false; // screen UVs come from glTF (top-left origin)
            tex.needsUpdate = true;
            tex.anisotropy = 8;
            const img = tex.image;
            const ia = (img?.videoWidth || img?.width || 16) / (img?.videoHeight || img?.height || 9);
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            if (ia > this.aspect) { tex.repeat.set(this.aspect / ia, 1); tex.offset.set((1 - this.aspect / ia) / 2, 0); }
            else { tex.repeat.set(1, ia / this.aspect); tex.offset.set(0, (1 - ia / this.aspect) / 2); }
        }
        this.material.emissiveMap = tex;
        this.material.needsUpdate = true;
        this.setBrightness(this.nits);
    }

    /** Average colour of the current content (for the display's light spill). */
    averageColor() {
        const img = this.texture?.image;
        if (!img || !img.width) return new THREE.Color(0, 0, 0);
        const c = document.createElement('canvas');
        c.width = c.height = 8;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, 8, 8);
        const d = g.getImageData(0, 0, 8, 8).data;
        let r = 0, gg = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
        const n = d.length / 4;
        return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
    }

    dispose() {
        if (this.ownsTexture) this.texture?.dispose();
        this.material.dispose();
    }
}

export class DisplaySystem {
    constructor() {
        this.displays = new Map();
    }

    register(id, mesh, options) {
        const d = new Display(id, mesh, options);
        this.displays.set(id, d);
        return d;
    }

    get(id) { return this.displays.get(id); }

    /** Follow the renderer exposure (relative to the daytime calibration of 0.78). */
    setAdaptation(exposure) {
        for (const d of this.displays.values()) d.setBrightness(d.nits, exposure / 0.78);
    }

    /** Every display inherits the website landing-page background for Phase 1. */
    async loadLandingBackground() {
        const img = await loadLandingImage();
        if (!img) return null;
        for (const d of this.displays.values()) d.setSource(img);
        return img;
    }

    dispose() {
        for (const d of this.displays.values()) d.dispose();
        this.displays.clear();
    }
}

/** Resolve the dashboard's current background exactly as the homepage does. */
export async function loadLandingImage() {
    let src = null;
    try {
        const res = await fetch('/api/layout', { signal: AbortSignal.timeout(8000) });
        if (res.ok) {
            const layout = await res.json();
            const photo = layout?.backgrounds?.[0];
            if (photo) src = photo.assetId ? `/api/layout?background=${encodeURIComponent(photo.assetId)}` : photo.dataUrl;
        }
    } catch { /* offline or local preview: fall through */ }
    src ||= '/sunset.webp';
    return new Promise((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => {
            if (src !== '/sunset.webp') { src = '/sunset.webp'; img.src = src; } else resolve(null);
        };
        img.src = src;
    });
}
