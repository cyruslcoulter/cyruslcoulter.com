// Building generation: typologies, landmarks, rooftops and near-tier facade detail.
import { STYLE, PROFILE, rectPoly, shapePoly, scalePoly, offsetPoly, insideConvex } from './geometry.js';
import { STREET_Y, NEAR_RADIUS, MID_RADIUS, LANDMARKS, NEIGHBOURS, rng, hash2, zoning, isWater, waterEdge, visible } from './plan.js';

const G = STREET_Y;

// Palettes (linear-ish albedo). Glass tints are what the reflective coating adds.
const GLASS = [
    [0.30, 0.38, 0.46], [0.42, 0.45, 0.48], [0.26, 0.36, 0.34], [0.24, 0.22, 0.20], [0.20, 0.24, 0.28], [0.36, 0.40, 0.44],
    [0.14, 0.15, 0.16], [0.34, 0.30, 0.24],
];
const STONE = [
    [0.36, 0.17, 0.11], [0.30, 0.15, 0.10], [0.52, 0.47, 0.39], [0.62, 0.58, 0.50], [0.40, 0.39, 0.37], [0.66, 0.64, 0.60], [0.24, 0.23, 0.22],
];
const PANEL = [[0.62, 0.61, 0.58], [0.48, 0.48, 0.47], [0.70, 0.67, 0.60], [0.30, 0.31, 0.33], [0.55, 0.53, 0.50],
    [0.60, 0.50, 0.40], [0.42, 0.30, 0.24], [0.74, 0.72, 0.68], [0.36, 0.34, 0.30]];
const METAL = [[0.55, 0.56, 0.58], [0.12, 0.12, 0.13], [0.70, 0.70, 0.70], [0.32, 0.30, 0.27]];

/** Local roof frame along a polygon's first edge: at(u, v) -> world, extent(poly). */
function axisFrame(poly, cx, cz) {
    const [a, b] = poly;
    let ex = [b[0] - a[0], b[1] - a[1]];
    const L = Math.hypot(ex[0], ex[1]) || 1;
    ex = [ex[0] / L, ex[1] / L];
    const ez = [-ex[1], ex[0]];
    return {
        yaw: Math.atan2(ex[1], ex[0]),
        at: (u, v) => [cx + ex[0] * u + ez[0] * v, cz + ex[1] * u + ez[1] * v],
        extent(p) {
            let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
            for (const q of p) {
                const u = (q[0] - cx) * ex[0] + (q[1] - cz) * ex[1], v = (q[0] - cx) * ez[0] + (q[1] - cz) * ez[1];
                u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
            }
            return [u0, u1, v0, v1];
        },
    };
}

function signedArea(p) {
    let a = 0;
    for (let i = 0; i < p.length; i++) { const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]; a += x1 * z2 - x2 * z1; }
    return a / 2;
}

// Louvred plant screens: the shader multiplies this by its louvre pattern, so vertex
// darkening (contact AO) reads through.
const MECH_COLOR = [0.42, 0.43, 0.44];
const pick = (arr, r) => arr[Math.floor(r * arr.length) % arr.length];
const tierOf = (d) => (d < NEAR_RADIUS ? 0 : d < MID_RADIUS ? 1 : 2);

/** Bilinear point inside a block quad (s along c0->c1, t along c0->c3). */
function bil(c, s, t) {
    const x = (1 - s) * (1 - t) * c[0][0] + s * (1 - t) * c[1][0] + s * t * c[2][0] + (1 - s) * t * c[3][0];
    const z = (1 - s) * (1 - t) * c[0][1] + s * (1 - t) * c[1][1] + s * t * c[2][1] + (1 - s) * t * c[3][1];
    return [x, z];
}
/** Sub-quad of a block in its own parameter space, kept in rectPoly winding. */
function subQuad(c, s0, s1, t0, t1) {
    return [bil(c, s0, t0), bil(c, s0, t1), bil(c, s1, t1), bil(c, s1, t0)];
}

export class BuildingGenerator {
    constructor(writer, out) {
        this.w = writer;
        this.out = out;            // { aviation:[], trees:[], roofGardens:[], cranes:[], lobbies:[], crowns:[] }
        this.count = 0;
    }

    // --------------------------------------------------------------- helpers
    facade(attrs) { this.w.set(attrs); return this; }

    tower(poly, y0, y1, o) {
        const w = this.w;
        const { style, tier, seed, color, glass, floorH = 4.0, bayW = 1.5, profile = PROFILE.OFFICE, refl = 0.55 } = o;
        // Far tier: fold lobbies into the shaft, drop cornices and crowns (sub-pixel there).
        if (tier === 2) {
            if (style === STYLE.LOBBY) return 0;
            if (y0 - G < 12.5) y0 = G;
            if (o.minor) return 0;
        }
        w.set({ style, seed, color, glass, floorH, bayW, profile, refl, base: y0 - G });
        return w.prism(poly, y0, y1, { wallStyle: style, roofStyle: o.roofStyle ?? STYLE.ROOF, topPoly: o.topPoly });
    }

    /**
     * Near-tier vertical fins on every edge of a polygon (curtain-wall mullion caps).
     * With topPoly (a tapering shaft) each fin leans with the facade instead of
     * standing vertical and drifting off it.
     */
    fins(poly, y0, y1, every, depth, color, tier, x, z, topPoly = null) {
        const w = this.w;
        const tp = topPoly || poly;
        w.begin(tier, x, z, 'detail').set({ color, refl: 0.6 });
        const finAt = (pl, i, t) => {
            const [ax, az] = pl[i], [bx, bz] = pl[(i + 1) % pl.length];
            const L = Math.hypot(bx - ax, bz - az);
            const dx = (bx - ax) / L, dz = (bz - az) / L;
            const nx = -dz, nz = dx; // outward for rectPoly winding
            const px = ax + dx * t * L + nx * depth * 0.5, pz = az + dz * t * L + nz * depth * 0.5;
            return rectPoly(px, pz, 0.07, depth * 0.5, Math.atan2(dz, dx));
        };
        for (let i = 0; i < poly.length; i++) {
            const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
            const L = Math.hypot(bx - ax, bz - az);
            if (L < 6) continue;
            const n = Math.floor(L / every);
            for (let k = 1; k < n; k++) {
                const t = (k * every) / L;
                w.prism(finAt(poly, i, t), y0, y1, { topPoly: finAt(tp, i, t) });
            }
        }
        w.begin(tier, x, z, 'facade');
    }

