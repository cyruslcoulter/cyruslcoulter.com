// Raw geometry writer for the city. Buildings write flat-shaded triangles into
// buckets keyed by (tier, sector, material) so each bucket becomes one draw call that
// can be frustum-culled as a unit. No three.js objects are created per building.

export const STYLE = {
    ROOF: 0, CURTAIN: 1, GLASS: 2, MASONRY: 3, RESIDENTIAL: 4, RIBBON: 5, MECH: 6, SOLID: 7,
    LOBBY: 8, CONSTRUCTION: 9, GREEN_ROOF: 10, GARAGE: 11, CROWN: 12,
    LANDMARK_CROWN: 13,   // a landmark's lit crown: follows the lighting calendar
};
export const PROFILE = { OFFICE: 0, RESIDENTIAL: 1, NONE: 2, HOTEL: 3 };

// Facade attribute layout (per vertex). Normals are not stored: city materials are
// flat shaded and derive them from screen-space derivatives.
//  position  float32 x3
//  aF  float32 x4  (u along facade in metres, style, seed, lighting profile)
//  aP  float16 x4  (floor height, bay width, glass type, reflectivity)
//  aC  uint8n  x4  (tint rgb, unused)
// Indexed: walls share four vertices per quad.
class Grow {
    constructor(Type, n = 4096) { this.Type = Type; this.a = new Type(n); this.n = 0; }
    reserve(k) {
        if (this.n + k <= this.a.length) return;
        let len = this.a.length * 2;
        while (len < this.n + k) len *= 2;
        const b = new this.Type(len);
        b.set(this.a.subarray(0, this.n));
        this.a = b;
    }
    push4(x, y, z, w) { this.reserve(4); const a = this.a, n = this.n; a[n] = x; a[n + 1] = y; a[n + 2] = z; a[n + 3] = w; this.n += 4; }
    push3(x, y, z) { this.reserve(3); const a = this.a, n = this.n; a[n] = x; a[n + 1] = y; a[n + 2] = z; this.n += 3; }
    view() { return this.a.subarray(0, this.n); }
}

export class Bucket {
    constructor(withFacade = true) {
        this.withFacade = withFacade;
        this.pos = new Grow(Float32Array);
        this.f = withFacade ? new Grow(Float32Array) : null;
        this.p = withFacade ? new Grow(Float32Array) : null;
        this.c = new Grow(Uint8Array);
        this.idx = new Grow(Uint32Array);
    }
    get count() { return this.pos.n / 3; }
    get triangles() { return this.idx.n / 3; }
}

export class CityWriter {
    constructor(sectorOf) {
        this.buckets = new Map();
        this.sectorOf = sectorOf;
        this.cur = null;
        this.attr = { u: 0, style: 1, seed: 0, profile: 0, floorH: 3.8, bayW: 1.5, glass: 0, base: 0, color: [0.5, 0.5, 0.5], refl: 0.5 };
    }

    /** Select the bucket for the building being written. */
    begin(tier, x, z, material = 'facade') {
        const key = tier + ':' + this.sectorOf(x, z) + ':' + material;
        if (!this.buckets.has(key)) this.buckets.set(key, new Bucket(material === 'facade'));
        this.cur = this.buckets.get(key);
        return this;
    }

    set(attrs) { Object.assign(this.attr, attrs); return this; }

    vert(x, y, z, u, shade = 1) {
        const b = this.cur, a = this.attr;
        const i = b.count;
        b.pos.push3(x, y, z);
        if (b.withFacade) {
            b.f.push4(u, a.style, a.seed, a.profile);
            b.p.push4(a.floorH, a.bayW, a.glass, a.refl);
        }
        const c = shade === 1 ? a.color : a.color.map((v) => v * shade);
        b.c.push4(Math.min(255, c[0] * 255) | 0, Math.min(255, c[1] * 255) | 0, Math.min(255, c[2] * 255) | 0, Math.min(255, a.refl * 255) | 0);
        return i;
    }

    tri(i, j, k) { const b = this.cur; b.idx.reserve(3); b.idx.push3(i, j, k); }

