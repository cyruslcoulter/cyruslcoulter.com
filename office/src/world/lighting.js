import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { ROOM, LIGHT_KELVIN } from '../config.js';

const { minX, maxX, minZ, maxZ, height: H } = ROOM;

/** Approximate blackbody colour (Tanner Helland fit), returned in linear RGB. */
export function kelvin(k) {
    const t = k / 100;
    let r, g, b;
    if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; }
    else { r = 329.698727446 * (t - 60) ** -0.1332047592; g = 288.1221695283 * (t - 60) ** -0.0755148492; }
    if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    const c = new THREE.Color();
    c.setRGB(Math.min(255, Math.max(0, r)) / 255, Math.min(255, Math.max(0, g)) / 255, Math.min(255, Math.max(0, b)) / 255, THREE.SRGBColorSpace);
    return c;
}

/**
 * The lighting rig groups every light into independently controllable circuits
 * (sun, cove, downlights, display). Each circuit stores its design intensity so
 * future scenes, controls and dynamic environment lighting can dim or re-colour it.
 */
export class LightingRig {
    constructor(scene, anchors, quality) {
        RectAreaLightUniformsLib.init();
        this.scene = scene;
        this.group = new THREE.Group();
        this.group.name = 'Lighting';
        scene.add(this.group);
        this.circuits = new Map();
        const warm = kelvin(LIGHT_KELVIN);
        this.warm = warm;

        // --- Daylight: sun through the glazing. Shadow frustum fitted to the room.
        const sun = new THREE.DirectionalLight(kelvin(5600), 5.5);
        sun.name = 'Sun';
        sun.castShadow = true;
        sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
        const cam = sun.shadow.camera;
        cam.left = -4.6; cam.right = 4.6; cam.top = 4.6; cam.bottom = -4.6; cam.near = 1; cam.far = 40;
        sun.shadow.bias = -0.00025;
        sun.shadow.normalBias = 0.02;
        sun.shadow.radius = 3;
        sun.target.position.set(0, 1.0, 0);
        this.group.add(sun, sun.target);
        this.sun = sun;
        this.sky = new THREE.HemisphereLight(0xc5dbff,0x928577,.4);
        this.group.add(this.sky);
        this.addCircuit('skylight',[this.sky]);
        sun.layers.enable(1);
        this.sky.layers.enable(1);
        this.sunDirection = new THREE.Vector3();
        this.setSunDirection(new THREE.Vector3(0.66, 0.42, -0.62));
        this.addCircuit('sun', [sun]);

        // --- Cove: concealed 2850 K LED wall-washers in the perimeter slot.
        const cove = [];
        const strips = [];
        const stripMat = new THREE.MeshBasicMaterial({ color: warm.clone().multiplyScalar(4.0) });
        stripMat.name = 'coveStrip';
        this.stripMaterial = stripMat;
        const wall = (x, z, len, axis, aimX, aimZ) => {
            // lookAt() orients the emitter; with +Y up its width runs along the wall.
            const light = new THREE.RectAreaLight(warm, 30.0, len, 0.06);
            light.position.set(x, H + 0.1, z);
            light.lookAt(aimX, H - 1.4, aimZ);
            cove.push(light);
            this.group.add(light);
            const strip = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? len : 0.012, 0.008, axis === 'z' ? len : 0.012), stripMat);
            strip.position.set(x, H + 0.14, z);
            strips.push(strip);
            this.group.add(strip);
        };
        wall(minX + 0.12, (minZ + maxZ - 0.16) / 2, maxZ - minZ - 0.2, 'z', minX - 0.2, (minZ + maxZ) / 2);
        wall((minX + 0.16 + maxX) / 2, maxZ - 0.12, maxX - minX - 0.2, 'x', (minX + maxX) / 2, maxZ + 0.2);
        this.addCircuit('cove', cove, strips);

        // --- Recessed downlights (spot luminaires).
        const downs = [];
        const lenses = [];
        anchors.downlights.forEach((d, i) => {
            const s = new THREE.SpotLight(warm, 14 * d.lumens, 8, THREE.MathUtils.degToRad(d.cone), 0.55, 2);
            s.position.set(d.x, H - 0.05, d.z);
            s.target.position.set(...d.aim);
            s.name = 'Downlight' + i;
            // Desk task lights and the plant accent give grounded contact shadows.
            if (quality.shadowMap >= 2048 && (i === 0 || i === 1 || i === 3)) {
                s.castShadow = true;
                s.shadow.mapSize.set(1024, 1024);
                s.shadow.bias = -0.0004;
                s.shadow.normalBias = 0.015;
                s.shadow.radius = 4;
                s.shadow.camera.near = 0.1;
                s.shadow.camera.far = 6;
            }
            this.group.add(s, s.target);
            downs.push(s);
            const lens = new THREE.Mesh(new THREE.CircleGeometry(0.017, 24), stripMat);
            lens.rotation.x = Math.PI / 2; // face down
            lens.position.set(d.x, H - 0.0028, d.z);
            this.group.add(lens);
            lenses.push(lens);
        });
        this.addCircuit('downlights', downs, lenses);
        for (const light of [sun,...downs]) {
            light.shadow.autoUpdate = false;
            light.shadow.needsUpdate = true;
        }
        this.lastShadow = new THREE.Vector3();
    }

    setDaylight(s, elevation, transmission) {
        const f = THREE.MathUtils.smoothstep;
        const k = 5.65*f(elevation,-.018,.235)*s.sun*transmission*s.light;
        const moon = s.night >= .999 ? .035*s.sun : 0;
        const sun = this.circuits.get('sun'), sky = this.circuits.get('skylight');
        sun.design[0] = k+moon;
        this.sun.intensity = sun.level*sun.design[0];
        this.sun.color.copy(kelvin(s.night > .9 ? 8300 : 3200+2480*f(elevation,0,.4)));
        this.sun.shadow.radius = 2+4*s.cloud;
        if (this.lastShadow.distanceToSquared(this.sunDirection) > .000001) {
            this.lastShadow.copy(this.sunDirection);
            this.sun.shadow.needsUpdate = true;
        }
        this.sky.color.copy(kelvin(6800+2000*s.cloud+1700*s.night));
        sky.design[0] = s.energy*(.59+.52*s.cloud)+.078+s.flash*.52;
        this.sky.intensity = sky.level*sky.design[0];
        // Each circuit retains its own user level across changes in daylight.
        for (const name of ['cove','downlights']) {
            const c = this.circuits.get(name);
            const gain = c.level*(1-.56*s.energy);
            c.lights.forEach((l,i) => { l.intensity = c.design[i]*gain; });
            if (name === 'cove') this.stripMaterial.color.copy(this.warm).multiplyScalar(4*gain);
        }
    }

    setSunDirection(dir) {
        this.sunDirection.copy(dir).normalize();
        this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDirection, 20);
    }

    addCircuit(name, lights, emissives = []) {
        this.circuits.set(name, {
            lights, emissives, level: 1,
            design: lights.map((l) => l.intensity),
        });
    }

    /** Dim a circuit (0 = off, 1 = design level). Emissive fixtures follow. */
    setLevel(name, level) {
        const c = this.circuits.get(name);
        if (!c) return;
        c.level = level;
        c.lights.forEach((l, i) => { l.intensity = c.design[i] * level; l.visible = level > 0; });
        for (const e of c.emissives) e.visible = level > 0.01;
    }

    /** Register an external light (e.g. a display's glow) as its own circuit. */
    addExternal(name, light) {
        this.group.add(light);
        this.addCircuit(name, [light]);
    }

    dispose() {
        this.group.traverse((o) => {
            o.geometry?.dispose();
            if (o.material && o.material !== this.stripMaterial) o.material.dispose();
            o.dispose?.();
            if (o.shadow?.map) o.shadow.map.dispose();
        });
        this.stripMaterial.dispose();
        this.scene.remove(this.group);
    }
}
