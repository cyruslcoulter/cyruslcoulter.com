import * as THREE from 'three';
import { StaticBuilder } from './builder.js';

/**
 * Lived-in layer for both offices: floating walnut shelves styled the way interior
 * stylists do it (odd-numbered groups, books both upright and stacked, a plant or
 * ceramic per group, a third to a half of each shelf left open), a reading chair,
 * a lounge facing the studio TV, and plants.
 *
 * Every prop is a Poly Haven CC0 photoscan (tools/decor.py): the scan's own base
 * colour, roughness and normal maps, KTX2-compressed (tools/pack_decor.mjs). Models
 * face +z and stand on their origin (footprint centre, base at y = 0).
 */

const face = (dx, dz) => Math.atan2(dx, dz);
const SHELF = { depth: 0.24, thick: 0.04 };
// Book meshes: thickness on x, height on y, spine at one end of z. BOOK_TURN puts the
// spine on local +z, the side that faces into the room once a shelf turns the group.
const BOOK_TURN = 0;

export class DecorKit {
    constructor(assets) {
        this.assets = assets;
        this.models = new Map();
        this.pending = new Map();
        this.shared = null;
    }

    /** Both rooms share one kit: a model requested twice is fetched once. */
    async load(names, next) {
        this.assets.ktx2();
        for (const name of names) if (!this.pending.has(name)) this.pending.set(name, this.fetch(name));
        for (const name of names) {
            await this.pending.get(name);
            await next?.();
        }
    }

    async fetch(name) {
        {
            const root = await this.assets.model('decor_' + name);
            root.traverse((o) => {
                if (!o.isMesh) return;
                for (const mat of [o.material].flat()) {
                    this.assets.track(mat);
                    for (const v of Object.values(mat)) if (v?.isTexture) {
                        v.anisotropy = this.assets.anisotropy;
                        this.assets.track(v);
                    }
                    // Leaves are alpha-tested cards: no blending, both sides lit.
                    if (mat.alphaTest > 0) mat.side = THREE.DoubleSide;
                    // Frame and clock glazing: the scans' opacity maps do not survive the
                    // glTF import, so give them clear float glass with a faint reflection.
                    if (/_glass$/.test(mat.name)) {
                        mat.map = null;
                        mat.color.set(0xffffff);
                        mat.transparent = true;
                        mat.opacity = 0.06;
                        mat.roughness = 0.04;
                        mat.metalness = 0;
                        mat.roughnessMap = mat.metalnessMap = null;
                        mat.depthWrite = false;
                        o.castShadow = false;
                        o.renderOrder = 2;
                    }
                }
            });
            if (name === 'frame_art') root.traverse((o) => {
                if (o.isMesh && /_artwork$/.test(o.material.name)) o.material.map = this.track(artPrint());
            });
            this.models.set(name, root);
        }
    }

    track(tex) {
        tex.anisotropy = this.assets.anisotropy;
        return this.assets.track(tex);
    }

    /** Fresh instance (geometry and materials are shared with the template). */
    get(name, parent, [x, y, z], yaw = 0) {
        const src = this.models.get(name);
        if (!src) throw new Error('decor: ' + name + ' not loaded');
        const o = src.clone(true);
        o.name = 'Decor:' + name;
        // Planter, soil and glaze slots take the room's own engine materials.
        o.traverse((c) => { if (c.isMesh && this.shared?.[c.material.name]) c.material = this.shared[c.material.name]; });
        o.position.set(x, y, z);
        o.rotation.y = yaw;
        parent.add(o);
        return o;
    }

    /** The individual books of the atlas set, by name, with their footprint. */
    books() {
        const out = [];
        const root = this.models.get('books');
        root.updateMatrixWorld(true);
        root.traverse((o) => {
            if (!o.isMesh) return;
            // Quantized meshes carry their scale on the node: measure in model space.
            const b = new THREE.Box3().setFromObject(o);
            out.push({ name: o.name, mesh: o, thick: b.max.x - b.min.x, depth: b.max.z - b.min.z, height: b.max.y - b.min.y });
        });
        return out;
    }

    materials() {
        const mats = new Set();
        for (const root of this.models.values()) root.traverse((o) => { if (o.isMesh) [o.material].flat().forEach((m) => mats.add(m)); });
        return [...mats];
    }
}

/**
 * Original print for the studio frame (the scan ships a branded sample): a
 * mid-century abstract on warm cotton paper, in the room's navy, terracotta,
 * ochre and sage. Drawn at the print's 594 x 841 mm aspect; the frame's UVs map the
 * full image onto the print, glTF-style (no vertical flip).
 */
