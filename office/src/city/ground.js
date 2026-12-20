// Streets, blocks, parks, water, bridges, the riverside expressway and rail lines.
import { GROUND } from './materials.js';
import { STREET_Y, NEAR_RADIUS, MID_RADIUS, VIEW_RADIUS, RIVER, BRANCH, lakeShoreX, isWater, waterEdge, visible, LANDMARKS, NEIGHBOURS, hash2 } from './plan.js';
import { rectPoly } from './geometry.js';

const G = STREET_Y;
export const WATER_Y = G + 0.25;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Deck height of a bridge segment at a point: rises over the water. */
export const bridgeY = (x, z) => G + 0.3 + 8.5 * smooth(-5, 35, -waterEdge(x, z));

export class GroundWriter {
    constructor(sectorOf) { this.buckets = new Map(); this.sectorOf = sectorOf; }
    bucket(tier, x, z) {
        const key = tier + ':' + this.sectorOf(x, z);
        if (!this.buckets.has(key)) this.buckets.set(key, { pos: [], g: [] });
        return this.buckets.get(key);
    }
    /** Quad A,B,C,D (each [x,y,z]) with per-corner (u,v); upward facing. */
    quad(b, P, uv, kind, w) {
        const [A, B, C, D] = P;
        for (const [p, t] of [[A, uv[0]], [C, uv[2]], [B, uv[1]], [A, uv[0]], [D, uv[3]], [C, uv[2]]]) {
            b.pos.push(p[0], p[1], p[2]);
            b.g.push(kind, t[0], t[1], w);
        }
    }
}

const tierOf = (d) => (d < NEAR_RADIUS ? 0 : d < MID_RADIUS ? 1 : 2);