    /** Vertical (or leaning) wall quad from (x0,z0)->(x1,z1); faces outward for rectPoly winding. */
    wall(x0, z0, x1, z1, y0, y1, u0 = 0, topX0, topZ0, topX1, topZ1) {
        const tx0 = topX0 ?? x0, tz0 = topZ0 ?? z0, tx1 = topX1 ?? x1, tz1 = topZ1 ?? z1;
        const L = Math.hypot(x1 - x0, z1 - z0) || 1;
        const u1 = u0 + L;
        // aoBase darkens the foot of the wall (contact shadow where it meets a roof deck).
        const ao = this.attr.aoBase ?? 1;
        const a = this.vert(x0, y0, z0, u0, ao), b = this.vert(x1, y0, z1, u1, ao), c = this.vert(tx1, y1, tz1, u1), d = this.vert(tx0, y1, tz0, u0);
        this.tri(a, b, c);
        this.tri(a, c, d);
        return u1;
    }

    /** Horizontal convex polygon (rectPoly winding) facing up or down. */
    cap(poly, y, up = true) {
        const first = this.cur.count;
        for (const p of poly) this.vert(p[0], y, p[1], p[0]);
        for (let i = 1; i < poly.length - 1; i++) {
            if (up) this.tri(first, first + i, first + i + 1);
            else this.tri(first, first + i + 1, first + i);
        }
    }

    /** Extruded convex polygon (winding as rectPoly: walls face outward). topPoly allows taper. */
    prism(poly, y0, y1, { top = true, topPoly = null, wallStyle, roofStyle = STYLE.ROOF, bottom = false } = {}) {
        let u = 0;
        const tp = topPoly || poly;
        if (wallStyle !== undefined) this.attr.style = wallStyle;
        for (let i = 0; i < poly.length; i++) {
            const j = (i + 1) % poly.length;
            u = this.wall(poly[i][0], poly[i][1], poly[j][0], poly[j][1], y0, y1, u, tp[i][0], tp[i][1], tp[j][0], tp[j][1]);
        }
        if (top) {
            const s = this.attr.style;
            this.attr.style = roofStyle;
            this.cap(tp, y1);
            this.attr.style = s;
        }
        if (bottom) this.cap(poly, y0, false);
        return u;
    }

    /**
     * Roof parapet: the facade continues h metres above the deck, returns inward as an
     * inner face (t thick) and is capped by a coping ring in the current detail colour.
     * Caller selects the facade bucket; the coping goes to `copingBucket`.
     */
    parapet(poly, y, h, t, setCoping) {
        const inner = offsetPoly(poly, t);
        if (!inner) return;
        const ao = this.attr.aoBase;
        this.attr.aoBase = 1;
        this.prism(poly, y, y + h, { top: false });
        this.attr.aoBase = 0.45;
        this.prism(inner.slice().reverse(), y, y + h, { top: false });
        this.attr.aoBase = ao;
        setCoping?.();
        const yt = y + h;
        for (let i = 0; i < poly.length; i++) {
            const j = (i + 1) % poly.length;
            const a = this.vert(poly[i][0], yt, poly[i][1], 0), b = this.vert(poly[j][0], yt, poly[j][1], 0);
            const c = this.vert(inner[j][0], yt, inner[j][1], 0), d = this.vert(inner[i][0], yt, inner[i][1], 0);
            this.tri(a, b, c);
            this.tri(a, c, d);
        }
    }

    /** Tilted rectangular plate (solar panel): centre, half size, yaw, tilt about its long axis. */
    plate(cx, cz, y, hw, hd, yaw, tilt, thick = 0.06) {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        const rise = Math.sin(tilt) * hd * 2, run = Math.cos(tilt) * hd;
        const P = (lx, lz, ly) => [cx + lx * c - lz * s, y + ly, cz + lx * s + lz * c];
        const q = [P(-hw, -run, 0), P(-hw, run, rise), P(hw, run, rise), P(hw, -run, 0)];
        const vs = q.map((p) => this.vert(p[0], p[1] + thick, p[2], 0));
        this.tri(vs[0], vs[1], vs[2]);
        this.tri(vs[0], vs[2], vs[3]);
        this.tri(vs[0], vs[2], vs[1]);
        this.tri(vs[0], vs[3], vs[2]);
        // Back legs so the plate does not float.
        const back = [P(-hw, run, 0), P(hw, run, 0)];
        const l0 = this.vert(...back[0], 0), l1 = this.vert(back[1][0], back[1][1], back[1][2], 0);
        const t0 = this.vert(q[1][0], q[1][1], q[1][2], 0), t1 = this.vert(q[2][0], q[2][1], q[2][2], 0);
        this.tri(l0, t1, t0);
        this.tri(l0, l1, t1);
        this.tri(l0, t0, t1);
        this.tri(l0, t1, l1);
    }

