// Raw geometry writer for the city. Buildings write flat-shaded triangles into
// buckets keyed by (tier, sector, material) so each bucket becomes one draw call that
// can be frustum-culled as a unit. No three.js objects are created per building.

export const STYLE = {
    ROOF: 0, CURTAIN: 1, GLASS: 2, MASONRY: 3, RESIDENTIAL: 4, RIBBON: 5, MECH: 6, SOLID: 7,
    LOBBY: 8, CONSTRUCTION: 9, GREEN_ROOF: 10, GARAGE: 11, CROWN: 12,
};
export const PROFILE = { OFFICE: 0, RESIDENTIAL: 1, NONE: 2, HOTEL: 3 };

// Facade attribute layout (per vertex):
//  aF  = (u along facade in metres, style, seed, lighting profile)
//  aP  = (floor height, bay width, glass type, base height above street)
//  aC  = (wall/glass tint rgb, reflectivity)
export class Bucket {
    constructor(withFacade = true) {
        this.withFacade = withFacade;
        this.pos = []; this.nrm = []; this.f = []; this.p = []; this.c = [];
    }
    get count() { return this.pos.length / 3; }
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

    vert(x, y, z, nx, ny, nz, u) {
        const b = this.cur, a = this.attr;
        b.pos.push(x, y, z);
        b.nrm.push(nx, ny, nz);
        if (b.withFacade) {
            b.f.push(u, a.style, a.seed, a.profile);
            b.p.push(a.floorH, a.bayW, a.glass, a.base);
            b.c.push(a.color[0], a.color[1], a.color[2], a.refl);
        } else {
            b.c.push(a.color[0], a.color[1], a.color[2], a.refl);
        }
    }

    tri(a, b, c, n, ua = 0, ub = 0, uc = 0) {
        this.vert(a[0], a[1], a[2], n[0], n[1], n[2], ua);
        this.vert(b[0], b[1], b[2], n[0], n[1], n[2], ub);
        this.vert(c[0], c[1], c[2], n[0], n[1], n[2], uc);
    }

    /** Vertical wall quad from (x0,z0)->(x1,z1), outward normal on the right-hand side. */
    wall(x0, z0, x1, z1, y0, y1, u0 = 0, topX0, topZ0, topX1, topZ1) {
        const tx0 = topX0 ?? x0, tz0 = topZ0 ?? z0, tx1 = topX1 ?? x1, tz1 = topZ1 ?? z1;
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1;
        // Normal from the bottom edge; tapered walls lean, so include the slope.
        const e1 = [dx, 0, dz], e2 = [tx0 - x0, y1 - y0, tz0 - z0];
        let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const nl = Math.hypot(...n) || 1;
        n = n.map((v) => v / nl);
        const u1 = u0 + L;
        const A = [x0, y0, z0], B = [x1, y0, z1], C = [tx1, y1, tz1], D = [tx0, y1, tz0];
        this.tri(A, B, C, n, u0, u1, u1);
        this.tri(A, C, D, n, u0, u1, u0);
        return u1;
    }

    /** Horizontal convex polygon (rectPoly winding) facing up or down. */
    cap(poly, y, up = true) {
        const n = up ? [0, 1, 0] : [0, -1, 0];
        for (let i = 1; i < poly.length - 1; i++) {
            const a = [poly[0][0], y, poly[0][1]], b = [poly[i][0], y, poly[i][1]], c = [poly[i + 1][0], y, poly[i + 1][1]];
            if (up) this.tri(a, b, c, n, poly[0][0], poly[i][0], poly[i + 1][0]);
            else this.tri(a, c, b, n, poly[0][0], poly[i + 1][0], poly[i][0]);
        }
    }

    /**
     * Extruded convex polygon (winding as rectPoly: walls face outward). topPoly allows taper. Returns perimeter length.
     */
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

    /** Axis-free box from centre, half extents and yaw. */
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

export function scalePoly(poly, k, cx, cz) {
    return poly.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
}
