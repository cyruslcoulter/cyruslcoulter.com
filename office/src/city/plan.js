// City plan for "Calder", the fictional 2046 American metropolis around the office.
// Everything is deterministic (seeded) so the city is identical on every visit and
// costs nothing to download: the browser generates it at load.
//
// World axes match the office: +x east, -z north, y up, office floor at y = 0 and the
// street 300 m below. The office tower's north-east corner sits at the origin; the
// office looks north and east, so only {z < -2.4} ∪ {x > 2.7} can ever be seen. The
// south-west quadrant behind the tower is never generated.
//
// Street network: one continuous lattice (u, v) mapped to the ground by a smooth,
// fold-free deformation. Downtown keeps a Chicago-style true grid; across the river
// the grid swings ~15° (a Pudong-style new district) and up north it turns the other
// way, so streets stay connected while districts read as distinct.

export const STREET_Y = -300;
export const VIEW_RADIUS = 9500;
export const NEAR_RADIUS = 950;
export const MID_RADIUS = 3200;

export function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function hash2(a, b, seed = 0) {
    let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ deformation
function rotateAbout(x, z, cx, cz, ang) {
    const c = Math.cos(ang), s = Math.sin(ang), dx = x - cx, dz = z - cz;
    return [cx + dx * c - dz * s, cz + dx * s + dz * c];
}

/** Lattice -> ground. Identity around downtown; rotations fade in by district. */
export function deform(u, v) {
    let x = u, z = v;
    // East bank: Riverside East rotates -15° about its own centre.
    // Weights are kept mutually exclusive and gently ramped so the map never folds.
    const we = smooth(1150, 2400, u) * Math.exp(-((u - 2700) ** 2 + (v + 400) ** 2) / (2 * 4200 ** 2));
    if (we > 0) { const [rx, rz] = rotateAbout(x, z, 2700, -400, -0.22 * we); x = rx; z = rz; }
    // North: the north-branch neighbourhoods rotate +7°.
    const wn = smooth(-2900, -4300, v) * (1 - smooth(300, 1100, u)) * Math.exp(-((u + 300) ** 2 + (v + 4600) ** 2) / (2 * 4200 ** 2));
    if (wn > 0) { const [rx, rz] = rotateAbout(x, z, -300, -4600, 0.12 * wn); x = rx; z = rz; }
    return [x, z];
}

// ------------------------------------------------------------------------ water
// Calder River: flows south past downtown's east edge; the North Branch joins from
// the west; the city meets Lake Calder far to the east (open horizon).
export const RIVER = [
    [1450, -9800, 120], [1250, -6200, 115], [900, -4000, 110], [700, -2800, 105], [640, -1700, 100],
    [760, -800, 100], [1030, 0, 105], [1320, 1300, 110], [1380, 3000, 115], [1700, 5600, 120], [2300, 9800, 130],
];
export const BRANCH = [
    [-9800, -3550, 70], [-6000, -3350, 70], [-3600, -3050, 65], [-1600, -2980, 62], [-200, -2930, 60], [700, -2800, 70],
];
export const lakeShoreX = (z) => 6400 + 700 * Math.sin(z / 2600) + 250 * Math.sin(z / 900 + 1.3);

function polyDist(x, z, pts) {
    let best = Infinity, w = 0, t = 0, seg = 0;
    for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az, aw] = pts[i], [bx, bz, bw] = pts[i + 1];
        const dx = bx - ax, dz = bz - az;
        const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        const px = ax + dx * k, pz = az + dz * k;
        const d = Math.hypot(x - px, z - pz);
        if (d < best) { best = d; w = aw + (bw - aw) * k; t = k; seg = i; }
    }
    return { d: best, w, seg, t };
}

/** Distance (m) to the nearest water edge; negative inside water. */
export function waterEdge(x, z) {
    const r = polyDist(x, z, RIVER), b = polyDist(x, z, BRANCH);
    const lake = lakeShoreX(z) - x;
    return Math.min(r.d - r.w, b.d - b.w, lake);
}
export const isWater = (x, z) => waterEdge(x, z) < 0;
export const visible = (x, z, margin = 0) => z < -2.4 + margin || x > 2.7 - margin;

// ----------------------------------------------------------------- height field
// Skyscraper clusters (peak height above street, metres, and spread).
const CLUSTERS = [
    { x: -350, z: -900, h: 360, r: 1100 },   // Downtown / the Loop
    { x: 2700, z: -450, h: 300, r: 950 },    // Riverside East
    { x: -500, z: -4500, h: 210, r: 1300 },  // North Branch
    { x: 4300, z: -2600, h: 230, r: 900 },   // Harbor Point (residential towers)
    { x: 3300, z: 2600, h: 170, r: 900 },    // Southport
    { x: -3400, z: -1700, h: 130, r: 900 },  // Old West Side
];

export function zoning(x, z) {
    let peak = 0, which = -1;
    CLUSTERS.forEach((c, i) => {
        const v = c.h * Math.exp(-((x - c.x) ** 2 + (z - c.z) ** 2) / (2 * c.r * c.r));
        if (v > peak) { peak = v; which = i; }
    });
    const dist = Math.hypot(x, z);
    const base = 18 + 34 * Math.exp(-dist / 4200);
    return { tall: Math.max(base, peak), cluster: which, density: Math.min(1, (peak + base) / 220) };
}