export function buildGround(plan, gw, dw, out) {
    const blocked = (x, z) => {
        for (const l of LANDMARKS) if (Math.hypot(x - l.x, z - l.z) < 48) return true;
        for (const n of NEIGHBOURS) if (Math.hypot(x - n.x, z - n.z) < Math.max(n.w, n.d) * 0.55) return true;
        return false;
    };

    // Blocks.
    for (const b of plan.blocks) {
        const tier = tierOf(b.dist);
        const kind = b.use === 'park' || b.use === 'waterfront' ? GROUND.GRASS : b.use === 'lot' ? GROUND.LOT : GROUND.SIDEWALK;
        const y = G + 0.15;
        const c = b.corners;
        const L1 = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]), L2 = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]);
        gw.quad(gw.bucket(tier, b.cx, b.cz), c.map(([x, z]) => [x, y, z]), [[0, 0], [L1, 0], [L1, L2], [0, L2]], kind, 0);
        if (b.use === 'park' || b.use === 'waterfront') parkTrees(b, out, tier);
        if (b.use === 'lot' && tier === 0) parkedCars(b, dw, tier);
    }

    // Intersections.
    for (const x of plan.crossings) {
        const d = Math.hypot(...x.c);
        if (blocked(...x.c)) continue;
        const w = Math.hypot(x.corners[1][0] - x.corners[0][0], x.corners[1][1] - x.corners[0][1]);
        const h = w / 2;
        gw.quad(gw.bucket(tierOf(d), ...x.c), x.corners.map(([px, pz]) => [px, G + 0.02, pz]), [[-h, -h], [h, -h], [h, h], [-h, h]], GROUND.CROSSING, w);
        if (d < 1800 && x.avenue) {
            const ph = hash2(Math.round(x.c[0]), Math.round(x.c[1]));
            for (const [px, pz] of x.corners) out.lights.push([px, G + 6, pz, 2, ph, 0.9, 1, 1, 1, 1]);
        }
    }

    // Streets and bridges.
    for (const r of plan.roads) {
        const mid = r.m;
        if (blocked(...mid)) continue;
        const tier = tierOf(Math.hypot(...mid));
        const pts = [r.a, r.m, r.b];
        const ys = pts.map(([x, z]) => (r.bridge ? bridgeY(x, z) : G + 0.02));
        let v = 0;
        for (let i = 0; i < 2; i++) {
            const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
            const L = Math.hypot(bx - ax, bz - az);
            const nx = -(bz - az) / L * r.w / 2, nz = (bx - ax) / L * r.w / 2;
            gw.quad(gw.bucket(tier, ax, az), [
                [ax - nx, ys[i], az - nz], [bx - nx, ys[i + 1], bz - nz], [bx + nx, ys[i + 1], bz + nz], [ax + nx, ys[i], az + nz],
            ], [[-r.w / 2, v], [-r.w / 2, v + L], [r.w / 2, v + L], [r.w / 2, v]], GROUND.ROAD, r.w);
            v += L;
        }
        if (r.bridge) bridgeStructure(r, ys, dw, tier, plan);
        // Street lights and street trees on near and mid streets.
        const d = Math.hypot(...mid);
        if (d < 3200 && !r.bridge) {
            const [ax, az] = r.a, [bx, bz] = r.b;
            const L = Math.hypot(bx - ax, bz - az);
            const ux = (bx - ax) / L, uz = (bz - az) / L, sx = -uz, sz = ux;
            for (let s = 14; s < L - 8; s += 32) for (const side of [-1, 1]) {
                const o = r.w / 2 - 0.8;
                out.lights.push([ax + ux * s + sx * o * side, G + 9, az + uz * s + sz * o * side, 0, 0, 0.55, 1, 0.92, 0.8, 0]);   // 3000 K LED heads
            }
            if (r.avenue && d < 2400) {
                for (let s = 8; s < L - 6; s += 11) for (const side of [-1, 1]) {
                    const o = r.w / 2 + 2;
                    const x = ax + ux * s + sx * o * side, z = az + uz * s + sz * o * side;
                    if (!isWater(x, z)) out.trees.push(tree(x, G + 0.15, z, 0.75 + hash2(s * 7, side + 3, Math.round(x)) * 0.4, 0));
                }
            }
        }
    }

    // Promenades along both river banks.
    for (const line of [RIVER, BRANCH]) {
        for (const side of [-1, 1]) {
            const strip = offsetLine(line, side, 4, 18, 80);
            for (let i = 0; i < strip.length - 1; i++) {
                const [a0, a1, va] = strip[i], [b0, b1, vb] = strip[i + 1];
                const cx = (a0[0] + b1[0]) / 2, cz = (a0[1] + b1[1]) / 2;
                const d = Math.hypot(cx, cz);
                if (d > 6000 || !visible(cx, cz, 40)) continue;
                gw.quad(gw.bucket(tierOf(d), cx, cz), [[a0[0], G + 0.2, a0[1]], [b0[0], G + 0.2, b0[1]], [b1[0], G + 0.2, b1[1]], [a1[0], G + 0.2, a1[1]]],
                    [[0, va], [0, vb], [14, vb], [14, va]], GROUND.PROMENADE, 14);
                if (d < 3500) {
                    for (let k = 0; k < 4; k++) {
                        const t = (k + 0.5) / 4;
                        const x = a1[0] + (b1[0] - a1[0]) * t, z = a1[1] + (b1[1] - a1[1]) * t;
                        if (!isWater(x, z)) out.trees.push(tree(x, G + 0.2, z, 0.9, 1));
                        out.lights.push([a0[0] + (b0[0] - a0[0]) * t, G + 5, a0[1] + (b0[1] - a0[1]) * t, 0, 0, 0.4, 1, 0.9, 0.78, 0]);
                    }
                }
            }
        }
    }

    // Distant land to the horizon beneath and beyond the city.
    const far = gw.bucket(2, 6000, -6000);
    const Rf = 40000;
    for (const [x0, z0, x1, z1] of [[-Rf, -Rf, 3, -2], [3, -Rf, Rf, Rf]]) {
        gw.quad(far, [[x0, G - 0.6, z0], [x1, G - 0.6, z0], [x1, G - 0.6, z1], [x0, G - 0.6, z1]], [[0, 0], [1, 0], [1, 1], [0, 1]], GROUND.LAND, 0);
    }

    expressway(plan, gw, dw, out);
    metro(plan, gw, dw, out);
    rail(plan, gw, out);
}

function tree(x, y, z, s, park) {
    const h = hash2(Math.round(x * 3), Math.round(z * 3), 11);
    const g = [0.045 + 0.03 * h, 0.075 + 0.04 * hash2(Math.round(z), 2, Math.round(x)), 0.03 + 0.015 * h];
    return [x, y, z, s * (park ? 1.0 + h * 0.6 : 0.8 + h * 0.3), ...g];
}

