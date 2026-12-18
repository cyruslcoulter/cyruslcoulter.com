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
        for (const target of previous) target.dispose();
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