function artPrint() {
    const W = 1024, H = 1450, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#ebe4d6';
    g.fillRect(0, 0, W, H);
    const m = 150, iw = W - 2 * m, ih = H - 2 * m - 90;
    g.save();
    g.beginPath(); g.rect(m, m, iw, ih); g.clip();
    g.fillStyle = '#e3d8c4'; g.fillRect(m, m, iw, ih);
    const cx = m + iw / 2;
    // Sun, arch and hills, overlapping like cut paper.
    g.fillStyle = '#c4673f'; g.beginPath(); g.arc(cx + 120, m + 360, 230, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1f2b45';
    g.beginPath(); g.moveTo(m + 70, m + ih); g.lineTo(m + 70, m + 520); g.arc(m + 290, m + 520, 220, Math.PI, 0); g.lineTo(m + 510, m + ih); g.fill();
    g.fillStyle = '#d6a347'; g.beginPath(); g.arc(m + 600, m + ih - 230, 120, Math.PI, 0); g.fill();
    g.fillStyle = '#8e9a7c';
    g.beginPath(); g.moveTo(m, m + ih); g.quadraticCurveTo(m + iw * 0.45, m + ih - 330, m + iw, m + ih - 120); g.lineTo(m + iw, m + ih); g.fill();
    g.strokeStyle = '#2a2622'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(m + 40, m + 210); g.lineTo(m + iw - 40, m + 210); g.stroke();
    g.restore();
    // Cotton-paper tooth: fine speckle and a faint blotch.
    const img = g.getImageData(0, 0, W, H), d = img.data;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < d.length; i += 4) {
        const n = (rnd() - 0.5) * 9;
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#4a443c'; g.font = '22px Georgia, serif'; g.textAlign = 'center';
    g.fillText('Afternoon, Calder Heights', W / 2, H - m + 20);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.generateMipmaps = true;
    return tex;
}

/**
 * A wall shelf in a local frame: `along` runs the shelf length, `out` is distance from
 * the wall. place(along, out, yaw) returns world coordinates on the shelf top.
 */
function wallShelf(builder, mat, { wall, axis, from, to, y, inward }) {
    // wall: the wall plane coordinate; axis: 'z' (shelf runs along z) or 'x'.
    const d = SHELF.depth * inward;
    const [a0, a1] = [Math.min(from, to), Math.max(from, to)];
    const w0 = Math.min(wall, wall + d), w1 = Math.max(wall, wall + d);
    if (axis === 'z') builder.box([w0, y - SHELF.thick, a0], [w1, y, a1], mat, { radius: 0.003, grainAxis: 2 });
    else builder.box([a0, y - SHELF.thick, w0], [a1, y, w1], mat, { radius: 0.003, grainAxis: 0 });
    const outward = axis === 'z' ? face(inward, 0) : face(0, inward);
    return {
        at(along, out = SHELF.depth / 2) {
            const a = from + (to > from ? along : -along), w = wall + out * inward;
            return axis === 'z' ? [w, y, a] : [a, y, w];
        },
        facing: outward,
        dir: to > from ? 1 : -1,
        axis,
    };
}

/** A run of upright books starting `start` along the shelf; returns the end position. */
function bookRow(parent, shelf, list, start, gap = 0.002) {
    let s = start;
    for (const b of list) {
        // Spines sit 12 mm back from the shelf's front edge.
        const [x, y, z] = shelf.at(s + b.thick / 2, SHELF.depth - 0.012 - b.depth / 2);
        const mesh = b.mesh.clone();
        mesh.rotation.y = BOOK_TURN;
        const book = new THREE.Group();
        book.add(mesh);
        book.position.set(x, y, z);
        book.rotation.y = shelf.facing;
        parent.add(book);
        s += b.thick + gap;
    }
    return s;
}

/** Books lying flat, spines out; returns the stack height. */
function bookStack(parent, shelf, list, along, out = SHELF.depth / 2) {
    let h = 0;
    list.forEach((b, i) => {
        const [x, y, z] = shelf.at(along, out);
        const book = new THREE.Group();
        const mesh = b.mesh.clone();
        mesh.rotation.set(0, BOOK_TURN, 0);
        const lay = new THREE.Group();
        lay.add(mesh);
        lay.rotation.z = Math.PI / 2;           // cover up, spine still facing out
        lay.position.set(b.height / 2, b.thick / 2, 0);
        book.add(lay);
        book.position.set(x, y + h, z);
        book.rotation.y = shelf.facing + (i % 2 ? 0.05 : -0.035) * (i + 1);
        parent.add(book);
        h += b.thick;
    });
    return h;
}

// --------------------------------------------------------------------- Office 1
export const OFFICE_DECOR = ['books', 'vase_round', 'vase_tall', 'vase_jug', 'shell', 'camera', 'succulent', 'fern',
    'frame_photo', 'clock', 'lounge_chair', 'side_table', 'plant_tall', 'plant_low'];

export function furnishOffice(kit, m, colliders) {
    kit.shared = { planter: m.planter, ceramic: m.ceramic, mulch: m.mulch };
    const group = new THREE.Group();
    group.name = 'Decor';
    const b = new StaticBuilder('Decor shelves');
    const books = kit.books();
    const pick = (...names) => names.map((n) => books.find((x) => x.name === 'book_' + n)).filter(Boolean);

    // Two staggered floating shelves on the walnut wall above the desk's wall end.
    const wall = -2.7;
    const lower = wallShelf(b, m.walnutDesk, { wall, axis: 'z', from: -1.95, to: -0.55, y: 1.4, inward: 1 });
    const upper = wallShelf(b, m.walnutDesk, { wall, axis: 'z', from: -2.05, to: -0.85, y: 1.84, inward: 1 });

    let s = bookRow(group, lower, pick('85h', '51h', '08h', '87h', '36h', '24h', '02h'), 0.03);
    kit.get('vase_round', group, lower.at(s + 0.16), lower.facing + 0.4);
    const h = bookStack(group, lower, pick('65h', '68h', '48h'), 0.79);
    kit.get('shell', group, (([x, y, z]) => [x, y + h, z])(lower.at(0.79)), lower.facing - 0.5);
    kit.get('camera', group, lower.at(1.07, 0.13), lower.facing - 0.25);
    kit.get('succulent', group, lower.at(1.29), 0.6);

    kit.get('vase_tall', group, upper.at(0.09), 0);
    s = bookRow(group, upper, pick('80h', '49h', '06h', '41h', '35h'), 0.2);
    kit.get('frame_photo', group, upper.at(s + 0.17, 0.12), upper.facing + Math.PI - 0.22);
    kit.get('fern', group, upper.at(1.0), 1.1);

    // Station clock over the entrance, centred on the door.
    kit.get('clock', group, [-1.9, 2.52, 2.4 - 0.025], Math.PI);

    // Reading corner on the east glazing: lounge chair angled toward the room and TV,
    // a side table at its arm with a jug and a couple of books, a plant behind.
    kit.get('lounge_chair', group, [1.92, 0, 0.62], face(-0.92, -0.38));
    colliders.circles.push({ x: 1.92, z: 0.62, r: 0.55 });
    kit.get('side_table', group, [2.36, 0, -0.32], face(-1, 0));
    colliders.boxes.push({ minX: 2.1, maxX: 2.62, minZ: -0.6, maxZ: -0.04 });
    const top = 0.551;
    kit.get('vase_jug', group, [2.42, top, -0.44], 0.7);
    const shelfTop = { at: () => [2.3, top, -0.2], facing: face(-1, 0), dir: 1, axis: 'z' };
    bookStack(group, shelfTop, pick('33s', '57s'), 0);
    kit.get('plant_tall', group, [2.38, 0, 1.42], 2.2);
    colliders.circles.push({ x: 2.38, z: 1.42, r: 0.3 });

    // Arrowhead vine at the north glass, between the desk and the bird of paradise.
    kit.get('plant_low', group, [0.55, 0, -2.05], 0.4);
    colliders.circles.push({ x: 0.55, z: -2.05, r: 0.36 });

    group.add(b.build());
    return group;
}
// --------------------------------------------------------------------- Office 2
export const STUDIO_DECOR = ['books', 'armchair', 'coffee_table', 'chess', 'credenza', 'console', 'cassette', 'vase_wide',
    'vase_jug', 'vase_round', 'elephant', 'calathea', 'frame_art', 'frame_photo', 'succulent', 'clock', 'money_tree',
    'plant_tall', 'plant_low'];

export function furnishStudio(kit, m, colliders) {
    kit.shared = { planter: m.planter, ceramic: m.ceramic, mulch: m.mulch };
    const group = new THREE.Group();
    group.name = 'Studio decor';
    const b = new StaticBuilder('Studio decor shelves');
    const books = kit.books();
    const pick = (...names) => names.map((n) => books.find((x) => x.name === 'book_' + n)).filter(Boolean);
    const east = -4.5;   // inside face of the east wall (hall door at z 0 to 1.2)

    // Lounge facing the TV (west wall, centred z 1.85): two leather armchairs angled
    // in a little, low coffee table with a chess set mid-game, on its own rug.
    b.box([-8.25, 0.0008, 0.62], [-5.55, 0.012, 2.5], m.rug, { radius: 0.004 });
    for (const [z, tz] of [[1.2, 0.22], [2.5, -0.22]]) {
        kit.get('armchair', group, [-6.15, 0.012, z], face(-1, tz));
        colliders.circles.push({ x: -6.15, z, r: 0.48 });
    }
    kit.get('coffee_table', group, [-7.3, 0.012, 1.85], 0);
    colliders.boxes.push({ minX: -7.62, maxX: -6.98, minZ: 1.23, maxZ: 2.47 });
    kit.get('chess', group, [-7.3, 0.402, 1.7], 0.3);

    // Credenza on the east wall with a framed print centred above it.
    const cz = 2.95, ctop = 0.68;
    kit.get('credenza', group, [east - 0.262, 0, cz], face(-1, 0));
    colliders.boxes.push({ minX: east - 0.54, maxX: east, minZ: cz - 1.23, maxZ: cz + 1.23 });
    kit.get('frame_art', group, [east - 0.009, 1.03, cz], face(-1, 0));
    const top = { at: (a, out = 0.26) => [east - out, ctop, cz - 1.22 + a], facing: face(-1, 0), dir: 1, axis: 'z' };
    kit.get('calathea', group, top.at(0.3), 0.4);
    kit.get('vase_jug', group, top.at(0.66, 0.3), 0.3);
    kit.get('vase_round', group, top.at(0.9, 0.3), 1.7);
    const sh = bookStack(group, top, pick('03h', '44h', '25s'), 1.7);
    kit.get('elephant', group, (([x, y, z]) => [x, y + sh, z])(top.at(1.7)), face(-1, 0.6));
    kit.get('console', group, top.at(2.12, 0.27), face(-1, 0));

    // Two floating shelves between the north-east corner and the hall door.
    const lower = wallShelf(b, m.walnutDesk, { wall: east, axis: 'z', from: -1.75, to: -0.25, y: 1.36, inward: -1 });
    const upper = wallShelf(b, m.walnutDesk, { wall: east, axis: 'z', from: -1.55, to: -0.45, y: 1.8, inward: -1 });
    let s = bookRow(group, lower, pick('04s', '09s', '31s', '56s', '58s', '61s', '78s'), 0.04);
    kit.get('cassette', group, lower.at(s + 0.16, 0.14), lower.facing - 0.3);
    kit.get('succulent', group, lower.at(1.3), 2.1);
    kit.get('vase_wide', group, upper.at(0.14), 0);
    s = bookRow(group, upper, pick('86s', '67s', '66h', '68h'), 0.32);
    kit.get('frame_photo', group, upper.at(s + 0.18, 0.12), upper.facing + Math.PI + 0.25);

    // Clock over the hall door.
    kit.get('clock', group, [east - 0.025, 2.5, 0.6], face(-1, 0));

    // Plants: money tree in the south-east corner, arrowhead vine in the north-east
    // corner under the shelves, and a tall plant by the hall door.
    kit.get('money_tree', group, [-4.82, 0, 4.5], 0.8);
    colliders.circles.push({ x: -4.82, z: 4.5, r: 0.3 });
    kit.get('plant_low', group, [-4.88, 0, -2.04], 2.6);
    colliders.circles.push({ x: -4.88, z: -2.04, r: 0.36 });
    kit.get('plant_tall', group, [-4.8, 0, 1.43], -0.6);
    colliders.circles.push({ x: -4.8, z: 1.43, r: 0.27 });

    group.add(b.build());
    // The studio lights its materials from its own probe: give it private copies
    // (textures stay shared) so Office 1's decor keeps the office probe.
    const copies = new Map();
    group.traverse((o) => {
        if (!o.isMesh || Object.values(m).includes(o.material)) return;
        if (!copies.has(o.material)) copies.set(o.material, o.material.clone());
        o.material = copies.get(o.material);
    });
    group.userData.materials = [...copies.values()];
    return group;
}