    /** Near-tier balconies: slab per floor on the two longest faces. */
    balconies(poly, y0, y1, floorH, color, tier, x, z) {
        const w = this.w;
        w.begin(tier, x, z, 'detail').set({ color, refl: 0.2 });
        const edges = poly.map((p, i) => [p, poly[(i + 1) % poly.length]]).sort((a, b) =>
            Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) - Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1])).slice(0, 2);
        for (const [[ax, az], [bx, bz]] of edges) {
            const L = Math.hypot(bx - ax, bz - az);
            const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
            const cx = (ax + bx) / 2 + nx * 0.8, cz = (az + bz) / 2 + nz * 0.8;
            for (let y = y0 + floorH * 2; y < y1 - floorH; y += floorH) {
                w.box(cx, cz, L * 0.38, 0.8, y - 0.2, y, Math.atan2(dz, dx));
            }
        }
        w.begin(tier, x, z, 'facade');
    }

    /**
     * Roof (see docs/city-realism.md): parapet with coping, then the plant.
     *  - Towers, near/mid tier: an open-topped louvred screen enclosure around cooling
     *    tower cells and air handlers, a solid elevator overrun rising above it, the
     *    window-cleaning machine parked on the deck, masts on the overrun.
     *  - Everything else: a stair/elevator bulkhead and equipment laid out in rows.
     */
    roof(poly, top, o) {
        const { tier, x, z, r, tall, style } = o;
        const w = this.w;
        if (tier === 2 && !tall) return top;
        const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cz = poly.reduce((a, p) => a + p[1], 0) / poly.length;
        // NOTE: the shared random stream `r` must be consumed exactly as before so every
        // building keeps its place and shape; new rooftop detail uses its own stream.
        const own = rng(Math.floor(hash2(Math.round(cx * 10), Math.round(cz * 10), Math.round(top)) * 4294967296));
        if (tier <= 1) this.parapet(poly, top, o);
        const ph = tall ? 8 + r() * 8 : 3.5 + r() * 2;
        const k = tall ? 0.55 + r() * 0.2 : 0.3 + r() * 0.2;
        const pent = scalePoly(poly, k, cx, cz);
        const bodyColor = w.attr.color;
        const frame = axisFrame(pent, cx, cz);
        let mastAt = [cx, cz], mastBase = top + ph;
        if (tall && tier <= 1) {
            const ov = this.plantEnclosure(pent, top, ph, o, own, frame);
            mastAt = ov.at;
            mastBase = ov.top;
        } else {
            w.set({ style: STYLE.MECH, base: top - G, aoBase: 0.5, color: MECH_COLOR });
            w.prism(pent, top, top + ph, { wallStyle: STYLE.MECH });
        }
        w.set({ aoBase: 1, color: bodyColor });
        if (tier === 0 && tall && r() < 0.6) {
            // (Former cooling-unit placement: draws kept so the stream is unchanged.)
            const n = 2 + Math.floor(r() * 4);
            for (let i = 0; i < n; i++) { r(); r(); r(); r(); r(); r(); }
            if (r() < 0.4) {
                r();
                // Building maintenance unit parked on the deck by the parapet, on its track.
                const e0 = poly[0], e1 = poly[1];
                const ex = e1[0] - e0[0], ez = e1[1] - e0[1], L = Math.hypot(ex, ez) || 1;
                const yaw = Math.atan2(ez, ex);
                const nx = -ez / L, nz = ex / L;   // outward
                const bx = (e0[0] + e1[0]) / 2 - nx * 3.2, bz = (e0[1] + e1[1]) / 2 - nz * 3.2;
                w.begin(tier, x, z, 'detail').set({ color: [0.35, 0.35, 0.36], refl: 0.4, aoBase: 1 });
                w.box(bx, bz, Math.min(L * 0.4, 20), 0.25, top, top + 0.3, yaw);                  // track
                w.set({ color: [0.82, 0.8, 0.74], refl: 0.3 });
                w.box(bx, bz, 1.8, 1.4, top + 0.3, top + 2.8, yaw);                              // carriage
                w.box(bx + nx * 3, bz + nz * 3, 0.35, 3.6, top + 2.8, top + 3.4, yaw);           // jib over the edge
                w.begin(tier, x, z, 'facade');
            }
        }
        if (tier <= 1) this.roofPlant(poly, pent, top, { ...o, r: own }, frame);
        let peak = Math.max(top + ph, mastBase);
        if (tall && r() < 0.45) {
            // Communications mast or spire, standing on the overrun.
            const mh = 12 + r() * (style === 'spire' ? 70 : 35);
            w.begin(tier, x, z, 'detail').set({ color: [0.6, 0.6, 0.62], refl: 0.5 });
            w.box(mastAt[0], mastAt[1], 0.6, 0.6, mastBase, mastBase + mh);
            w.begin(tier, x, z, 'facade');
            peak = mastBase + mh;
        }
        if (peak - G > 150) this.out.aviation.push([mastAt[0], peak + 0.6, mastAt[1], r() < 0.5 ? 1 : 0]);
        return peak;
    }

    /**
     * Tower plant: louvred screen wall (open top) with cooling-tower cells and air
     * handlers inside and a solid elevator overrun at one end. Returns the overrun
     * roof so masts can stand on it.
     */
    plantEnclosure(pent, top, ph, o, r, F) {
        const { tier, x, z } = o;
        const w = this.w;
        const screenH = Math.max(5.5, ph * 0.72);
        w.begin(tier, x, z, 'facade').set({ style: STYLE.MECH, base: top - G, color: MECH_COLOR, aoBase: 0.5 });
        w.parapet(pent, top, screenH, 0.25, () => w.begin(tier, x, z, 'detail').set({ color: [0.32, 0.33, 0.33], refl: 0.4 }));
        const [u0, u1, v0, v1] = F.extent(offsetPoly(pent, 1.4) || pent);
        const U = u1 - u0, V = v1 - v0;
        // Elevator overrun: solid concrete at the +u end, above the screen.
        const ovU = Math.min(U * 0.3, 12), ovTop = top + screenH + 3 + r() * 3;
        const [ox, oz] = F.at(u1 - ovU / 2, (v0 + v1) / 2);
        w.begin(tier, x, z, 'facade').set({ style: STYLE.SOLID, color: [0.5, 0.5, 0.49], aoBase: 0.55 });
        w.box(ox, oz, ovU / 2, Math.min(V * 0.35, 7), top, ovTop, F.yaw);
        // Cooling tower cells in a grid over the rest, fans on top.
        const cell = 5.6;
        const cols = Math.max(1, Math.min(4, Math.floor((U - ovU - 1) / cell)));
        const rows = Math.max(1, Math.min(3, Math.floor(V / cell)));
        const cellH = Math.min(screenH - 0.8, 4.2 + r() * 1.2);
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
            if (r() < 0.12) continue;
            const [px, pz] = F.at(u0 + cell * (i + 0.5), v0 + (V / rows) * (j + 0.5));
            this.coolingCell(px, pz, top, cellH, F.yaw, o);
        }
        // Air handler along one side if there is room.
        if (V > cell * rows + 2.5) {
            const [ax, az] = F.at(u0 + (cols * cell) / 2, v1 - 1.2);
            w.begin(tier, x, z, 'detail').set({ color: [0.62, 0.63, 0.62], refl: 0.35, aoBase: 0.5 });
            w.box(ax, az, (cols * cell) / 2 - 0.5, 1.0, top, top + 2.6, F.yaw);
        }
        w.set({ aoBase: 1 });
        w.begin(tier, x, z, 'facade');
        return { at: [ox, oz], top: ovTop };
    }

    /** One cooling-tower cell: louvred casing, fan deck, fan stack with a dark well. */
    coolingCell(px, pz, top, h, yaw, o) {
        const { tier, x, z } = o;
        const w = this.w;
        w.begin(tier, x, z, 'facade').set({ style: STYLE.MECH, base: top - G, color: MECH_COLOR, aoBase: 0.5 });
        w.box(px, pz, 2.5, 2.5, top, top + h, yaw, { roofStyle: STYLE.MECH });
        w.begin(tier, x, z, 'detail').set({ color: [0.55, 0.56, 0.55], refl: 0.3, aoBase: 0.7 });
        const ring = shapePoly('round', px, pz, 1.9, 1.9).filter((_, k) => k % 2 === 0);
        w.prism(ring, top + h, top + h + 1.1, { top: false });
        w.set({ color: [0.025, 0.025, 0.03], aoBase: 1 }).cap(scalePoly(ring, 0.93, px, pz), top + h + 0.7);
        w.set({ color: [0.2, 0.2, 0.2] }).box(px, pz, 0.15, 1.7, top + h + 0.75, top + h + 0.85, yaw + 0.4);   // fan blades
    }

    /** 1.1 m upstand, 0.3 m thick, light metal coping. Leaves the facade bucket selected. */
    parapet(poly, top, o) {
        const { tier, x, z } = o;
        const w = this.w;
        const s = w.attr.style, c = w.attr.color;
        const glassy = s === STYLE.CURTAIN || s === STYLE.GLASS || s === STYLE.CROWN || s === STYLE.LANDMARK_CROWN || s === STYLE.LOBBY;
        w.begin(tier, x, z, 'facade').set({ style: STYLE.SOLID, color: glassy ? [0.17, 0.18, 0.19] : c, base: top - G });
        w.parapet(poly, top, 1.1, 0.3, () => w.begin(tier, x, z, 'detail').set({ color: [0.3, 0.3, 0.29], refl: 0.35 }));
        w.begin(tier, x, z, 'facade').set({ style: s, color: c });
    }

    /**
     * Deck plant in rows, the way real roofs are laid out: rooftop units lined up on
     * the building axis with their supply duct running behind them into the
     * penthouse, rows of skylights or solar, exhaust fans, a roof hatch and light
     * walkway pads joining it all. Mid tier keeps one or two big volumes.
     */
    roofPlant(poly, pent, top, o, F) {
        const { tier, x, z, r, tall } = o;
        const w = this.w;
        const inner = offsetPoly(poly, 2.0);
        if (!inner) return;
        const [u0, u1, v0, v1] = F.extent(inner);
        const [pu0, pu1, pv0, pv1] = F.extent(pent);
        const near = tier === 0;
        const inPent = (u, v, m) => u > pu0 - m && u < pu1 + m && v > pv0 - m && v < pv1 + m;
        const inside = (u, v, hu, hv) => {
            for (const [du, dv] of [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]]) {
                const [px, pz] = F.at(u + du, v + dv);
                if (!insideConvex(inner, px, pz)) return false;
            }
            return true;
        };
        w.set({ aoBase: 0.45 });
        const metal = [0.66 + r() * 0.08, 0.67 + r() * 0.08, 0.66 + r() * 0.06];
        if (!near) {
            // Mid tier: one or two big volumes beside the penthouse.
            for (const side of [1, -1]) {
                if (r() < 0.4) continue;
                const u = side > 0 ? (pu1 + u1) / 2 : (pu0 + u0) / 2, v = (v0 + v1) / 2;
                if (!inside(u, v, 2.6, 2.6) || inPent(u, v, 2.6)) continue;
                const [px, pz] = F.at(u, v);
                this.coolingCell(px, pz, top, 3.4, F.yaw, o);
            }
            w.set({ aoBase: 1 });
            w.begin(tier, x, z, 'facade');
            return;
        }
        // Rows across the roof (constant v), alternating content.
        const solarRoof = !tall && r() < 0.3;
        const rowGap = 4.6;
        const rows = [];
        for (let v = v0 + 2.2; v < v1 - 1.5; v += rowGap) rows.push(v);
        const kinds = rows.map(() => (solarRoof ? 'solar' : r() < 0.62 ? 'rtu' : r() < 0.5 ? 'skylight' : 'fans'));
        let hatch = null;
        rows.forEach((v, ri) => {
            const kind = kinds[ri];
            const step = kind === 'rtu' ? 3.4 : kind === 'skylight' ? 2.6 : kind === 'solar' ? 2.2 : 5.5;
            const hu = kind === 'rtu' ? 1.25 : kind === 'skylight' ? 0.9 : kind === 'solar' ? 1.0 : 0.6;
            const hv = kind === 'rtu' ? 0.8 : kind === 'skylight' ? 0.7 : 0.8;
            let first = null, last = null;
            for (let u = u0 + 1.6; u < u1 - 1.4; u += step) {
                if (inPent(u, v, 1.6) || !inside(u, v, hu, hv) || r() < 0.08) continue;
                const [px, pz] = F.at(u, v);
                w.begin(tier, x, z, 'detail');
                if (kind === 'rtu') this.hvac(px, pz, top, F.yaw, metal, r);
                else if (kind === 'skylight') {
                    w.set({ color: [0.32, 0.32, 0.32], refl: 0.3 }).box(px, pz, 0.9, 0.7, top, top + 0.4, F.yaw);
                    w.set({ color: [0.06, 0.08, 0.1], refl: 0.9 }).box(px, pz, 0.8, 0.6, top + 0.4, top + 0.7, F.yaw);
                } else if (kind === 'solar') {
                    w.set({ color: [0.035, 0.05, 0.1], refl: 0.85 }).plate(px, pz, top + 0.25, 1.0, 0.55, F.yaw, 0.3);
                } else this.exhaustFan(px, pz, top, F.yaw);
                first ??= [u, v];
                last = [u, v];
            }
            // Supply duct along the back of a row of rooftop units, into the penthouse.
            if (kind === 'rtu' && first && last && last[0] - first[0] > 2) {
                const du = (first[0] + last[0]) / 2, dv = v + 1.35;
                const [dx, dz] = F.at(du, dv);
                w.begin(tier, x, z, 'detail').set({ color: [0.7, 0.7, 0.69], refl: 0.5, aoBase: 0.6 });
                w.box(dx, dz, (last[0] - first[0]) / 2 + 0.4, 0.3, top + 0.35, top + 0.95, F.yaw);
                for (let u = first[0]; u <= last[0] + 0.01; u += 3.4) {            // duct stands
                    const [sx, sz] = F.at(u, dv);
                    w.set({ color: [0.3, 0.3, 0.3] }).box(sx, sz, 0.05, 0.25, top, top + 0.35, F.yaw);
                }
            }
            if (first && !hatch) hatch = [first[0] - 1.2, v - 1.6];
        });
        // Roof hatch and walkway pads (light pavers) from the hatch along the rows.
        if (hatch && inside(hatch[0], hatch[1], 0.5, 0.5) && !inPent(hatch[0], hatch[1], 0.6)) {
            const [hx, hz] = F.at(hatch[0], hatch[1]);
            w.begin(tier, x, z, 'detail').set({ color: [0.36, 0.37, 0.37], refl: 0.3, aoBase: 0.6 });
            w.box(hx, hz, 0.5, 0.5, top, top + 0.6, F.yaw);
            const [mx, mz] = F.at((hatch[0] + u1 - 1.6) / 2, hatch[1]);
            w.set({ color: [0.72, 0.71, 0.68], refl: 0.1, aoBase: 1 });
            w.box(mx, mz, (u1 - 1.6 - hatch[0]) / 2, 0.4, top, top + 0.04, F.yaw);
        }
        // A dish or two on a ballast frame, and an antenna.
        if (r() < 0.5) {
            const u = u0 + 1.5 + r() * (u1 - u0 - 3), v = v1 - 1.2;
            if (inside(u, v, 1, 1) && !inPent(u, v, 1)) {
                const [px, pz] = F.at(u, v);
                w.begin(tier, x, z, 'detail').set({ color: [0.35, 0.35, 0.35], refl: 0.3 });
                w.box(px, pz, 0.9, 0.9, top, top + 0.15, F.yaw);
                w.box(px, pz, 0.06, 0.06, top + 0.15, top + 1.4);
                w.set({ color: [0.8, 0.8, 0.78], refl: 0.2 }).plate(px, pz, top + 1.1, 0.55, 0.5, F.yaw + r() * 6, 1.05, 0.02);
            }
        }
        w.set({ aoBase: 1 });
        w.begin(tier, x, z, 'facade');
    }

    /** Mushroom exhaust fan: curb, short stack and spun-aluminium hood. */
    exhaustFan(px, pz, top, yaw) {
        const w = this.w;
        w.set({ color: [0.4, 0.4, 0.4], refl: 0.3 }).box(px, pz, 0.55, 0.55, top, top + 0.35, yaw);
        const ring = shapePoly('round', px, pz, 0.45, 0.45).filter((_, k) => k % 3 === 0);
        w.set({ color: [0.7, 0.71, 0.7], refl: 0.6 }).prism(ring, top + 0.35, top + 0.75, { topPoly: scalePoly(ring, 0.25, px, pz) });
    }

    /** Packaged rooftop unit: casing, condenser grille side and two dark fan wells. */
    hvac(px, pz, top, yaw, metal, r) {
        const w = this.w;
        const c = Math.cos(yaw), s = Math.sin(yaw);
        w.set({ color: metal, refl: 0.35 });
        w.box(px, pz, 1.2, 0.75, top + 0.2, top + 1.35, yaw);
        w.set({ color: [0.25, 0.25, 0.26], refl: 0.2 });
        w.box(px, pz, 1.15, 0.7, top, top + 0.2, yaw);          // curb
        for (const f of [-0.55, 0.55]) {
            const fx = px + c * f, fz = pz + s * f;
            const ring = shapePoly('round', fx, fz, 0.42, 0.42).filter((_, k) => k % 3 === 0);
            w.set({ color: [0.18, 0.18, 0.19] }).prism(ring, top + 1.35, top + 1.45, { top: false });
            w.set({ color: [0.025, 0.025, 0.03] }).cap(ring, top + 1.39);
        }
        void r;
    }

    /**
     * New York-style timber water tank: cedar staves with steel hoops, conical roof
     * with a finial, on a steel platform and legs with cross bracing.
     */
    waterTank(x, z, y, tier, r) {
        const w = this.w;
        const R = 2.6, legH = 3.2, tankH = 5.2;
        w.begin(tier, x, z, 'detail').set({ color: [0.14, 0.13, 0.12], refl: 0.2, aoBase: 0.6 });
        for (const [dx, dz] of [[-1.9, -1.9], [1.9, -1.9], [1.9, 1.9], [-1.9, 1.9], [0, 0]]) w.box(x + dx, z + dz, 0.14, 0.14, y, y + legH);
        w.set({ aoBase: 1 });
        w.box(x, z, 2.2, 0.1, y + 1.3, y + 1.45, 0);                    // bracing
        w.box(x, z, 0.1, 2.2, y + 1.3, y + 1.45, 0);
        w.box(x, z, 2.4, 2.4, y + legH - 0.25, y + legH, 0);              // platform
        const p = shapePoly('round', x, z, R, R).filter((_, i) => i % 2 === 0);
        w.set({ color: [0.33, 0.24, 0.16], refl: 0.08 });
        w.prism(p, y + legH, y + legH + tankH, { top: false });
        w.set({ color: [0.1, 0.1, 0.1], refl: 0.3 });
        for (let k = 1; k <= 4; k++) {
            const hy = y + legH + (tankH * k) / 5;
            w.prism(scalePoly(p, 1.015, x, z), hy, hy + 0.08, { top: false });
        }
        w.set({ color: [0.2, 0.17, 0.14], refl: 0.1 });
        w.prism(scalePoly(p, 1.04, x, z), y + legH + tankH, y + legH + tankH + 1.6, { topPoly: scalePoly(p, 0.06, x, z) });
        w.set({ color: [0.25, 0.25, 0.25] }).box(x, z, 0.05, 0.05, y + legH + tankH + 1.6, y + legH + tankH + 2.1);
        w.begin(tier, x, z, 'facade');
        void r;
    }

    // ------------------------------------------------------------ typologies
    glassTower(poly, h, o) {
        const { tier, x, z, r, seed } = o;
        const glass = Math.floor(r() * GLASS.length);
        const color = GLASS[glass];
        const curtain = r() < 0.55 ? STYLE.CURTAIN : STYLE.GLASS;
        const floorH = 3.9 + r() * 0.6, bayW = 1.35 + r() * 0.5;
        const base = { tier, seed, color, glass, floorH, bayW, profile: o.profile ?? PROFILE.OFFICE, refl: 0.5 + r() * 0.3 };
        const lobbyH = floorH * 2 + 2;
        // Double-height glazed lobby.
        this.tower(poly, G, G + lobbyH, { ...base, style: STYLE.LOBBY, roofStyle: STYLE.ROOF });
        this.out.lobbies.push([x, G + lobbyH / 2, z]);
        let y = G + lobbyH, p = poly;
        // Setbacks: 0-2 steps, each mechanical floor marks the change.
        const steps = h > 180 && r() < 0.55 ? 1 + Math.floor(r() * 2) : 0;
        const cx = x, cz = z;
        const taper = o.taper ?? 0;
        for (let s = 0; s <= steps; s++) {
            const segTop = s === steps ? G + h : y + (G + h - y) * (0.45 + r() * 0.2);
            const top = taper ? scalePoly(p, 1 - taper * (segTop - y) / h, cx, cz) : null;
            this.tower(p, y, segTop, { ...base, style: curtain, topPoly: top });
            if (tier === 0 && curtain === STYLE.CURTAIN) this.fins(p, y, segTop, bayW * (r() < 0.5 ? 1 : 2), 0.35, pick(METAL, r()), tier, x, z, top);
            p = top || p;
            if (s < steps) {
                // Mechanical floor band, then the narrower shaft.
                this.tower(p, segTop, segTop + floorH * 1.5, { ...base, style: STYLE.MECH, color: MECH_COLOR });
                y = segTop + floorH * 1.5;
                p = scalePoly(p, 0.78 + r() * 0.08, cx, cz);
            }
        }
        // Crown: glass parapet extension that glows softly at night. The roof sits on
        // the crown only when there is one; it used to roll a second, independent
        // chance, so some roofs (parapet ring, plant, mast) floated a storey above a
        // crownless shaft. The second draw is kept so the shared stream is unchanged.
        const crown = r() < 0.6;
        if (crown) this.tower(p, G + h, G + h + floorH * 1.2, { ...base, style: STYLE.CROWN, roofStyle: STYLE.ROOF, minor: true });
        this.out.crowns.push([x, G + h, z, h]);
        r();
        return this.roof(p, G + h + (crown ? floorH * 1.2 : 0), { tier, x, z, r, tall: true, style: r() < 0.3 ? 'spire' : '' });
    }

    residentialTower(poly, h, o) {
        const { tier, x, z, r, seed } = o;
        const color = pick(PANEL, r());
        const floorH = 3.15 + r() * 0.2, bayW = 2.6 + r() * 1.4;
        const base = { tier, seed, color, glass: 4, floorH, bayW, profile: PROFILE.RESIDENTIAL, refl: 0.25 };
        const green = r() < 0.35;
        this.tower(poly, G, G + floorH * 2, { ...base, style: STYLE.LOBBY });
        this.tower(poly, G + floorH * 2, G + h, { ...base, style: STYLE.RESIDENTIAL, roofStyle: green ? STYLE.GREEN_ROOF : STYLE.ROOF });
        if (tier === 0) this.balconies(poly, G + floorH * 2, G + h, floorH, [color[0] * 1.1, color[1] * 1.1, color[2] * 1.1], tier, x, z);
        if (green && tier < 2) this.out.roofGardens.push([x, G + h, z, poly]);
        return this.roof(poly, G + h, { tier, x, z, r, tall: h > 80 });
    }

    masonry(poly, h, o) {
        const { tier, x, z, r, seed } = o;
        const color = pick(STONE, r());
        const floorH = 3.6 + r() * 0.8, bayW = 2.4 + r() * 1.2;
        const base = { tier, seed, color, glass: 4, floorH, bayW, profile: r() < 0.5 ? PROFILE.OFFICE : PROFILE.RESIDENTIAL, refl: 0.15 };
        this.tower(poly, G, G + floorH * 1.5, { ...base, style: STYLE.LOBBY });
        this.tower(poly, G + floorH * 1.5, G + h, { ...base, style: STYLE.MASONRY });
        // Projecting cornice.
        const cx = x, cz = z;
        const corn = scalePoly(poly, 1.04, cx, cz);
        this.tower(corn, G + h, G + h + 1.4, { ...base, style: STYLE.SOLID, minor: true });
        let top = G + h + (tier === 2 ? 0 : 1.4);
        if (tier <= 1 && r() < 0.45) this.waterTank(...bil([poly[0], poly[1], poly[2], poly[3] || poly[2]], 0.3 + r() * 0.4, 0.3 + r() * 0.4), top, tier, r);
        if (r() < 0.6) top = this.roof(poly, top, { tier, x, z, r, tall: false });
        else if (tier <= 1) this.parapet(poly, top, o);
        return top;
    }

    ribbon(poly, h, o) {
        const { tier, x, z, r, seed } = o;
        const color = pick(PANEL, r());
        const floorH = 3.8 + r() * 0.5;
        const base = { tier, seed, color, glass: Math.floor(r() * GLASS.length), floorH, bayW: 3, profile: PROFILE.OFFICE, refl: 0.35 };
        this.tower(poly, G, G + floorH, { ...base, style: STYLE.LOBBY });
        this.tower(poly, G + floorH, G + h, { ...base, style: STYLE.RIBBON, roofStyle: r() < 0.3 ? STYLE.GREEN_ROOF : STYLE.ROOF });
        return this.roof(poly, G + h, { tier, x, z, r, tall: h > 60 });
    }

    /** Stepped (terraced) block with planted setbacks. */
    terraced(poly, h, o) {
        const { tier, x, z, r, seed } = o;
        const color = pick(PANEL, r());
        const base = { tier, seed, color, glass: 4, floorH: 3.3, bayW: 3, profile: PROFILE.RESIDENTIAL, refl: 0.25 };
        let p = poly, y = G;
        const n = 3 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
            const top = G + h * (i + 1) / n;
            this.tower(p, y, top, { ...base, style: STYLE.RESIDENTIAL, roofStyle: STYLE.GREEN_ROOF });
            if (tier <= 1) this.parapet(p, top, o);
            this.out.roofGardens.push([x, top, z, p]);
            y = top;
            p = scalePoly(p, 0.8, x + (r() - 0.5) * 4, z + (r() - 0.5) * 4);
        }
        return y;
    }

    construction(poly, h, o) {
        const { tier, x, z, r, seed } = o;
        const built = h * (0.45 + r() * 0.3);
        const color = GLASS[1];
        const base = { tier, seed, color, glass: 1, floorH: 4.1, bayW: 1.5, profile: PROFILE.NONE, refl: 0.5 };
        this.tower(poly, G, G + built * 0.8, { ...base, style: STYLE.CURTAIN });
        this.tower(poly, G + built * 0.8, G + built, { ...base, style: STYLE.CONSTRUCTION });
        // Concrete core rising above the slabs.
        const core = scalePoly(poly, 0.35, x, z);
        this.tower(core, G + built, G + built + 12, { ...base, style: STYLE.SOLID, color: [0.55, 0.54, 0.52] });
        this.out.cranes.push({ x: poly[0][0] + 6, z: poly[0][1] + 6, base: G, top: G + built + 55, yaw: r() * 6.28, tier });
        this.out.aviation.push([poly[0][0] + 6, G + built + 58, poly[0][1] + 6, 1]);
        return G + built + 12;
    }

    garage(poly, h, o) {
        const { tier, x, z, r, seed } = o;
        this.tower(poly, G, G + h, { tier, seed, color: [0.5, 0.5, 0.49], glass: 0, floorH: 3.0, bayW: 8, profile: PROFILE.NONE, refl: 0.1, style: STYLE.GARAGE });
        void x; void z; void r;
        return G + h;
    }

    // ----------------------------------------------------------------- blocks
    block(b) {
        const r = rng(Math.floor(b.seed * 1e9));
        const tier = tierOf(b.dist);
        const zz = zoning(b.cx, b.cz);
        const H = zz.tall;
        const c = b.corners;
        const L1 = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]);
        const L2 = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]);
        const side = 4 / L1, sideT = 4 / L2; // sidewalks
        const parcel = subQuad(c, side, 1 - side, sideT, 1 - sideT);
        const near = (x, z) => { for (const l of LANDMARKS) if (Math.hypot(x - l.x, z - l.z) < 70) return true; for (const n of NEIGHBOURS) if (Math.hypot(x - n.x, z - n.z) < 45) return true; return false; };
        const ok = (poly) => poly.every(([x, z]) => !isWater(x, z) && waterEdge(x, z) > 12 && visible(x, z, 60)) && !poly.some(([x, z]) => near(x, z));
        const use = this.landUse(b, r, H);
        b.use = use;
        if (use !== 'built' && use !== 'garage') return;
        this.w.begin(tier, b.cx, b.cz, 'facade');
        const mk = (poly, h, typ, extra = {}) => {
            if (!ok(poly)) return;
            // Walls face outward only for one winding (rectPoly's). Lot quads cut from
            // parcels can arrive the other way round, which turned those buildings
            // inside out: walls culled from outside, roof facing down, so you saw the
            // inner faces of the far walls through an open top. Normalise here.
            if (signedArea(poly) > 0) poly = poly.slice().reverse();
            const [x, z] = [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
            this.w.begin(tier, x, z, 'facade');
            const o = { tier, x, z, r, seed: r(), ...extra };
            this.count++;
            return this[typ](poly, h, o);
        };
        if (use === 'garage') { mk(parcel, 10 + r() * 8, 'garage'); return; }

        const cluster = zz.cluster;
        const eastStyle = cluster === 1 || cluster === 3;
        if (H >= 140 && L1 > 50 && L2 > 50) {
            // Tower block: podium plus one or two towers, or a residential compound.
            if (eastStyle && r() < 0.45) {
                const n = Math.max(2, Math.min(5, Math.floor(Math.max(L1, L2) / 45)));
                const along = L1 > L2;
                for (let i = 0; i < n; i++) {
                    const s0 = (i + 0.18) / n, s1 = (i + 0.82) / n;
                    const poly = along ? subQuad(parcel, s0, s1, 0.28, 0.72) : subQuad(parcel, 0.28, 0.72, s0, s1);
                    mk(poly, H * (0.55 + 0.25 * r()), 'residentialTower');
                }
                return;
            }
            if (r() < 0.7) mk(parcel, 14 + r() * 16, 'ribbon');
            const two = L1 > 95 && L2 > 75 && r() < 0.5;
            const spots = two ? [[0.05, 0.48], [0.52, 0.95]] : [[0.18 + r() * 0.1, 0.72 + r() * 0.1]];
            for (const [s0, s1] of spots) {
                const t0 = 0.15 + r() * 0.1, t1 = 0.75 + r() * 0.1;
                const quad = subQuad(parcel, s0, s1, t0, t1);
                const [x, z] = [quad.reduce((a, p) => a + p[0], 0) / 4, quad.reduce((a, p) => a + p[1], 0) / 4];
                const hw = Math.hypot(quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]) / 2;
                const hd = Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]) / 2;
                const yaw = Math.atan2(quad[3][1] - quad[0][1], quad[3][0] - quad[0][0]);
                const slender = Math.min(hw, hd) * 2;
                let h = Math.min(H * (0.55 + 0.45 * Math.pow(r(), 0.6)) * (r() < 0.06 ? 1.35 : 1), slender * 11);
                const t = r();
                let poly = quad, typ = 'glassTower', extra = {};
                if (t < 0.18) poly = shapePoly('rounded', x, z, hw, hd, yaw, 0.35);
                else if (t < 0.32) poly = shapePoly('chamfer', x, z, hw, hd, yaw, 0.18);
                else if (t < 0.42) { poly = shapePoly('ellipse', x, z, hw, hd, yaw); }
                else if (t < 0.52) extra = { taper: 0.25 };
                else if (t < 0.62 && !eastStyle && h < 230) { typ = 'masonry'; h = Math.min(h, 200); }
                else if (t < 0.7) typ = 'residentialTower';
                else if (t < 0.73 && tier <= 1) typ = 'construction';
                if (b.dist < 420) h = Math.min(h, 230); // keep the closest towers below the office windows' sightlines
                mk(poly, Math.max(60, h), typ, extra);
            }
            return;
        }
        if (H >= 45 && L1 > 40 && L2 > 40) {
            // Perimeter block: street walls with varied heights, open courtyard.
            const old = cluster === 5 || cluster === 4 || (cluster === 0 && b.cx < -700) || r() < 0.25;
            const depth1 = Math.min(0.42, 22 / L1), depth2 = Math.min(0.42, 22 / L2);
            const nA = Math.max(1, Math.round(L1 / (35 + r() * 25))), nB = Math.max(1, Math.round(L2 / (35 + r() * 25)));
            const rows = [];
            for (let i = 0; i < nA; i++) {
                rows.push(subQuad(parcel, i / nA + 0.01, (i + 1) / nA - 0.01, 0, depth2));
                rows.push(subQuad(parcel, i / nA + 0.01, (i + 1) / nA - 0.01, 1 - depth2, 1));
            }
            for (let i = 0; i < nB; i++) {
                rows.push(subQuad(parcel, 0, depth1, Math.max(depth2, i / nB) + 0.01, Math.min(1 - depth2, (i + 1) / nB) - 0.01));
                rows.push(subQuad(parcel, 1 - depth1, 1, Math.max(depth2, i / nB) + 0.01, Math.min(1 - depth2, (i + 1) / nB) - 0.01));
            }
            for (const poly of rows) {
                const area = Math.abs((poly[2][0] - poly[0][0]) * (poly[1][1] - poly[3][1]) - (poly[1][0] - poly[3][0]) * (poly[2][1] - poly[0][1])) / 2;
                if (area < 120) continue;
                const h = Math.max(12, H * (0.3 + 0.7 * r()));
                const t = r();
                mk(poly, h, old ? (t < 0.75 ? 'masonry' : 'ribbon') : t < 0.4 ? 'ribbon' : t < 0.75 ? 'residentialTower' : t < 0.85 ? 'terraced' : 'masonry');
            }
            return;
        }
        // Low-rise: small buildings on a lot grid. Far blocks are coarser.
        const nx = tier === 2 ? 2 : Math.max(1, Math.round(L1 / 28)), nz = tier === 2 ? 2 : Math.max(1, Math.round(L2 / 28));
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
            if (r() < 0.15) continue;
            const poly = subQuad(parcel, (i + 0.08 + r() * 0.06) / nx, (i + 0.92 - r() * 0.06) / nx, (j + 0.08 + r() * 0.06) / nz, (j + 0.92 - r() * 0.06) / nz);
            const h = 7 + r() * Math.max(6, H * 0.7);
            mk(poly, h, r() < 0.6 ? 'masonry' : 'ribbon');
        }
    }

    landUse(b, r, H) {
        if (b.wet > 0 || b.edge < 45) return 'waterfront';
        // Named parks.
        const parks = [[-1850, -2150, 420, 300], [2050, 1250, 260, 360], [-450, -2650, 300, 140], [3700, -3300, 260, 240]];
        for (const [x, z, a, c] of parks) if (Math.abs(b.cx - x) < a && Math.abs(b.cz - z) < c) return 'park';
        const v = r();
        if (b.dist < 250 && v < 0.02) return 'built';
        if (v < (H > 140 ? 0.04 : 0.07)) return 'park';
        if (H < 140 && v < 0.11) return b.dist < MID_RADIUS ? (r() < 0.5 ? 'lot' : 'garage') : 'lot';
        return 'built';
    }

    // -------------------------------------------------------------- landmarks
    landmarks() {
        for (const l of LANDMARKS) {
            const r = rng(hash2(Math.round(l.x), Math.round(l.z), 7) * 1e9);
            const d = Math.hypot(l.x, l.z), tier = tierOf(d);
            this.w.begin(tier, l.x, l.z, 'facade');
            this['lm_' + l.kind](l, tier, r);
            this.count++;
            this.out.aviation.push([l.x, G + l.h + 1, l.z, 1]);
        }
        for (const n of NEIGHBOURS) {
            const r = rng(hash2(n.x, n.z, 3) * 1e9);
            const d = Math.hypot(n.x, n.z), tier = tierOf(d);
            this.w.begin(tier, n.x, n.z, 'facade');
            const poly = shapePoly(n.style === 'residential' ? 'rounded' : 'chamfer', n.x, n.z, n.w / 2, n.d / 2, 0, 0.18);
            if (n.style === 'residential') this.residentialTower(poly, n.h, { tier, x: n.x, z: n.z, r, seed: r() });
            else this.glassTower(poly, n.h, { tier, x: n.x, z: n.z, r, seed: r() });
            this.count++;
        }
    }

    /** Lofted tower: section(t) gives a polygon at height fraction t. */
    loft(section, y0, y1, rings, o) {
        const w = this.w;
        w.set({ ...o, base: 0 });
        let prev = section(0);
        for (let i = 1; i <= rings; i++) {
            const t = i / rings;
            const cur = section(t);
            const ya = y0 + (y1 - y0) * (i - 1) / rings, yb = y0 + (y1 - y0) * t;
            let u = 0;
            w.attr.style = o.styleAt ? o.styleAt(t) : o.style;
            for (let k = 0; k < prev.length; k++) {
                const j = (k + 1) % prev.length;
                u = w.wall(prev[k][0], prev[k][1], prev[j][0], prev[j][1], ya, yb, u, cur[k][0], cur[k][1], cur[j][0], cur[j][1]);
            }
            prev = cur;
        }
        w.attr.style = STYLE.ROOF;
        w.cap(prev, y1);
        return prev;
    }

    lm_twist(l, tier, r) {
        // Meridian Tower: rounded-triangle plan, 120° twist, tapering 70 m -> 44 m.
        const H = l.h - 40;
        const sec = (t) => {
            const s = 1 - 0.38 * t;
            const p = shapePoly('triangle', 0, 0, 36 * s, 36 * s);
            const a = t * (2 * Math.PI / 3), c = Math.cos(a), sn = Math.sin(a);
            return p.map(([x, z]) => [l.x + x * c - z * sn, l.z + x * sn + z * c]);
        };
        this.w.set({ seed: r(), color: [0.40, 0.46, 0.50], glass: 5, floorH: 4.4, bayW: 1.6, profile: PROFILE.OFFICE, refl: 0.7 });
        this.loft(sec, G, G + H, 96, { style: STYLE.GLASS, styleAt: (t) => (t > 0.985 ? STYLE.LANDMARK_CROWN : Math.abs((t * 9) % 1 - 0.5) < 0.012 ? STYLE.MECH : STYLE.GLASS) });
        // Open crown: the outer skin continues as a fin screen above the roof.
        const top = sec(1);
        this.w.begin(tier, l.x, l.z, 'detail').set({ color: [0.55, 0.58, 0.6], refl: 0.6 });
        for (let i = 0; i < top.length; i += 2) this.w.box(top[i][0], top[i][1], 0.4, 0.4, G + H, G + H + 40 - (i % 6) * 2);
        this.w.begin(tier, l.x, l.z, 'facade');
        this.out.crowns.push([l.x, G + H, l.z, H]);
    }

    lm_obelisk(l, tier, r) {
        // Lakeshore Trust Center: limestone-clad tapering obelisk, chamfered corners,
        // stainless vertical fins, pyramidal crown and spire.
        const H = 418;
        const p0 = shapePoly('chamfer', l.x, l.z, 31, 31, 0.08, 0.22);
        const p1 = scalePoly(p0, 0.66, l.x, l.z);
        const base = { tier, seed: r(), color: [0.66, 0.63, 0.57], glass: 1, floorH: 4.3, bayW: 3.0, profile: PROFILE.OFFICE, refl: 0.45 };
        this.tower(p0, G, G + 14, { ...base, style: STYLE.LOBBY });
        this.tower(p0, G + 14, G + H, { ...base, style: STYLE.CURTAIN, topPoly: scalePoly(p0, 0.66 + 0.34 * (0), l.x, l.z) });
        if (tier === 0) this.fins(p0, G + 14, G + H * 0.5, 3.0, 0.6, [0.72, 0.72, 0.72], tier, l.x, l.z, scalePoly(p0, 1 - 0.34 * (H * 0.5 - 14) / (H - 14), l.x, l.z));
        this.tower(p1, G + H, G + H + 46, { ...base, style: STYLE.LANDMARK_CROWN, topPoly: scalePoly(p1, 0.12, l.x, l.z) });
        this.w.begin(tier, l.x, l.z, 'detail').set({ color: [0.8, 0.8, 0.8], refl: 0.7 });
        this.w.box(l.x, l.z, 0.9, 0.9, G + H + 40, G + l.h);
        this.w.begin(tier, l.x, l.z, 'facade');
        this.out.crowns.push([l.x, G + H, l.z, H]);
    }

    lm_twins(l, tier, r) {
        const dx = 34;
        let top = 0;
        for (const s of [-1, 1]) {
            const x = l.x + s * dx, z = l.z;
            const poly = shapePoly('rounded', x, z, 17, 17, 0, 0.45);
            const base = { tier, seed: r(), color: [0.34, 0.42, 0.48], glass: 0, floorH: 3.6, bayW: 1.5, profile: PROFILE.RESIDENTIAL, refl: 0.6 };
            this.tower(poly, G, G + 10, { ...base, style: STYLE.LOBBY });
            this.tower(poly, G + 10, G + l.h - 28, { ...base, style: STYLE.GLASS });
            top = this.tower(scalePoly(poly, 0.7, x, z), G + l.h - 28, G + l.h - 6, { ...base, style: STYLE.LANDMARK_CROWN, topPoly: scalePoly(poly, 0.35, x, z) });
            this.w.begin(tier, x, z, 'detail').set({ color: [0.75, 0.75, 0.76], refl: 0.6 });
            this.w.box(x, z, 0.5, 0.5, G + l.h - 6, G + l.h + 10);
            this.w.begin(tier, x, z, 'facade');
            this.out.aviation.push([x, G + l.h + 10, z, 1]);
        }
        // Two-storey glazed skybridge at 220 m.
        this.tower(rectPoly(l.x, l.z, dx - 16, 6), G + 220, G + 229, { tier, seed: r(), color: [0.4, 0.45, 0.5], glass: 5, floorH: 4.5, bayW: 2, profile: PROFILE.OFFICE, refl: 0.7, style: STYLE.GLASS });
        void top;
    }

    lm_hyperboloid(l, tier, r) {
        // Calder Spire: twisted hyperboloid lattice broadcast tower around a slim core.
        const w = this.w;
        const H = 380, n = 28;
        w.begin(tier, l.x, l.z, 'detail').set({ color: [0.78, 0.79, 0.8], refl: 0.6 });
        const ring = (y, rx, rz, a0) => Array.from({ length: n }, (_, i) => {
            const a = a0 + (i / n) * Math.PI * 2;
            return [l.x + Math.cos(a) * rx, y, l.z + Math.sin(a) * rz];
        });
        const bottom = ring(G, 52, 40, 0), topR = ring(G + H, 22, 30, Math.PI * 0.75);
        for (let i = 0; i < n; i++) {
            const [ax, ay, az] = bottom[i], [bx, by, bz] = topR[i];
            const steps = 12;
            for (let s = 0; s < steps; s++) {
                const t0 = s / steps, t1 = (s + 1) / steps;
                const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
                w.prism(rectPoly(x0, z0, 0.8, 0.8, 0), ay + (by - ay) * t0, ay + (by - ay) * t1, { top: false, topPoly: rectPoly(x1, z1, 0.6, 0.6, 0) });
            }
        }
        // Horizontal rings every 30 m.
        for (let y = 30; y < H; y += 30) {
            const t = y / H;
            const pts = [];
            for (let i = 0; i < n; i++) {
                const ax = bottom[i][0], az = bottom[i][2], bx = topR[i][0], bz = topR[i][2];
                pts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
            }
            for (let i = 0; i < n; i++) {
                const a = pts[i], b = pts[(i + 1) % n];
                const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
                w.box(cx, cz, L / 2, 0.4, G + y - 0.6, G + y + 0.6, Math.atan2(b[1] - a[1], b[0] - a[0]));
            }
        }
        w.begin(tier, l.x, l.z, 'facade');
        const core = shapePoly('round', l.x, l.z, 9, 9);
        this.tower(core, G, G + H + 20, { tier, seed: r(), color: [0.5, 0.52, 0.55], glass: 1, floorH: 6, bayW: 2, profile: PROFILE.NONE, refl: 0.5, style: STYLE.SOLID });
        // Observation pods and antenna.
        this.tower(shapePoly('round', l.x, l.z, 18, 18), G + 330, G + 352, { tier, seed: r(), color: [0.4, 0.45, 0.5], glass: 5, floorH: 5, bayW: 2, profile: PROFILE.HOTEL, refl: 0.7, style: STYLE.GLASS });
        w.begin(tier, l.x, l.z, 'detail').set({ color: [0.85, 0.85, 0.85], refl: 0.5 });
        w.prism(shapePoly('round', l.x, l.z, 2.5, 2.5), G + H + 20, G + l.h, { topPoly: shapePoly('round', l.x, l.z, 0.6, 0.6) });
        w.begin(tier, l.x, l.z, 'facade');
    }

    lm_deco(l, tier, r) {
        // Columbia Building (1931): limestone setbacks and a stepped crown.
        const stages = [[30, 25, 110], [23, 19, 170], [16, 13.5, 215], [10, 8, 238]];
        let y = G;
        const base = { tier, seed: r(), color: [0.62, 0.57, 0.48], glass: 4, floorH: 3.9, bayW: 2.2, profile: PROFILE.OFFICE, refl: 0.12 };
        for (const [hw, hd, top] of stages) {
            const poly = shapePoly('chamfer', l.x, l.z, hw, hd, 0, 0.1);
            this.tower(poly, y, G + top, { ...base, style: top > 220 ? STYLE.LANDMARK_CROWN : STYLE.MASONRY });
            y = G + top;
        }
        this.w.begin(tier, l.x, l.z, 'detail').set({ color: [0.7, 0.68, 0.6], refl: 0.4 });
        this.w.prism(shapePoly('chamfer', l.x, l.z, 3, 3, 0, 0.3), y, G + l.h, { topPoly: shapePoly('chamfer', l.x, l.z, 0.3, 0.3, 0, 0.3) });
        this.w.begin(tier, l.x, l.z, 'facade');
        this.out.crowns.push([l.x, y, l.z, y - G]);
    }

    lm_sail(l, tier, r) {
        // Pearl River Center: curved sail plan whose concave face turns to the river.
        const H = l.h;
        const sec = (t) => {
            const pts = [];
            const n = 24, a = 42 * (1 - 0.55 * t * t), b = 20 * (1 - 0.35 * t);
            for (let i = 0; i < n; i++) {
                const th = -(i / n) * Math.PI * 2;
                let x = Math.cos(th) * a, z = Math.sin(th) * b;
                if (z > 0) z *= 0.35 + 0.65 * Math.abs(Math.cos(th));
                pts.push([l.x + x + 8 * t * t, l.z + z]);
            }
            return pts;
        };
        this.w.set({ seed: r(), color: [0.36, 0.44, 0.47], glass: 2, floorH: 4.2, bayW: 1.5, profile: PROFILE.OFFICE, refl: 0.7 });
        this.loft(sec, G, G + H, 70, { style: STYLE.GLASS, styleAt: (t) => (t > 0.97 ? STYLE.LANDMARK_CROWN : STYLE.GLASS) });
        this.out.crowns.push([l.x, G + H, l.z, H]);
    }

    'lm_skyline-bridge'(l, tier, r) {
        // Confluence Sky Gardens: four towers joined by a horizontal glass conservatory.
        const span = 150;
        for (let i = 0; i < 4; i++) {
            const x = l.x - span / 2 + (i / 3) * span, z = l.z;
            const h = 250 + (i === 1 || i === 2 ? 46 : 0);
            const poly = shapePoly('rounded', x, z, 13, 15, 0, 0.3);
            this.glassTower(poly, h, { tier, x, z, r, seed: r(), profile: PROFILE.RESIDENTIAL });
        }
        this.tower(rectPoly(l.x, l.z, span / 2 + 14, 14), G + 236, G + 250, { tier, seed: r(), color: [0.42, 0.48, 0.5], glass: 5, floorH: 4.7, bayW: 2.4, profile: PROFILE.HOTEL, refl: 0.75, style: STYLE.GLASS, roofStyle: STYLE.GREEN_ROOF });
        this.out.roofGardens.push([l.x, G + 250, l.z, rectPoly(l.x, l.z, span / 2 + 10, 10)]);
    }

    /** The office's own tower: north and east curtain walls around the office opening. */
    ownTower(nearW, farW) {
        const attrs = { seed: 0.42, color: GLASS[0], glass: 0, floorH: 4.2, bayW: 1.35, profile: PROFILE.OFFICE, refl: 0.6, base: 0 };
        const north = (w, x0, x1, y0, y1) => { w.set({ ...attrs, style: STYLE.CURTAIN }); w.wall(x1, -2.55, x0, -2.55, y0, y1, -x1); };
        const east = (w, z0, z1, y0, y1) => { w.set({ ...attrs, style: STYLE.CURTAIN }); w.wall(2.85, z0, 2.85, z1, y0, y1, z0 + 100); };
        const pieces = (w, ya, yb) => {
            const cut = (y0, y1) => [Math.max(y0, ya), Math.min(y1, yb)];
            for (const [y0, y1] of [cut(G, -0.75), cut(3.9, 95)]) if (y1 > y0) { north(w, -43, 2.85, y0, y1); east(w, -2.55, 43.3, y0, y1); }
            const [m0, m1] = cut(-0.75, 3.9);
            if (m1 > m0) { north(w, -43, -9.30, m0, m1); north(w, -4.50, -2.85, m0, m1); east(w, 2.55, 43.3, m0, m1); }
        };
        pieces(nearW, -48, 60);
        pieces(farW, G, -46);
        pieces(farW, 58, 95);
        farW.set({ ...attrs, style: STYLE.ROOF });
        farW.cap(rectPoly(-20, 20, 22.9, 22.9), 95);
    }
}
