import * as THREE from 'three';

/**
 * Physical displays: two desk monitors (IPS) and the 98-inch wall display (OLED).
 *
 * Each Display owns its panel material: an emissive image under a glossy glass layer.
 *   - power:       soft OLED-style fade on/off; off = true black glass with reflections
 *   - brightness:  0..1 owner setting on top of the panel's rated luminance (nits)
 *   - content:     a "source" (shared wallpaper texture, or an application canvas)
 *   - viewing angle: IPS monitors lose ~30 % luminance off-axis, OLED stays flat
 * Screens are calibrated relative to the camera exposure so a ~200-nit panel sits just
 * below white instead of clipping into bloom.
 */
export class Display {
    constructor(id, screenMesh, { nits = 200, aspect = 16 / 9, panel = 'ips' } = {}) {
        this.id = id;
        this.mesh = screenMesh;
        this.aspect = aspect;
        this.nits = nits;
        this.panel = panel;
        this.power = 1;            // target power state (0 / 1)
        this.level = 1;            // animated power level
        this.brightness = 1;       // owner setting 0..1
        this.gain = 1;             // content gain (e.g. the site's wallpaper dimming)
        this.adapt = 1;
        this.app = null;           // id of the application currently shown, if any
        this.focus = 1;            // eye adaptation while the screen is being used
        this.material = new THREE.MeshPhysicalMaterial({
            // Anti-reflection front: ~2% reflectance with a slight haze, so the
            // room reads in the screen faintly and softly, never as a mirror.
            color: 0x000000, emissive: 0xffffff, emissiveIntensity: 0,
            roughness: 0.075, metalness: 0, specularIntensity: 0.55,
        });
        this.material.name = 'display:' + id;
        const falloff = panel === 'ips' ? 0.32 : 0;
        this.material.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                {
                    // Off-axis luminance falloff of the panel technology.
                    float c = clamp( dot( normalize( vViewPosition ), normal ), 0.0, 1.0 );
                    totalEmissiveRadiance *= mix( ${(1 - falloff).toFixed(2)}, 1.0, sqrt( c ) );
                }`);
        };
        this.material.customProgramCacheKey = () => 'display-' + panel;
        screenMesh.material = this.material;
        screenMesh.castShadow = false;
        screenMesh.userData.display = id;
        this.texture = null;
        this.listeners = new Set();
        this.apply();
    }

    /** Recompute emissive output from power, brightness, gain and adaptation. */
    apply() {
        const on = this.texture ? this.level : 0;
        this.material.emissiveIntensity = (this.nits / 200) * 0.42 * (0.25 + 0.75 * this.brightness) * this.gain * on * this.focus / this.adapt;
    }

    setBrightness(nits = this.nits, adapt = this.adapt) {
        this.nits = nits;
        this.adapt = adapt;
        this.apply();
    }

    setOwnerBrightness(v) { this.brightness = THREE.MathUtils.clamp(v, 0, 1); this.apply(); this.emit(); }
    setPower(on) { this.power = on ? 1 : 0; this.emit(); }
    toggle() { this.setPower(!this.power); }
    get on() { return this.power > 0; }

    /** Animate the power level (~0.45 s up, 0.3 s down). Returns true while changing. */
    update(dt) {
        if (this.level === this.power) return false;
        const rate = this.power ? dt / 0.45 : dt / 0.3;
        this.level = this.power ? Math.min(1, this.level + rate) : Math.max(0, this.level - rate);
        this.apply();
        return true;
    }

    /**
     * Show a texture (shared wallpaper view or an app canvas). `fit` crops it to fill
     * the panel (object-fit: cover). Textures are not owned by the display.
     */
    setSource(texture, { gain = 1, fit = true } = {}) {
        this.texture = texture;
        this.gain = gain;
        if (texture && fit) {
            const img = texture.image;
            const ia = (img?.videoWidth || img?.width || 16) / (img?.videoHeight || img?.height || 9);
            if (ia > this.aspect) { texture.repeat.set(this.aspect / ia, 1); texture.offset.set((1 - this.aspect / ia) / 2, 0); }
            else { texture.repeat.set(1, ia / this.aspect); texture.offset.set(0, (1 - ia / this.aspect) / 2); }
        }
        this.material.emissiveMap = texture;
        this.material.needsUpdate = true;
        this.apply();
    }

    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit() { for (const fn of this.listeners) fn(this); }

    dispose() { this.material.dispose(); this.listeners.clear(); }
}

/**
 * The site's wallpaper, resolved from the same published layout the homepage uses
 * (/api/layout -> backgrounds[0], appearance.backgroundDimming). One image download is
 * shared by every display; owner changes are picked up on focus and by polling.
 */
export class Wallpaper {
    constructor() {
        this.source = undefined;
        this.texture = null;
        this.dimming = 0;
        this.layout = null;
        this.listeners = new Set();
    }

    async refresh() {
        let layout = null;
        try {
            const res = await fetch('/api/layout', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
            if (res.ok) layout = await res.json();
        } catch { /* offline: keep the current wallpaper */ }
        if (!layout) {
            if (!this.texture) this.setTexture(solidTexture('#0a0a0a'));
            return false;
        }
        const layoutChanged=JSON.stringify(layout)!==JSON.stringify(this.layout);
        this.layout = layout;
        const photo = layout.backgrounds?.[0];
        const src = photo ? (photo.assetId ? `/api/layout?background=${encodeURIComponent(photo.assetId)}` : photo.dataUrl) : null;
        const dimming = (layout.appearance?.backgroundDimming ?? 0) / 100;
        const changed = src !== this.source || dimming !== this.dimming;
        this.dimming = dimming;
        if (src !== this.source) {
            this.source = src;
            // No published photo: the homepage shows its solid #0a0a0a page background.
            const image = src ? await loadImage(src) : null;
            this.setTexture(image ? imageTexture(image) : solidTexture('#0a0a0a'));
        }
        if (changed||layoutChanged) for (const fn of this.listeners) fn(this);
        this.emitLayout?.(layout);
        return changed;
    }

    setTexture(tex) {
        const old = this.texture;
        this.texture = tex;
        old?.dispose();
    }

    /** A per-display view of the shared image (same GPU upload, its own crop). */
    view() {
        if (!this.texture) return null;
        const t = this.texture.clone();
        t.needsUpdate = true;
        return t;
    }

    get gain() { return 1 - this.dimming * 0.85; }
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    dispose() { this.texture?.dispose(); this.listeners.clear(); }
}

export class DisplaySystem {
    constructor() {
        this.displays = new Map();
        this.wallpaper = new Wallpaper();
        this.views = new Map();
        this.wallpaper.onChange(() => this.applyWallpaper());
    }

    register(id, mesh, options) {
        const d = new Display(id, mesh, options);
        this.displays.set(id, d);
        return d;
    }

    get(id) { return this.displays.get(id); }

    /** Load the site background and show it on every display not running an app. */
    async loadLandingBackground() {
        await this.wallpaper.refresh();
        this.applyWallpaper();
        this.poll = setInterval(() => this.wallpaper.refresh(), 45000);
        this.onFocus = () => this.wallpaper.refresh();
        window.addEventListener('focus', this.onFocus);
    }

    applyWallpaper() {
        for (const d of this.displays.values()) if (!d.app) this.showWallpaper(d.id);
    }

    /** Return a display to the shared wallpaper (its default state). */
    showWallpaper(id) {
        const d = this.get(id);
        if (!d) return;
        d.app = null;
        this.views.get(id)?.dispose();
        const view = this.wallpaper.view();
        this.views.set(id, view);
        d.setSource(view, { gain: this.wallpaper.gain });
        d.emit();
    }

    /** Follow the renderer exposure (relative to the daytime calibration of 0.78). */
    setAdaptation(exposure) {
        for (const d of this.displays.values()) d.setBrightness(d.nits, exposure / 0.78);
    }

    update(dt) {
        let changed = false;
        for (const d of this.displays.values()) changed = d.update(dt) || changed;
        return changed;
    }

    /** Average colour of the wallpaper (for the wall display's light spill). */
    averageColor() {
        const img = this.wallpaper.texture?.image;
        if (!img || !img.width) return new THREE.Color(0.2, 0.2, 0.2);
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
        clearInterval(this.poll);
        if (this.onFocus) window.removeEventListener('focus', this.onFocus);
        for (const v of this.views.values()) v?.dispose();
        for (const d of this.displays.values()) d.dispose();
        this.displays.clear();
        this.wallpaper.dispose();
    }
}

function loadImage(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

function imageTexture(image) {
    const tex = new THREE.Texture(image);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;             // screen UVs come from glTF
    tex.anisotropy = 8;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    return tex;
}

function solidTexture(color) {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 9;
    const g = c.getContext('2d');
    g.fillStyle = color;
    g.fillRect(0, 0, 16, 9);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