function parkTrees(b, out, tier) {
    if (tier === 2 && b.dist > 6500) return;
    const step = tier === 0 ? 8 : tier === 1 ? 11 : 18;
    const c = b.corners;
    const L1 = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]), L2 = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]);
    for (let s = step / 2; s < L1; s += step) for (let t = step / 2; t < L2; t += step) {
        const fs = (s + (hash2(s, t, 1) - 0.5) * step * 0.8) / L1, ft = (t + (hash2(t, s, 2) - 0.5) * step * 0.8) / L2;
        const x = (1 - fs) * (1 - ft) * c[0][0] + fs * (1 - ft) * c[1][0] + fs * ft * c[2][0] + (1 - fs) * ft * c[3][0];
        const z = (1 - fs) * (1 - ft) * c[0][1] + fs * (1 - ft) * c[1][1] + fs * ft * c[2][1] + (1 - fs) * ft * c[3][1];
        // Open lawns: clear the trees in soft patches.
        if (hash2(Math.round(x / 40), Math.round(z / 40), 5) < 0.35) continue;
        if (isWater(x, z) || waterEdge(x, z) < 3) continue;
        out.trees.push(tree(x, G + 0.15, z, tier === 2 ? 1.6 : 1.1, 1));
    }
}

function parkedCars(b, dw, tier) {
    const c = b.corners;
    dw.begin(tier, b.cx, b.cz, 'detail');
    const colors = [[0.6, 0.6, 0.62], [0.05, 0.05, 0.06], [0.7, 0.7, 0.7], [0.2, 0.25, 0.35], [0.45, 0.08, 0.06], [0.3, 0.3, 0.32]];
    const L1 = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]);
    const yaw = Math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0]);
    for (let i = 0; i < 90; i++) {
        if (hash2(i, 7, Math.round(b.cx)) < 0.35) continue;
        const fs = 0.08 + (i % 15) / 15 * 0.84, ft = 0.12 + Math.floor(i / 15) / 6 * 0.76;
        const x = (1 - fs) * (1 - ft) * c[0][0] + fs * (1 - ft) * c[1][0] + fs * ft * c[2][0] + (1 - fs) * ft * c[3][0];
        const z = (1 - fs) * (1 - ft) * c[0][1] + fs * (1 - ft) * c[1][1] + fs * ft * c[2][1] + (1 - fs) * ft * c[3][1];
        dw.set({ color: colors[Math.floor(hash2(i, 3, Math.round(b.cz)) * colors.length)], refl: 0.5 });
        dw.box(x, z, 0.9, 2.2, G + 0.15, G + 1.6, yaw + Math.PI / 2);
        void L1;
    }
}

/** Offset a centreline polyline [[x,z,halfW],...] to a bank strip between d0..d1 metres from the water. */
function offsetLine(line, side, d0, d1, stepLen) {
    const out = [];
    let v = 0, prev = null;
    for (let i = 0; i < line.length - 1; i++) {
        const [ax, az, aw] = line[i], [bx, bz, bw] = line[i + 1];
        const L = Math.hypot(bx - ax, bz - az);
        const n = Math.max(1, Math.ceil(L / stepLen));
        for (let k = 0; k < n; k++) {
            const t = k / n;
            const x = ax + (bx - ax) * t, z = az + (bz - az) * t, w = aw + (bw - aw) * t;
            const nx = -(bz - az) / L * side, nz = (bx - ax) / L * side;
            if (prev) v += Math.hypot(x - prev[0], z - prev[1]);
            prev = [x, z];
            out.push([[x + nx * (w + d0), z + nz * (w + d0)], [x + nx * (w + d1), z + nz * (w + d1)], v]);
        }
    }
    return out;
}

/** Water surfaces: river, branch and the lake to the horizon. */
export function buildWater() {
    const pos = [];
    const strip = (line) => {
        const L = [];
        for (let i = 0; i < line.length - 1; i++) {
            const [ax, az, aw] = line[i], [bx, bz, bw] = line[i + 1];
            const len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 60);
            for (let k = 0; k < n; k++) {
                const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, w = aw + (bw - aw) * t + 2;
                const nx = -(bz - az) / len, nz = (bx - ax) / len;
                L.push([[x - nx * w, z - nz * w], [x + nx * w, z + nz * w]]);
            }
        }
        for (let i = 0; i < L.length - 1; i++) {
            const [a0, a1] = L[i], [b0, b1] = L[i + 1];
            const y = WATER_Y;
            pos.push(a0[0], y, a0[1], b1[0], y, b1[1], b0[0], y, b0[1], a0[0], y, a0[1], a1[0], y, a1[1], b1[0], y, b1[1]);
        }
    };
    strip(RIVER);
    strip(BRANCH);
    for (let z = -40000; z < 40000; z += 200) {
        const step = Math.abs(z) < 12000 ? 200 : 2000;
        if (Math.abs(z) >= 12000 && z % 2000) continue;
        const x0 = lakeShoreX(z) - 2, x1 = lakeShoreX(z + step) - 2, y = WATER_Y;
        pos.push(x0, y, z, x1, y, z + step, 60000, y, z + step, x0, y, z, 60000, y, z + step, 60000, y, z);
    }
    // Fix winding so every face points up.
    for (let i = 0; i < pos.length; i += 9) {
        const ax = pos[i], az = pos[i + 2], bx = pos[i + 3], bz = pos[i + 5], cx = pos[i + 6], cz = pos[i + 8];
        const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
        if (cross > 0) for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
    }
    return new Float32Array(pos);
}

