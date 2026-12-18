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
    /** Owner-controllable interior zones. */
    static ZONES = ['cove', 'spots', 'desk', 'slats'];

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
        cam.left = -8.25; cam.right = 8.25; cam.top = 8.25; cam.bottom = -8.25; cam.near = 1; cam.far = 40;
        sun.shadow.bias = -0.00025;
        sun.shadow.normalBias = 0.02;
        sun.shadow.radius = 3;
        sun.target.position.set(-3.3,1,1.22);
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

        // --- Recessed downlights (spot luminaires): desk task pair + room spots.
        const desk = [], spots = [], deskLenses = [], spotLenses = [];
        const lensMat = { desk: new THREE.MeshBasicMaterial({ color: warm.clone().multiplyScalar(4.0) }),
            spots: new THREE.MeshBasicMaterial({ color: warm.clone().multiplyScalar(4.0) }) };
        this.emissiveMaterials = { cove: stripMat, desk: lensMat.desk, spots: lensMat.spots };
        const downs = [];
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
            const isDesk = i < 2;
            const lens = new THREE.Mesh(new THREE.CircleGeometry(0.017, 24), isDesk ? lensMat.desk : lensMat.spots);
            lens.rotation.x = Math.PI / 2; // face down
            lens.position.set(d.x, H - 0.0028, d.z);
            this.group.add(lens);
            (isDesk ? desk : spots).push(s);
            (isDesk ? deskLenses : spotLenses).push(lens);
        });
        this.addCircuit('desk', desk, deskLenses);
        this.addCircuit('spots', spots, spotLenses);

        // --- Walnut slat ceiling: concealed linear LED above the slats washing the
        // felt backer; reads as a soft glow between the slats and lights the desk.
        const z = anchors.slatZone;
        const slat = new THREE.RectAreaLight(warm, 2.2, z.x1 - z.x0 - 0.1, z.z1 - z.z0 - 0.1);
        slat.position.set((z.x0 + z.x1) / 2, anchors.slatBottom + 0.01, (z.z0 + z.z1) / 2);
        slat.lookAt(slat.position.x, 0, slat.position.z);
        this.group.add(slat);
        const slatMat = new THREE.MeshBasicMaterial({ color: warm.clone().multiplyScalar(1.6) });
        this.emissiveMaterials.slats = slatMat;
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(z.x1 - z.x0 - 0.04, z.z1 - z.z0 - 0.04), slatMat);
        glow.rotation.x = Math.PI / 2;
        glow.position.set(slat.position.x, anchors.slatBottom + 0.066, slat.position.z);
        this.group.add(glow);
        this.addCircuit('slats', [slat], [glow]);
        this.slatGlow = glow;
        for (const light of [sun, ...downs]) {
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
        for (const name of LightingRig.ZONES) {
            const c = this.circuits.get(name);
            const gain = c.level*(1-.56*s.energy);
            c.lights.forEach((l,i) => { l.intensity = c.design[i]*gain; });
            const glow = name === 'slats' ? 1.6 : 4;
            this.emissiveMaterials[name].color.copy(this.warm).multiplyScalar(glow*Math.max(c.level, 0.0001)*(1-.4*s.energy));
            for (const e of c.emissives) e.visible = c.level > 0.004;
        }
    }

    setSunDirection(dir) {
        this.sunDirection.copy(dir).normalize();
        this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDirection, 20);
    }

    addCircuit(name, lights, emissives = []) {
        this.circuits.set(name, {
            lights, emissives, level: 1, target: 1,
            design: lights.map((l) => l.intensity),
        });
    }

    /**
     * Set a circuit's target level (0 = off, 1 = design level). Interior zones fade
     * to it like a dimmer (see update); lights stay registered at intensity 0 when off
     * so switching never forces shader recompilation.
     */
    setLevel(name, level, immediate = false) {
        if(this.studio && /^studio[0-8]$/.test(name))return this.studio.level(Number(name.slice(-1)),level);
        const c = this.circuits.get(name);
        if (!c) return;
        c.target = THREE.MathUtils.clamp(level, 0, 1);
        if (immediate || !LightingRig.ZONES.includes(name)) {
            c.level = c.target;
            c.lights.forEach((l, i) => { l.intensity = c.design[i] * c.level; });
        }
    }

    level(name) { return this.circuits.get(name)?.target ?? 0; }

    /** Smooth dimmer response (~0.6 s), applied before the daylight pass each frame. */
    update(dt) {
        for (const name of LightingRig.ZONES) {
            const c = this.circuits.get(name);
            c.level = Math.abs(c.target - c.level) < 0.002 ? c.target : THREE.MathUtils.damp(c.level, c.target, 5, dt);
        }
    }

    /** Register an external light (e.g. a display's glow) as its own circuit. */
    addExternal(name, light) {
        this.group.add(light);
        this.addCircuit(name, [light]);
    }

    dispose() {
        this.group.traverse((o) => {
            o.geometry?.dispose();
            if (o.material && !Object.values(this.emissiveMaterials).includes(o.material)) o.material.dispose();
            o.dispose?.();
            if (o.shadow?.map) o.shadow.map.dispose();
        });
        Object.values(this.emissiveMaterials).forEach((m) => m.dispose());
        this.scene.remove(this.group);
    }
}
