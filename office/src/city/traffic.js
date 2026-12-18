// Moving city: road traffic, trains, boats (GPU path-following) and aircraft (CPU).
import * as THREE from 'three';
import { STREET_Y, hash2, riverPath, rng, lakeShoreX } from './plan.js';
import { bridgeY, WATER_Y } from './ground.js';
import { moverMaterial } from './materials.js';

const G = STREET_Y;
const MAXP = 64;

function resample(poly, n = MAXP) {
    // poly: [[x,y,z],...] -> exactly n points evenly spaced by arc length, plus lengths.
    const cum = [0];
    for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][2] - poly[i - 1][2]));
    const L = cum[cum.length - 1];
    if (poly.length <= n) return { pts: poly, cum, L };
    const pts = [], c2 = [];
    let j = 0;
    for (let k = 0; k < n; k++) {
        const s = (k / (n - 1)) * L;
        while (j < cum.length - 2 && cum[j + 1] < s) j++;
        const t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
        const a = poly[j], b = poly[j + 1];
        pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
        c2.push(s);
    }
    return { pts, cum: c2, L };
}

export function buildMovers(plan, uniforms, { maxDist = 4200 } = {}) {
    const paths = [];
    const addPath = (poly) => { const r = resample(poly); if (r.L < 60) return -1; paths.push(r); return paths.length - 1; };
    const inst = [];   // [row, len, speed, phase, loop, lateral, rand, L, W, H, kind, r, g, b]

    // ----- Roads: continuous lattice lines over land (and bridges).
    const byLine = new Map();
    for (const r of plan.roads) { if (!byLine.has(r.line)) byLine.set(r.line, []); byLine.get(r.line).push(r); }
    const carColors = [[0.75, 0.75, 0.76], [0.04, 0.04, 0.045], [0.55, 0.56, 0.58], [0.82, 0.82, 0.8], [0.12, 0.17, 0.3],
        [0.45, 0.06, 0.05], [0.25, 0.26, 0.28], [0.3, 0.33, 0.36], [0.5, 0.44, 0.36]];
    for (const [line, segs] of byLine) {
        segs.sort((a, b) => a.k - b.k);
        let run = [];
        const flush = () => {
            if (run.length < 2) { run = []; return; }
            const poly = [];
            for (const s of run) for (const p of [s.a, s.m, s.b]) {
                const y = s.bridge ? bridgeY(p[0], p[1]) : G + 0.02;
                poly.push([p[0], y + 0.05, p[1]]);
            }
            // Keep only the part inside the traffic radius.
            const kept = poly.filter((p) => Math.hypot(p[0], p[2]) < maxDist);
            if (kept.length < 4) { run = []; return; }
            const avenue = run[0].avenue;
            const fwd = addPath(kept), back = addPath([...kept].reverse());
            const near = Math.hypot(kept[kept.length >> 1][0], kept[kept.length >> 1][2]) < 1600;
            for (const row of [fwd, back]) {
                if (row < 0) continue;
                const P = paths[row];
                const lanes = avenue ? 2 : 1;
                for (let lane = 0; lane < lanes; lane++) {
                    const spacing = (near ? 42 : 75) * (avenue ? 1 : 1.6) * (0.8 + 0.5 * hash2(row, lane));
                    const speed = (avenue ? 13 : 10) * (0.85 + 0.3 * hash2(lane, row, 4));
                    const n = Math.floor(P.L / spacing);
                    const lat = (avenue ? 1.6 : 0) + (lane + 0.5) * 3.4;
                    for (let k = 0; k < n; k++) {
                        const h = hash2(row * 31 + lane, k);
                        const big = h > 0.93;
                        const col = big ? [0.85, 0.85, 0.82] : carColors[Math.floor(hash2(k, row, 9) * carColors.length)];
                        inst.push([row, P.L, speed, k * spacing + h * spacing * 0.3, P.L, lat, hash2(k, row, 13),
                            big ? 12 : 4.4 + h * 0.8, big ? 2.5 : 1.85, big ? 3.2 : 1.45, big ? 1 : 0, ...col]);
                    }
                }
            }
            run = [];
        };
        for (const s of segs) { if (run.length && s.k !== run[run.length - 1].k + 1) flush(); run.push(s); }
        flush();
        void line;
    }

    // ----- Riverside expressway: three lanes each way, faster and denser.
    {
        const poly = plan.expressway.filter(([x, z]) => Math.hypot(x, z) < 7000).map(([x, z]) => [x, G + 14.05, z]);
        for (const pts of [poly, [...poly].reverse()]) {
            const row = addPath(pts);
            if (row < 0) continue;
            const P = paths[row];
            for (let lane = 0; lane < 3; lane++) {
                const spacing = 38 + lane * 10, speed = 24 + lane * 3;
                for (let k = 0; k < P.L / spacing; k++) {
                    const h = hash2(lane, k, row);
                    const truck = h > 0.85;
                    inst.push([row, P.L, speed, k * spacing + h * 10, P.L, 2.4 + lane * 3.6, hash2(k, lane, 3),
                        truck ? 16 : 4.6, truck ? 2.6 : 1.85, truck ? 3.8 : 1.45, truck ? 1 : 0,
                        ...(truck ? [0.8, 0.8, 0.78] : carColors[Math.floor(h * 97) % carColors.length])]);
                }
            }
        }
    }

    // ----- Trains: elevated metro (both directions) and commuter rail.
    const trains = (poly, cars, carLen, speed, gap, color, lat) => {
        for (const pts of [poly, [...poly].reverse()]) {
            const row = addPath(pts);
            if (row < 0) continue;
            const P = paths[row];
            const loop = P.L + gap;
            for (let t = 0; t < 2; t++) {
                const base = t * loop / 2 + hash2(row, t) * 400;
                for (let c = 0; c < cars; c++) {
                    inst.push([row, P.L, speed, base - c * (carLen + 0.8), loop, lat, 0, carLen, 3.0, 3.7, 2, ...color]);
                }
            }
        }
    };
    trains(plan.metro.map(([x, z]) => [x, G + 11.05, z]), 6, 18, 15, 3000, [0.72, 0.74, 0.76], 2.2);
    trains(plan.rail.filter(([x, z]) => Math.hypot(x, z) < 9000).map(([x, z]) => [x, G + 0.35, z]), 8, 25, 24, 9000, [0.58, 0.6, 0.62], 2.4);

    // ----- Boats on the river (both directions) and ships on the lake.
    // Kinds of river traffic, as on a downtown river: architecture tour boats, water
    // taxis, motor yachts, a tug pushing a barge. Each boat runs the downtown reach
    // and then sits out a while (loop longer than the path), so they come and go.
    const BOAT_TYPES = [
        { L: 30, W: 7.5, H: 2.6, speed: 3.0, color: [0.86, 0.86, 0.84] },   // tour boat
        { L: 15, W: 4.4, H: 2.0, speed: 6.0, color: [0.9, 0.72, 0.12] },    // water taxi
        { L: 19, W: 5.0, H: 2.4, speed: 7.0, color: [0.92, 0.92, 0.9] },    // motor yacht
        { L: 58, W: 11, H: 2.0, speed: 2.4, color: [0.32, 0.2, 0.14] },     // barge (pushed by the tug below)
        { L: 11, W: 3.4, H: 1.6, speed: 7.5, color: [0.15, 0.24, 0.38] },   // runabout
    ];
    const boatRng = rng(9173);
    const reach = (off) => riverPath(off).filter(([x, z]) => Math.abs(z) < 7000).map(([x, z]) => [x, WATER_Y + 0.05, z]);
    for (let dir = 0; dir < 2; dir++) {
        const pts = reach(dir ? 28 : -28);
        const row = addPath(dir ? pts.reverse() : pts);
        if (row < 0) continue;
        const P = paths[row];
        for (let i = 0; i < 7; i++) {
            const t = BOAT_TYPES[(i + dir * 2) % BOAT_TYPES.length];
            const loop = P.L * (1.35 + boatRng() * 0.5);
            const phase = boatRng() * loop;
            const lateral = (boatRng() - 0.5) * 22;
            const push = t.L > 40;                       // barge: tug pushes from behind
            inst.push([row, P.L, t.speed, phase, loop, lateral, 0, t.L, t.W, t.H, 3, ...t.color]);
            let back = t.L / 2;
            if (push) {
                inst.push([row, P.L, t.speed, phase - back - 7, loop, lateral, 0, 13, 6, 3.2, 3, 0.62, 0.12, 0.08]);
                back += 14;
            }
            // Wake: a flat foam wedge trailing the stern.
            const wl = t.L * (1.2 + t.speed * 0.25);
            inst.push([row, P.L, t.speed, phase - back - wl / 2, loop, lateral, 0, wl, t.W * 1.6, 0.06, 4, 0.78, 0.8, 0.8]);
        }
    }
    for (let i = 0; i < 3; i++) {
        const x = lakeShoreX(0) + 3500 + i * 2200;
        const row = addPath([[x, WATER_Y + 0.05, -20000], [x + 600, WATER_Y + 0.05, 20000]]);
        const P = paths[row];
        inst.push([row, P.L, 6 - i, P.L * (0.4 + 0.15 * i), P.L, 0, 0, 160 - i * 30, 24, 9, 3, ...[[0.5, 0.1, 0.08], [0.2, 0.25, 0.3], [0.85, 0.85, 0.85]][i]]);
    }

    // Path texture.
    const rows = paths.length;
    const data = new Float32Array(MAXP * rows * 4);
    paths.forEach((p, r) => {
        for (let i = 0; i < MAXP; i++) {
            const k = Math.min(i, p.pts.length - 1);
            const o = (r * MAXP + i) * 4;
            data[o] = p.pts[k][0]; data[o + 1] = p.pts[k][1]; data[o + 2] = p.pts[k][2];
            data[o + 3] = i < p.pts.length ? p.cum[k] : p.L + (i - k) * 1000; // pad beyond the end
        }
    });
    const tex = new THREE.DataTexture(data, MAXP, rows, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;

    // Geometry: body + cabin, unit-sized (x = width, y = height, z = length).
    const body = new THREE.BoxGeometry(1, 0.55, 1);
    body.translate(0, -0.225, 0);
    const cabin = new THREE.BoxGeometry(0.86, 0.45, 0.55);
    cabin.translate(0, 0.275, -0.05);
    const geo = new THREE.InstancedBufferGeometry();
    const merged = mergeBoxes([body, cabin]);
    geo.index = merged.index;
    geo.setAttribute('position', merged.attributes.position);
    geo.setAttribute('normal', merged.attributes.normal);
    const n = inst.length;
    const meta = new Float32Array(n * 4), size = new Float32Array(n * 4), extra = new Float32Array(n * 4), tint = new Float32Array(n * 3);
    inst.forEach((v, i) => {
        meta.set([v[0], v[1], v[2], v[3]], i * 4);
        extra.set([v[4], v[5], v[6], 0], i * 4);
        size.set([v[7], v[8], v[9], v[10]], i * 4);
        tint.set([v[11], v[12], v[13]], i * 3);
    });
    geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 4));
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 4));
    geo.setAttribute('aExtra', new THREE.InstancedBufferAttribute(extra, 4));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
    geo.instanceCount = n;
    const mat = moverMaterial(uniforms, tex, rows);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'CityMovers';
    mesh.frustumCulled = false;
    mesh.userData.texture = tex;
    mesh.userData.count = n;
    body.dispose(); cabin.dispose();
    return mesh;
}