function bridgeStructure(r, ys, dw, tier, plan) {
    const pts = [r.a, r.m, r.b];
    dw.begin(tier, ...r.m, 'detail').set({ color: [0.42, 0.41, 0.39], refl: 0.1 });
    for (let i = 0; i < 2; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const L = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bz - az, bx - ax);
        const cx = (ax + bx) / 2, cz = (az + bz) / 2, y = (ys[i] + ys[i + 1]) / 2;
        if (y - G < 1) continue;
        // Deck girder, parapets, piers.
        dw.box(cx, cz, L / 2, r.w / 2, y - 1.8, y - 0.02, yaw, { top: false, bottom: true });
        const px = -Math.sin(yaw) * (r.w / 2 - 0.3), pz = Math.cos(yaw) * (r.w / 2 - 0.3);
        dw.box(cx + px, cz + pz, L / 2, 0.25, y, y + 1.1, yaw);
        dw.box(cx - px, cz - pz, L / 2, 0.25, y, y + 1.1, yaw);
        if (isWater(cx, cz)) dw.box(cx, cz, 2.5, r.w / 2 - 2, WATER_Y - 1, y - 1.8, yaw);
    }
    const bridge = plan.bridges.find((b) => b.line === r.line);
    if (bridge?.cable && r === plan.roads.find((q) => q.line === r.line && q.bridge)) cableStayed(bridge, dw, tier);
}

function cableStayed(b, dw, tier) {
    // Calder's landmark crossing: twin H-pylons with semi-fan stays.
    const [ax, az] = b.a, [bx, bz] = b.b;
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, sx = -uz, sz = ux;
    const yaw = Math.atan2(uz, ux);
    dw.begin(tier, (ax + bx) / 2, (az + bz) / 2, 'detail').set({ color: [0.82, 0.82, 0.8], refl: 0.2 });
    const deck = G + 9;
    for (const t of [0.3, 0.7]) {
        const cx = ax + ux * L * t, cz = az + uz * L * t;
        const top = deck + 85;
        for (const side of [-1, 1]) {
            const px = cx + sx * (b.w / 2 + 1.5) * side, pz = cz + sz * (b.w / 2 + 1.5) * side;
            dw.box(px, pz, 1.6, 1.3, WATER_Y - 1, top, yaw);
            // Stays fanning to the deck on both sides of the pylon.
            for (let k = 1; k <= 7; k++) for (const dir of [-1, 1]) {
                const d = k * L * 0.045 * dir;
                const ex = px + ux * d, ez = pz + uz * d;
                const ay = top - 3 - k * 2.2, by = deck + 0.8;
                const mx = (px + ex) / 2, mz = (pz + ez) / 2;
                const hl = Math.hypot(ex - px, ez - pz) / 2;
                dw.prism(rectPoly(px, pz, 0.12, 0.12, yaw), ay, ay + 0.3, { topPoly: rectPoly(px, pz, 0.12, 0.12, yaw), top: false });
                // Approximate each stay with a thin leaning prism.
                dw.prism(rectPoly(ex, ez, 0.1, 0.1, yaw), by, ay, { top: false, topPoly: rectPoly(px, pz, 0.1, 0.1, yaw) });
                void mx; void mz; void hl;
            }
        }
        dw.box(cx, cz, 1.2, b.w / 2 + 3, top - 6, top - 3, yaw);
        dw.box(cx, cz, 1.2, b.w / 2 + 3, deck - 4, deck - 1.8, yaw);
    }
}