// ------------------------------------------------------------------- lattice
function lines(start, end, spacing, avenueEvery, anchor) {
    // Generate lattice coordinates outward from an anchor so a street passes exactly
    // there (the office tower's corner streets).
    const out = [];
    for (let dir of [1, -1]) {
        let p = anchor, k = 0;
        while (p > start && p < end) {
            if (!(dir === -1 && k === 0)) out.push({ c: p, avenue: Math.abs(k) % avenueEvery === 0 });
            const s = spacing(p);
            p += dir * s; k += dir;
        }
    }
    out.sort((a, b) => a.c - b.c);
    return out.map((l, i) => ({ ...l, i, w: l.avenue ? 30 : 20 }));
}

const uSpacing = (u) => 105 + 70 * smooth(800, 5200, Math.abs(u + 350)) + (u > 1500 && u < 3600 ? 60 : 0);
const vSpacing = (v) => 84 + 66 * smooth(900, 5200, Math.abs(v + 900)) + (v < -3200 ? 20 : 0);

/** Landmarks: hand-designed silhouettes that give Calder its identity. */
export const LANDMARKS = [
    { id: 'meridian', name: 'Meridian Tower', x: -470, z: -1240, h: 572, kind: 'twist' },
    { id: 'lakeshore', name: 'Lakeshore Trust Center', x: 385, z: -655, h: 486, kind: 'obelisk' },
    { id: 'harbor-twins', name: 'Harbor Twins', x: 1880, z: -330, h: 338, kind: 'twins' },
    { id: 'calder-spire', name: 'Calder Spire', x: 3050, z: -2050, h: 455, kind: 'hyperboloid' },
    { id: 'columbia', name: 'Columbia Building', x: -980, z: -620, h: 262, kind: 'deco' },
    { id: 'confluence', name: 'Confluence Sky Gardens', x: 2380, z: 820, h: 296, kind: 'skyline-bridge' },
    { id: 'pearl', name: 'Pearl River Center', x: 1160, z: -2080, h: 418, kind: 'sail' },
];

// Near neighbours chosen for the view: several rise above the office (300 m) but
// none crowds either window wall.
export const NEIGHBOURS = [
    { x: -310, z: -390, w: 44, d: 44, h: 382, style: 'glass' },
    { x: 560, z: -150, w: 40, d: 52, h: 346, style: 'glass' },
    { x: 290, z: 330, w: 46, d: 40, h: 318, style: 'glass' },
    { x: -720, z: -250, w: 38, d: 38, h: 276, style: 'residential' },
    { x: 120, z: -470, w: 36, d: 34, h: 244, style: 'glass' },
];

