import * as THREE from 'three';

/**
 * Image-based lighting from reflection probes.
 *  1. A sky probe (Preetham sky -> prefiltered PMREM) lights and reflects the exterior.
 *  2. An interior probe is captured at eye height in the middle of the room with the
 *     sky probe active, then recaptured with itself active. Using the lit room as its
 *     own environment approximates two bounces of indirect light (walnut-warmed
 *     fill, concrete bounce under the desk) and gives the floor, glass, screens and
 *     metal correct interior reflections.
 */
export class EnvironmentProbes {
    constructor(renderer, scene, exterior) {
        this.renderer = renderer;
        this.scene = scene;
        this.exterior = exterior;
        this.pmrem = new THREE.PMREMGenerator(renderer);
        this.targets = [];
    }

    build({ size = 256, bounces = 2, position = new THREE.Vector3(0, 1.45, -0.2) } = {}) {
        const skyScene = new THREE.Scene();
        const sky = this.exterior.sky.clone();
        skyScene.add(sky);
        const skyTarget = this.pmrem.fromScene(skyScene, 0, 1, 20000, { size: 256 });
        this.targets.push(skyTarget);
        this.skyEnv = skyTarget.texture;
        // Exterior materials keep the sky probe; the interior gets the room probe.
        this.exterior.city.traverse((o) => { if (o.material) o.material.envMap = this.skyEnv; });

        this.scene.environment = this.skyEnv;
        this.scene.environmentIntensity = 1.0;
        for (let i = 0; i < bounces; i++) {
            const t = this.pmrem.fromScene(this.scene, 0, 0.05, 20000, { size, position });
            this.scene.environment = t.texture;
            this.targets.push(t);
        }
        this.roomEnv = this.scene.environment;
        // Drop intermediate bounce targets.
        while (this.targets.length > 2) {
            const old = this.targets.splice(1, 1)[0];
            old.dispose();
        }
        return this.roomEnv;
    }

    dispose() {
        for (const t of this.targets) t.dispose();
        this.pmrem.dispose();
        this.scene.environment = null;
    }
}