function expressway(plan, gw, dw, out) {
    const pts = plan.expressway;
    const W = 32, Y = G + 14;
    let v = 0;
    for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const cx = (ax + bx) / 2, cz = (az + bz) / 2;
        const L = Math.hypot(bx - ax, bz - az);
        const d = Math.hypot(cx, cz);
        if (!visible(cx, cz, 40) || d > VIEW_RADIUS) { v += L; continue; }
        const tier = tierOf(d);
        const nx = -(bz - az) / L * W / 2, nz = (bx - ax) / L * W / 2;
        gw.quad(gw.bucket(tier, cx, cz), [[ax - nx, Y, az - nz], [bx - nx, Y, bz - nz], [bx + nx, Y, bz + nz], [ax + nx, Y, az + nz]],
            [[-W / 2, v], [-W / 2, v + L], [W / 2, v + L], [W / 2, v]], GROUND.HIGHWAY, W);
        v += L;
        const yaw = Math.atan2(bz - az, bx - ax);
        dw.begin(tier, cx, cz, 'detail').set({ color: [0.44, 0.43, 0.41], refl: 0.1 });
        dw.box(cx, cz, L / 2 + 0.5, W / 2, Y - 2.2, Y - 0.02, yaw, { top: false, bottom: true });
        const px = -Math.sin(yaw) * (W / 2 - 0.3), pz = Math.cos(yaw) * (W / 2 - 0.3);
        dw.box(cx + px, cz + pz, L / 2, 0.3, Y, Y + 1.1, yaw);
        dw.box(cx - px, cz - pz, L / 2, 0.3, Y, Y + 1.1, yaw);
        if (i % 1 === 0 && !isWater(cx, cz)) dw.box(cx, cz, 1.4, 5.5, G, Y - 2.2, yaw);
        if (d < 3500 && i % 1 === 0) for (const s of [-1, 1]) out.lights.push([cx + px * s * 0.95, Y + 11, cz + pz * s * 0.95, 0, 0, 0.6, 1, 0.75, 0.5, 0]);
    }
}

function metro(plan, gw, dw, out) {
    const pts = plan.metro;
    const W = 9, Y = G + 11;
    let v = 0;
    for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const cx = (ax + bx) / 2, cz = (az + bz) / 2, L = Math.hypot(bx - ax, bz - az);
        const d = Math.hypot(cx, cz);
        if (!visible(cx, cz, 40)) { v += L; continue; }
        const tier = tierOf(d);
        const nx = -(bz - az) / L * W / 2, nz = (bx - ax) / L * W / 2;
        gw.quad(gw.bucket(tier, cx, cz), [[ax - nx, Y, az - nz], [bx - nx, Y, bz - nz], [bx + nx, Y, bz + nz], [ax + nx, Y, az + nz]],
            [[-W / 2, v], [-W / 2, v + L], [W / 2, v + L], [W / 2, v]], GROUND.BALLAST, W);
        v += L;
        const yaw = Math.atan2(bz - az, bx - ax);
        dw.begin(tier, cx, cz, 'detail').set({ color: [0.30, 0.31, 0.32], refl: 0.3 });
        dw.box(cx, cz, L / 2 + 0.3, W / 2, Y - 1.6, Y - 0.02, yaw, { top: false, bottom: true });
        if (!isWater(cx, cz)) dw.box(cx, cz, 0.8, 0.8, G, Y - 1.6, yaw);
        // Stations roughly every 900 m.
        if (i % 15 === 7 && !isWater(cx, cz)) {
            dw.set({ color: [0.55, 0.57, 0.6], refl: 0.5 });
            dw.box(cx, cz, 45, W / 2 + 3, Y, Y + 0.3, yaw);
            dw.box(cx, cz, 45, W / 2 + 3.5, Y + 5, Y + 5.6, yaw);
            out.lights.push([cx, Y + 4.5, cz, 0, 0, 0.9, 0.9, 0.95, 1, 0]);
        }
    }
}

function rail(plan, gw, out) {
    const pts = plan.rail;
    const W = 12, Y = G + 0.3;
    let v = 0;
    for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const cx = (ax + bx) / 2, cz = (az + bz) / 2, L = Math.hypot(bx - ax, bz - az);
        if (!visible(cx, cz, 40) || Math.hypot(cx, cz) > VIEW_RADIUS) { v += L; continue; }
        const nx = -(bz - az) / L * W / 2, nz = (bx - ax) / L * W / 2;
        gw.quad(gw.bucket(tierOf(Math.hypot(cx, cz)), cx, cz), [[ax - nx, Y, az - nz], [bx - nx, Y, bz - nz], [bx + nx, Y, bz + nz], [ax + nx, Y, az + nz]],
            [[-W / 2, v], [-W / 2, v + L], [W / 2, v + L], [W / 2, v]], GROUND.BALLAST, W);
        v += L;
    }
    void out;
}