    /** Box from centre, half extents and yaw. */
    box(cx, cz, hw, hd, y0, y1, yaw = 0, opts) {
        return this.prism(rectPoly(cx, cz, hw, hd, yaw), y0, y1, opts);
    }
}

/** Rectangle polygon, counter-clockwise on a north-up map (the winding prism() expects). */
export function rectPoly(cx, cz, hw, hd, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return [[-hw, -hd], [-hw, hd], [hw, hd], [hw, -hd]].map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]);
}

/** Rounded/chamfered/elliptic footprints, same winding as rectPoly. */
export function shapePoly(kind, cx, cz, hw, hd, yaw = 0, k = 0.2) {
    const pts = [];
    if (kind === 'ellipse' || kind === 'round') {
        const n = 24;
        for (let i = 0; i < n; i++) { const a = -(i / n) * Math.PI * 2; pts.push([Math.cos(a) * hw, Math.sin(a) * hd]); }
    } else if (kind === 'chamfer') {
        const cw = hw * k, cd = hd * k;
        pts.push([-hw, -hd + cd], [-hw, hd - cd], [-hw + cw, hd], [hw - cw, hd], [hw, hd - cd], [hw, -hd + cd], [hw - cw, -hd], [-hw + cw, -hd]);
    } else if (kind === 'rounded') {
        const r = Math.min(hw, hd) * k, seg = 4;
        const corners = [[-hw + r, -hd + r, 1.5 * Math.PI], [-hw + r, hd - r, Math.PI], [hw - r, hd - r, Math.PI / 2], [hw - r, -hd + r, 0]];
        for (const [x, z, a0] of corners) for (let i = 0; i <= seg; i++) {
            const a = a0 - (i / seg) * (Math.PI / 2);
            pts.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
        }
    } else if (kind === 'triangle') {
        // Rounded triangle (Reuleaux-like), used by the twisting landmark.
        const n = 30;
        for (let i = 0; i < n; i++) {
            const a = -(i / n) * Math.PI * 2;
            const rr = 1 - 0.16 * Math.cos(3 * a);
            pts.push([Math.cos(a) * hw * rr, Math.sin(a) * hd * rr]);
        }
    } else return rectPoly(cx, cz, hw, hd, yaw);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return pts.map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]);
}

/** Inset a convex polygon by d (inward offset of every edge). Null if it collapses. */
export function offsetPoly(poly, d) {
    const n = poly.length;
    let cx = 0, cz = 0;
    for (const p of poly) { cx += p[0]; cz += p[1]; }
    cx /= n; cz /= n;
    const lines = [];
    for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        let nx = -(b[1] - a[1]), nz = b[0] - a[0];
        const L = Math.hypot(nx, nz) || 1;
        nx /= L; nz /= L;
        // Point the normal inward (toward the centroid).
        if ((cx - a[0]) * nx + (cz - a[1]) * nz < 0) { nx = -nx; nz = -nz; }
        lines.push([a[0] + nx * d, a[1] + nz * d, b[0] - a[0], b[1] - a[1]]);
    }
    const out = [];
    for (let i = 0; i < n; i++) {
        const [x1, z1, dx1, dz1] = lines[(i - 1 + n) % n], [x2, z2, dx2, dz2] = lines[i];
        const den = dx1 * dz2 - dz1 * dx2;
        if (Math.abs(den) < 1e-9) { out.push([x2, z2]); continue; }
        const t = ((x2 - x1) * dz2 - (z2 - z1) * dx2) / den;
        out.push([x1 + dx1 * t, z1 + dz1 * t]);
    }
    // Collapsed or flipped: every inset vertex must stay inside the original.
    for (const p of out) if (!insideConvex(poly, p[0], p[1])) return null;
    return out;
}

export function insideConvex(poly, x, z) {
    let sign = 0;
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const c = (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
        if (Math.abs(c) < 1e-9) continue;
        if (!sign) sign = Math.sign(c);
        else if (Math.sign(c) !== sign) return false;
    }
    return true;
}

export function scalePoly(poly, k, cx, cz) {
    return poly.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
}