export function buildPlan() {
    const R = VIEW_RADIUS;
    // Anchor: streets pass 14 m beyond the tower's north and east faces.
    const uLines = lines(-R - 600, R + 2500, uSpacing, 4, 17);
    const vLines = lines(-R - 2500, R + 600, vSpacing, 5, -16.5);
    const P = (u, v) => deform(u, v);

    const blocks = [];
    const roads = [];
    const crossings = [];
    const isVisiblePt = ([x, z]) => visible(x, z, 30) && Math.hypot(x, z) < R;

    // Blocks: lattice cells inset by half street widths.
    for (let a = 0; a < uLines.length - 1; a++) {
        const U0 = uLines[a], U1 = uLines[a + 1];
        for (let b = 0; b < vLines.length - 1; b++) {
            const V0 = vLines[b], V1 = vLines[b + 1];
            const u0 = U0.c + U0.w / 2, u1 = U1.c - U1.w / 2, v0 = V0.c + V0.w / 2, v1 = V1.c - V1.w / 2;
            const corners = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
            if (!corners.some(isVisiblePt)) continue;
            const cx = (corners[0][0] + corners[2][0]) / 2, cz = (corners[0][1] + corners[2][1]) / 2;
            // The office tower's own block.
            if (u1 <= 17 && v0 >= -16.5 && u1 > -200 && v0 < 200) continue;
            let wet = 0;
            for (const [x, z] of [...corners, [cx, cz]]) if (isWater(x, z)) wet++;
            if (wet === 5) continue;
            blocks.push({
                a, b, corners, cx, cz, u0, u1, v0, v1,
                dist: Math.hypot(cx, cz), wet, edge: waterEdge(cx, cz),
                seed: hash2(a, b, 99),
            });
        }
    }

    // Streets: segments between intersections, plus intersection squares. A segment
    // crossing water survives only on designated bridge avenues.
    const segmentAlong = (fixed, isU, lineList, other) => {
        for (let k = 0; k < other.length - 1; k++) {
            const o0 = other[k].c + other[k].w / 2, o1 = other[k + 1].c - other[k + 1].w / 2;
            const A = isU ? P(fixed.c, o0) : P(o0, fixed.c);
            const B = isU ? P(fixed.c, o1) : P(o1, fixed.c);
            const M = isU ? P(fixed.c, (o0 + o1) / 2) : P((o0 + o1) / 2, fixed.c);
            if (!isVisiblePt(A) && !isVisiblePt(B) && !isVisiblePt(M)) continue;
            const wetA = isWater(...A), wetB = isWater(...B), wetM = isWater(...M);
            roads.push({ a: A, m: M, b: B, w: fixed.w, avenue: fixed.avenue, wet: wetA || wetB || wetM,
                dry: !wetA && !wetB && !wetM, line: (isU ? 'u' : 'v') + fixed.i, k, isU });
        }
    };
    for (const L of uLines) segmentAlong(L, true, uLines, vLines);
    for (const L of vLines) segmentAlong(L, false, vLines, uLines);
    for (const U of uLines) for (const V of vLines) {
        const c = P(U.c, V.c);
        if (!isVisiblePt(c) || isWater(...c)) continue;
        crossings.push({
            corners: [P(U.c - U.w / 2, V.c - V.w / 2), P(U.c + U.w / 2, V.c - V.w / 2), P(U.c + U.w / 2, V.c + V.w / 2), P(U.c - U.w / 2, V.c + V.w / 2)],
            c, avenue: U.avenue || V.avenue,
        });
    }

    // Bridges: wet runs on avenue lines shorter than 700 m become river crossings.
    const bridges = [];
    const byLine = new Map();
    for (const r of roads) { if (!byLine.has(r.line)) byLine.set(r.line, []); byLine.get(r.line).push(r); }
    for (const [line, segs] of byLine) {
        segs.sort((p, q) => p.k - q.k);
        let run = [];
        const flush = () => {
            if (!run.length) return;
            const first = run[0], last = run[run.length - 1];
            const len = Math.hypot(last.b[0] - first.a[0], last.b[1] - first.a[1]);
            const before = segs.find((s) => s.k === first.k - 1), after = segs.find((s) => s.k === last.k + 1);
            const landed = before?.dry && after?.dry;
            const lakeSide = first.a[0] > lakeShoreX(first.a[1]) - 300;
            if (first.avenue && landed && len < 700 && !lakeSide) {
                for (const s of run) s.bridge = true;
                bridges.push({ a: first.a, b: last.b, w: first.w, line, cable: false });
            }
            run = [];
        };
        for (const s of segs) { if (s.wet) run.push(s); else flush(); }
        flush();
    }
    // The bridge nearest the office becomes Calder's cable-stayed landmark.
    bridges.sort((p, q) => Math.hypot(...mid(p)) - Math.hypot(...mid(q)));
    if (bridges[0]) bridges[0].cable = true;
    const keptRoads = roads.filter((r) => r.dry || r.bridge);

    // Riverside expressway along the west bank, elevated, with one interchange.
    const expressway = [];
    for (let z = -9000; z <= 6000; z += 120) {
        const r = polyDist(0, z, RIVER);
        // Walk the centreline at this latitude to find the bank.
        let cx = 0;
        for (let i = 0; i < RIVER.length - 1; i++) {
            const [ax, az, aw] = RIVER[i], [bx, bz, bw] = RIVER[i + 1];
            if ((z - az) * (z - bz) <= 0) { const t = (z - az) / (bz - az); cx = ax + (bx - ax) * t - (aw + (bw - aw) * t) - 70; break; }
        }
        void r;
        if (z > -2800 && z < -2700) continue; // crosses the branch on a viaduct (kept continuous)
        expressway.push([cx, z]);
    }

    // Elevated metro: follows an avenue east from downtown across the river.
    const metroLine = vLines.reduce((best, L) => (L.avenue && Math.abs(L.c + 1250) < Math.abs(best.c + 1250) ? L : best), vLines[0]);
    const metro = [];
    for (let u = -4200; u <= 6000; u += 60) {
        const p = P(u, metroLine.c + 18);
        if (lakeShoreX(p[1]) - p[0] < 200) break;
        metro.push(p);
    }
    // Commuter rail on the east bank, at grade.
    const rail = [];
    for (let z = -9000; z <= 7000; z += 100) {
        let cx = 0;
        for (let i = 0; i < RIVER.length - 1; i++) {
            const [ax, az, aw] = RIVER[i], [bx, bz, bw] = RIVER[i + 1];
            if ((z - az) * (z - bz) <= 0) { const t = (z - az) / (bz - az); cx = ax + (bx - ax) * t + (aw + (bw - aw) * t) + 55; break; }
        }
        rail.push([cx, z]);
    }

    return { uLines, vLines, blocks, roads: keptRoads, crossings, bridges, expressway, metro, metroLine, rail };
}

function mid(b) { return [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2]; }

/** River centreline sampled for boats (east-side channel), y at water level. */
export function riverPath(offset = 0) {
    const pts = [];
    for (let i = 0; i < RIVER.length - 1; i++) {
        const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1];
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 150);
        for (let k = 0; k < n; k++) {
            const t = k / n;
            const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
            pts.push([ax + dx * t + (-dz / L) * offset, az + dz * t + (dx / L) * offset]);
        }
    }
    return pts;
}
