import * as THREE from 'three';

/**
 * Hexagon light panels (modelled on Nanoleaf Shapes Hexagons).
 *
 * Each panel is a flat-top hexagon 230 mm point to point and 200 mm across the
 * flats, 6 mm thick with softly rounded edges, standing 4 mm off the wall on its
 * mounting plate (10 mm mounted depth). Panels butt edge to edge through small
 * linkers, leaving a hairline gap. The face is a frosted diffuser: matte warm white
 * when off; when lit, an even glow that falls off slightly toward the rim. Light
 * leaking from the edges washes the wall around each panel. A small controller
 * clips to an outside edge and a thin white power lead drops down behind the desk.
 *
 * State (power, brightness, scene, custom colour, motion, speed) is remembered on
 * this browser, like the real panels keep their last scene.
 */
const R = 0.115;                 // circumradius: 230 mm point to point
const DEPTH = 0.006;             // 6 mm panel edge
const STANDOFF = 0.004;          // mounting plate: 10 mm mounted depth in all
const GAP = 0.003;               // linker hairline between panels
const STORE = 'office-hex-panels';

export const SCENES = [
    { id: 'sunset', name: 'Sunset', colors: ['#ff4f2b', '#ff8a2a', '#ffc15c', '#d8366f'] },
    { id: 'ocean', name: 'Ocean', colors: ['#0a5cff', '#00b3d6', '#2fe0c0', '#1b38b8'] },
    { id: 'aurora', name: 'Aurora', colors: ['#2dff9a', '#14c9c0', '#6a4dff', '#c13dff'] },
    { id: 'forest', name: 'Forest', colors: ['#1f8a3a', '#7fd13b', '#d4e157', '#0f5c2a'] },
    { id: 'candy', name: 'Cotton candy', colors: ['#ff7ad1', '#a07bff', '#6cc8ff', '#ffa3c8'] },
    { id: 'ember', name: 'Ember', colors: ['#ff2a10', '#ff6a14', '#ffa53a', '#b8140a'] },
    { id: 'warm', name: 'Warm white', colors: ['#ffc98a'] },
    { id: 'cool', name: 'Cool white', colors: ['#dfe9ff'] },
];
const DEFAULT = { on: true, brightness: 0.7, scene: 'sunset', custom: '#ff7a1a', motion: 'flow', speed: 0.35 };

/** A flat-top hexagon with rounded corners in the XY plane. */
function hexShape(r, corner) {
    const s = new THREE.Shape();
    const pts = [...Array(6)].map((_, i) => new THREE.Vector2(Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3)).multiplyScalar(r));
    for (let i = 0; i < 6; i++) {
        const p = pts[i], a = pts[(i + 5) % 6], b = pts[(i + 1) % 6];
        const p0 = p.clone().add(a.clone().sub(p).setLength(corner));
        const p1 = p.clone().add(b.clone().sub(p).setLength(corner));
        if (i === 0) s.moveTo(p0.x, p0.y); else s.lineTo(p0.x, p0.y);
        s.quadraticCurveTo(p.x, p.y, p1.x, p1.y);
    }
    s.closePath();
    return s;
}

/** Diffuser glow: even through the middle, easing off toward the rim. */
function glowTexture() {
    const n = 256, c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
    const path = (r) => {
        g.beginPath();
        for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3, x = n / 2 + Math.cos(a) * r, y = n / 2 + Math.sin(a) * r;
            if (i) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.closePath();
    };
    // Rim to centre in hexagonal steps, so the falloff follows the panel's shape.
    for (let k = 0; k <= 40; k++) {
        const t = k / 40, v = 0.62 + 0.38 * Math.pow(Math.min(1, t * 1.35), 0.6);
        g.fillStyle = `rgb(${255 * v | 0},${255 * v | 0},${255 * v | 0})`;
        path((n / 2) * (1 - t * 0.98));
        g.fill();
    }
    g.filter = 'blur(3px)';
    g.drawImage(c, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

/** Soft spill on the wall around a panel. */
function haloTexture() {
    const n = 128, c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.45, 'rgba(255,255,255,.55)');
    grd.addColorStop(0.75, 'rgba(255,255,255,.14)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, n, n);
    return new THREE.CanvasTexture(c);
}

function load() {
    try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(STORE)) }; } catch { return { ...DEFAULT }; }
}

