import * as THREE from 'three';

/**
 * Image-based lighting from reflection probes.
 *  1. City probe: captured above the river among the towers, so glass curtain walls and
 *     the water reflect sky *and* neighbouring buildings.
 *  2. Interior probe: captured in the office with the city visible through the glass,
 *     then recaptured with itself active (two light bounces of indirect light).
 * The city and sky live on their own render layer; they are exposed to the probe
 * cameras only while capturing.
 */
export class EnvironmentProbes {
    constructor(renderer, scene) {
        this.renderer = renderer;
        this.scene = scene;
        this.pmrem = new THREE.PMREMGenerator(renderer);
        this.targets = [];
    }

    expose(roots, on) {
        for (const r of roots) r?.traverse((o) => { if (on) o.layers.enable(0); else o.layers.disable(0); });
    }

    build({ size = 256, bounces = 2, position = new THREE.Vector3(0, 1.45, -0.2), outdoor = [], city = null, cityProbeAt = null, hide = [] } = {}) {
        const previous = this.targets;
        this.targets = [];
        this.generation = (this.generation || 0) + 1;
        this.position = position.clone();
        this.expose(outdoor, true);
        // Luminaire lenses/strips are tiny bright sources that would smear into
        // streaks in the parallax-free probe; they still light the room directly.
        const wasVisible = hide.map((o) => o.visible);
        hide.forEach((o) => { o.visible = false; });
        if (city && cityProbeAt) {
            // Hide the office interior so it does not appear in façade reflections.
            const t = this.pmrem.fromScene(this.scene, 0, 5, 40000, { size: 256, position: cityProbeAt });
            this.targets.push(t);
            this.cityEnv = t.texture;
            city.setEnvMaps(this.cityEnv);
        }
        this.scene.environment = this.cityEnv || null;
        this.scene.environmentIntensity = 1.0;
        for (let i = 0; i < bounces; i++) {
            const t = this.pmrem.fromScene(this.scene, 0, 0.05, 40000, { size, position });
            this.scene.environment = t.texture;
            this.targets.push(t);
        }
        this.expose(outdoor, false);
        hide.forEach((o, i) => { o.visible = wasVisible[i]; });
        // Keep the city probe and the last interior bounce.
        while (this.targets.length > 2) this.targets.splice(this.targets.length - 2, 1)[0].dispose();
        this.roomEnv = this.scene.environment;
        this.roomTarget = this.targets[this.targets.length - 1];
        for (const target of previous) target.dispose();
        return this.roomEnv;
    }

    /**
     * Recapture only the interior probe after the room itself changes (lights switched,
     * a door opened or closed), one cube face per frame so it never stalls a frame. Each
     * pass lights the room with the previous probe, so two passes give a second bounce.
     * Resolves to the new texture, or null if a full rebuild superseded it.
     */
    async refreshRoom({ next, size, outdoor = [], hide = [], passes = 2, before, after }) {
        if (!this.roomTarget || !this.position) return null;
        const generation = this.generation, r = this.renderer;
        for (let pass = 0; pass < passes; pass++) {
            const target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
            const cube = new THREE.CubeCamera(0.05, 40000, target);
            cube.coordinateSystem = r.coordinateSystem;
            cube.updateCoordinateSystem();
            cube.position.copy(this.position);
            cube.updateMatrixWorld(true);
            try {
                for (let face = 0; face < 6; face++) {
                    await next();
                    if (generation !== this.generation) return null;
                    const rt = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, shown = hide.map((o) => o.visible);
                    try {
                        r.shadowMap.autoUpdate = false;
                        this.expose(outdoor, true);
                        hide.forEach((o) => { o.visible = false; });
                        before?.();
                        r.setRenderTarget(target, face);
                        r.clear();
                        r.render(this.scene, cube.children[face]);
                    } finally {
                        after?.();
                        r.setRenderTarget(rt);
                        r.shadowMap.autoUpdate = auto;
                        this.expose(outdoor, false);
                        hide.forEach((o, i) => { o.visible = shown[i]; });
                    }
                }
                await next();
                if (generation !== this.generation) return null;
                const filtered = this.pmrem.fromCubemap(target.texture);
                const old = this.roomTarget, i = this.targets.indexOf(old);
                if (i >= 0) this.targets[i] = filtered; else this.targets.push(filtered);
                this.roomTarget = filtered;
                this.roomEnv = this.scene.environment = filtered.texture;
                old.dispose();
            } finally {
                target.dispose();
            }
        }
        return this.roomEnv;
    }

    dispose(all = true) {
        for (const t of this.targets) t.dispose();
        this.targets = [];
        if (all) {
            this.pmrem.dispose();
            this.scene.environment = null;
        }
    }
}