function mergeBoxes(list) {
    const pos = [], nrm = [], idx = [];
    let off = 0;
    for (const g of list) {
        pos.push(...g.attributes.position.array);
        nrm.push(...g.attributes.normal.array);
        idx.push(...Array.from(g.index.array, (i) => i + off));
        off += g.attributes.position.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setIndex(idx);
    return geo;
}

/**
 * Distant passenger aircraft on approach/departure tracks with navigation lights.
 * A handful of objects: moved on the CPU, recycled when they leave the view.
 */
export class Aircraft {
    constructor(uniforms, lightsMaterial) {
        this.group = new THREE.Group();
        this.group.name = 'Aircraft';
        const r = rng(4242);
        this.r = r;
        const fus = new THREE.CylinderGeometry(1.9, 1.9, 44, 10);
        fus.rotateX(Math.PI / 2);
        const wing = new THREE.BoxGeometry(36, 0.6, 6);
        wing.translate(0, -0.6, 2);
        const tail = new THREE.BoxGeometry(0.5, 8, 5);
        tail.translate(0, 4, -19);
        const stab = new THREE.BoxGeometry(13, 0.4, 3.5);
        stab.translate(0, 0.5, -19.5);
        const geo = mergeBoxes([fus, wing, tail, stab]);
        [fus, wing, tail, stab].forEach((g) => g.dispose());
        const mat = new THREE.MeshStandardMaterial({ color: 0xe8e8ea, roughness: 0.4, metalness: 0.3 });
        mat.onBeforeCompile = (s) => {
            Object.assign(s.uniforms, uniforms);
            s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uHazeDensity; uniform vec3 uHazeColor;')
                .replace('#include <fog_fragment>', '{ float d = length(vViewPosition); float T = exp(-d * uHazeDensity * 0.5); gl_FragColor.rgb = gl_FragColor.rgb * T + uHazeColor * (1.0 - T); }');
        };
        this.planes = [];
        for (let i = 0; i < 3; i++) {
            const m = new THREE.Mesh(geo, mat);
            this.group.add(m);
            this.planes.push({ mesh: m, t: r() * 200 });
            this.spawn(this.planes[i], true);
        }
        // Navigation lights: red (left), green (right), white tail strobe.
        const lp = new Float32Array(9 * 3), lc = new Float32Array(9 * 3), lm = new Float32Array(9 * 4);
        for (let i = 0; i < 3; i++) {
            lc.set([1, 0.1, 0.05, 0.1, 1, 0.3, 1, 1, 1], i * 9);
            lm.set([0, 0, 1.2, 1, 0, 0, 1.2, 1, 3, i * 0.3, 1.6, 1], i * 12);
        }
        this.lightsGeo = new THREE.BufferGeometry();
        this.lightsGeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
        this.lightsGeo.setAttribute('aColor', new THREE.BufferAttribute(lc, 3));
        this.lightsGeo.setAttribute('aMode', new THREE.BufferAttribute(lm, 4));
        const pts = new THREE.Points(this.lightsGeo, lightsMaterial);
        pts.frustumCulled = false;
        this.group.add(pts);
        this.geo = geo; this.mat = mat;
    }

    spawn(p, initial) {
        const r = this.r;
        // Tracks far to the north and east, 700-2600 m above the street.
        const ang = -Math.PI * (0.05 + r() * 0.45);
        const dist = 5000 + r() * 9000;
        const cx = Math.cos(ang) * dist, cz = Math.sin(ang) * dist;
        const heading = r() * Math.PI * 2;
        p.dir = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
        p.speed = 80 + r() * 60;
        p.alt = STREET_Y + 700 + r() * 1900;
        p.climb = (r() - 0.5) * 4;
        const span = 16000;
        p.pos = new THREE.Vector3(cx, p.alt, cz).addScaledVector(p.dir, -span / 2 + (initial ? r() * span : 0));
        p.life = span / p.speed;
        p.age = initial ? r() * p.life * 0.5 : 0;
    }

    update(dt) {
        const pos = this.lightsGeo.attributes.position;
        this.planes.forEach((p, i) => {
            p.age += dt;
            if (p.age > p.life) this.spawn(p, false);
            p.pos.addScaledVector(p.dir, p.speed * dt);
            p.pos.y += p.climb * dt;
            p.mesh.position.copy(p.pos);
            p.mesh.lookAt(p.pos.clone().add(p.dir));
            const side = new THREE.Vector3(-p.dir.z, 0, p.dir.x);
            pos.setXYZ(i * 3, p.pos.x - side.x * 18, p.pos.y, p.pos.z - side.z * 18);
            pos.setXYZ(i * 3 + 1, p.pos.x + side.x * 18, p.pos.y, p.pos.z + side.z * 18);
            pos.setXYZ(i * 3 + 2, p.pos.x - p.dir.x * 22, p.pos.y + 2, p.pos.z - p.dir.z * 22);
        });
        pos.needsUpdate = true;
    }

    dispose() { this.geo.dispose(); this.mat.dispose(); this.lightsGeo.dispose(); }
}