/** Sample a palette at u in [0,1); `loop` wraps the last colour back to the first. */
function sample(colors, u, out) {
    if (colors.length === 1) return out.copy(colors[0]);
    const n = colors.length, x = ((u % 1) + 1) % 1 * n, i = Math.floor(x), f = x - i;
    const e = f * f * (3 - 2 * f);
    return out.copy(colors[i]).lerp(colors[(i + 1) % n], e);
}

export class HexPanels {
    /**
     * @param cells  axial positions [q, y]: column q, height y in panel heights
     *               (whole numbers on even columns, halves on odd ones)
     * @param origin world position of cell [0, 0] on the wall face
     * @param wallZ  wall face; panels face -z, toward the room
     */
    constructor({ cells, origin, wallZ }) {
        this.group = new THREE.Group();
        this.group.name = 'Hexagon light panels';
        this.state = load();
        this.listeners = new Set();
        this.level = this.state.on ? 1 : 0;
        this.t = 0;
        this.colors = [];
        this.panels = [];

        const geo = new THREE.ExtrudeGeometry(hexShape(R - GAP / 2, 0.007), {
            depth: DEPTH - 0.003, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 3, curveSegments: 4,
        });
        geo.translate(0, 0, 0.0015);
        // Face UVs across the panel's bounding square, for the glow map.
        const pos = geo.attributes.position, uv = geo.attributes.uv;
        for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (2 * R) + 0.5, pos.getY(i) / (2 * R) + 0.5);
        const glow = glowTexture(), halo = haloTexture();
        const side = new THREE.MeshStandardMaterial({ color: 0xe9e6e0, roughness: 0.55, emissive: 0x000000 });
        const haloGeo = new THREE.PlaneGeometry(R * 4.2, R * 4.2);
        this.haloMaterial = new THREE.MeshBasicMaterial({ map: halo, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: true });

        const col = 1.5 * (R + GAP / Math.sqrt(3)), row = Math.sqrt(3) * (R + GAP / Math.sqrt(3));
        const xs = cells.map(([q]) => q), minQ = Math.min(...xs), maxQ = Math.max(...xs);
        for (const [q, y] of cells) {
            const face = new THREE.MeshStandardMaterial({
                color: 0xe7e3dc, roughness: 0.82, emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 0,
            });
            const mesh = new THREE.Mesh(geo, [face, side]);
            // Panels face -z: turn the extrusion round, then offset by the standoff.
            mesh.rotation.y = Math.PI;
            mesh.position.set(origin[0] - q * col, origin[1] + y * row, wallZ - STANDOFF);
            mesh.userData.u = (q - minQ) / Math.max(1, maxQ - minQ) * 0.75 + y * 0.12;
            const glowOnWall = new THREE.Mesh(haloGeo, this.haloMaterial.clone());
            glowOnWall.position.set(mesh.position.x, mesh.position.y, wallZ - 0.0006);
            glowOnWall.rotation.y = Math.PI;
            glowOnWall.renderOrder = 2;
            const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, STANDOFF, 6), side);
            plate.rotation.x = Math.PI / 2;
            plate.position.set(mesh.position.x, mesh.position.y, wallZ - STANDOFF / 2);
            this.group.add(glowOnWall, plate, mesh);
            this.panels.push({ mesh, face, halo: glowOnWall });
            this.colors.push(new THREE.Color());
        }

        // Controller on the outside lower edge of the lowest, leftmost panel.
        const low = this.panels.reduce((a, p) => (p.mesh.position.y < a.mesh.position.y - 1e-6 || (Math.abs(p.mesh.position.y - a.mesh.position.y) < 1e-6 && p.mesh.position.x > a.mesh.position.x) ? p : a));
        const ctl = new THREE.Group();
        const shell = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.02, 0.01), side);
        ctl.add(shell);
        const dotMat = new THREE.MeshStandardMaterial({ color: 0xc9c5bd, roughness: 0.6 });
        for (const dx of [-0.016, 0, 0.016]) {
            const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.0008, 16), dotMat);
            b.rotation.x = Math.PI / 2; b.position.set(dx, 0, -0.0054); ctl.add(b);
        }
        this.led = new THREE.Mesh(new THREE.CircleGeometry(0.0009, 10), new THREE.MeshBasicMaterial({ color: 0x5cff8a }));
        this.led.position.set(0.024, 0.005, -0.0052); this.led.rotation.y = Math.PI;
        ctl.add(this.led);
        const lowY = low.mesh.position.y - row / 2 - 0.0105;
        ctl.position.set(low.mesh.position.x, lowY, wallZ - 0.005);
        this.group.add(ctl);
        // Power lead: down the wall from the controller to behind the desk.
        const lead = new THREE.CatmullRomCurve3([
            new THREE.Vector3(low.mesh.position.x + 0.02, lowY - 0.008, wallZ - 0.004),
            new THREE.Vector3(low.mesh.position.x + 0.03, lowY - 0.08, wallZ - 0.0025),
            new THREE.Vector3(low.mesh.position.x + 0.035, 0.9, wallZ - 0.0025),
            new THREE.Vector3(low.mesh.position.x + 0.03, 0.745, wallZ - 0.02),
        ]);
        const cable = new THREE.Mesh(new THREE.TubeGeometry(lead, 48, 0.0017, 6), side);
        this.group.add(cable);

        // Invisible frame used to face the cluster when adjusting it: the cluster on
        // the left, room for the control card on the right.
        const box = new THREE.Box3();
        for (const p of this.panels) box.expandByPoint(p.mesh.position);
        box.expandByScalar(R);
        const w = box.max.x - box.min.x, h = box.max.y - box.min.y;
        const frame = new THREE.Mesh(new THREE.PlaneGeometry(w + 1.0, h + 0.2), new THREE.MeshBasicMaterial());
        frame.visible = false;
        frame.rotation.y = Math.PI;
        frame.position.set((box.min.x + box.max.x) / 2 - 0.5, (box.min.y + box.max.y) / 2, wallZ - 0.02);
        this.frame = frame;
        this.group.add(frame);

        for (const p of this.panels) for (const o of [p.mesh]) { o.castShadow = false; o.receiveShadow = true; }
        this.palette = [];
        this.offWhite = new THREE.Color(0xe7e3dc);
        this.litBase = new THREE.Color(0x2b2a29);
        this.applyScene();
    }

    get objects() { return this.panels.map((p) => p.mesh); }
    get sceneName() {
        return this.state.scene === 'custom' ? 'Custom colour' : (SCENES.find((s) => s.id === this.state.scene)?.name || '');
    }

    applyScene() {
        const s = this.state;
        const list = s.scene === 'custom' ? [s.custom] : (SCENES.find((x) => x.id === s.scene) || SCENES[0]).colors;
        this.palette = list.map((c) => new THREE.Color(c));
    }

    set(patch) {
        Object.assign(this.state, patch);
        this.state.brightness = THREE.MathUtils.clamp(this.state.brightness, 0.01, 1);
        if ('scene' in patch || 'custom' in patch) this.applyScene();
        try { localStorage.setItem(STORE, JSON.stringify(this.state)); } catch { /* private mode */ }
        for (const fn of this.listeners) fn(this.state);
    }
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

    update(dt) {
        const s = this.state;
        this.t += dt;
        this.level += ((s.on ? 1 : 0) - this.level) * Math.min(1, dt * 5);
        // Perceptual dimming: the slider feels even from 1 % to 100 %.
        const b = this.level * (0.02 + 0.98 * Math.pow(s.brightness, 1.8));
        const shift = s.motion === 'flow' ? this.t * 0.06 * (0.25 + 1.75 * s.speed) : 0;
        this.panels.forEach((p, i) => {
            const c = sample(this.palette, p.mesh.userData.u + shift, this.colors[i]);
            p.face.emissive.copy(c);
            p.face.emissiveIntensity = 1.5 * b;
            // Lit, the diffuser's own glow swamps the room light it reflects; keep that
            // reflection from washing the colour out toward white.
            p.face.color.copy(this.offWhite).lerp(this.litBase, this.level);
            p.halo.material.color.copy(c).multiplyScalar(0.4 * b);
            p.halo.visible = b > 0.002;
        });
        this.led.material.color.setHex(s.on ? 0x5cff8a : 0x2a2a2a);
    }

    dispose() {
        this.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); [o.material].flat().forEach((m) => { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }); } });
        this.listeners.clear();
    }
}
