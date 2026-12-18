import { SLAT } from "../config.js";
import * as THREE from 'three';
import { ROOM, GLAZING, WALNUT, CONCEALED_DOOR, ENTRANCE, DISPLAY, RUG } from '../config.js';
import { StaticBuilder, planeWithHoles, rect } from './builder.js';
import { boxUV } from '../engine/assets.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const { minX, maxX, minZ, maxZ, height: H } = ROOM;
const COVE = 0.16;          // perimeter cove slot width along the solid walls
const COVE_DEPTH = 0.16;    // slot recess above the soffit

// Deterministic pseudo-random so the room is identical on every visit.
function mulberry(seed) {
    return () => {
        seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Builds the room shell. Returns { group, colliders, anchors, concealedDoor,
 * entranceDoor } where anchors are named positions used by lighting/furnishing.
 */
export function buildArchitecture(m, hardware) {
    const rand = mulberry(1977);
    const group = new THREE.Group();
    group.name = 'Architecture';
    const sb = new StaticBuilder('Shell');
    const anchors = {};

    // ---------------------------------------------------------------- floor
    const floorGeo = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, 1, 1);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
    boxUV(floorGeo, { offset: [0.37, 0.81] });
    const floor = new THREE.Mesh(floorGeo, m.floor);
    floor.name = 'Floor';
    floor.receiveShadow = true;
    group.add(floor);
    // Saw-cut control joints (4 mm) on a ~2.7 m grid, as a contractor would lay them.
    for (const x of [0.0]) sb.box([x - 0.002, 0.0002, minZ], [x + 0.002, 0.0008, maxZ], m.reveal, { castShadow: false });
    for (const z of [0.0]) sb.box([minX, 0.0002, z - 0.002], [maxX, 0.0008, z + 0.002], m.reveal, { castShadow: false });

    // ---------------------------------------------------------- walnut wall (W)
    const wx = minX + WALNUT.thickness;   // finished face of the panels
    anchors.walnutFace = wx;
    // Dark backing visible in the reveals and the base shadow gap.
    // (split around the concealed door so the opening is clear when the leaf swings in)
    {
        const dz0 = CONCEALED_DOOR.hingeZ, dz1 = dz0 + CONCEALED_DOOR.width;
        sb.box([minX - 0.02, 0, minZ], [minX + 0.002, H + COVE_DEPTH, dz0], m.reveal, { castShadow: false });
        sb.box([minX - 0.02, 0, dz1], [minX + 0.002, H + COVE_DEPTH, maxZ], m.reveal, { castShadow: false });
        sb.box([minX - 0.02, CONCEALED_DOOR.height, dz0], [minX + 0.002, H + COVE_DEPTH, dz1], m.reveal, { castShadow: false });
    }
    const panels = Math.round((maxZ - minZ) / WALNUT.module);
    const panelTop = H + COVE_DEPTH - 0.01;
    let doorPanels = [];
    for (let i = 0; i < panels; i++) {
        const z0 = i===4 ? .05 : i===6 ? 1.158 : minZ + i * WALNUT.module + WALNUT.reveal / 2;
        const z1 = i===3 ? .042 : i===5 ? 1.15 : minZ + (i + 1) * WALNUT.module - WALNUT.reveal / 2;
        // Each panel takes a different flitch of veneer (random UV offset), but the
        // upper and lower panels of a column share one so grain runs through the transom.
        const off = [rand() * 0.6, rand() * 2.4];
        const lower = [WALNUT.shadowGap, WALNUT.transom - WALNUT.reveal / 2];
        const upper = [WALNUT.transom + WALNUT.reveal / 2, panelTop];
        const inDoor = z0 >= CONCEALED_DOOR.hingeZ - 1e-6 && z1 <= CONCEALED_DOOR.hingeZ + CONCEALED_DOOR.width + 1e-6;
        const lowerArgs = [[minX + 0.002, lower[0], z0], [wx, lower[1], z1], m.walnut,
            { radius: 0.0015, grainAxis: 1, uvOffset: off }];
        if (inDoor) { lowerArgs[0][1]=.008; lowerArgs[1][1]=2.208; doorPanels.push(lowerArgs); }
        else sb.box(...lowerArgs);
        sb.box([minX + 0.002, upper[0], z0], [wx, upper[1], z1], m.walnut, { radius: 0.0015, grainAxis: 1, uvOffset: off });
    }

    // Concealed door leaf: built from the same panels so it is indistinguishable,
    // grouped around a hinge pivot for future opening.
    const concealedDoor = new THREE.Group();
    concealedDoor.name = 'ConcealedDoor';
    concealedDoor.position.set(minX + 0.002, 0, CONCEALED_DOOR.hingeZ);
    {
        const db = new StaticBuilder('ConcealedDoorLeaf');
        for (const [a, b, mat, opts] of doorPanels) {
            db.box([a[0] - concealedDoor.position.x, a[1], a[2] - CONCEALED_DOOR.hingeZ],
                [b[0] - concealedDoor.position.x, b[1], b[2] - CONCEALED_DOOR.hingeZ], mat,
                { ...opts, uvOffset: opts.uvOffset.map((v, k) => v + (k === 0 ? 0 : 0)) });
        }
        // Concealed pivot hinge hardware and the touch latch stay hidden in the reveals.
        const leaf = db.build();
        // UVs were computed in door-local space; shift them back so grain matches the wall.
        leaf.traverse((o) => {
            if (!o.isMesh) return;
            const uv = o.geometry.attributes.uv;
            const pos = o.geometry.attributes.position;
            const nrm = o.geometry.attributes.normal;
            for (let i = 0; i < uv.count; i++) {
                const ax = Math.abs(nrm.getX(i)) > 0.5 ? 0 : Math.abs(nrm.getY(i)) > 0.5 ? 1 : 2;
                if (ax === 0) uv.setX(i, uv.getX(i) + CONCEALED_DOOR.hingeZ);
            }
            uv.needsUpdate = true;
            void pos;
        });
        concealedDoor.add(leaf);
        concealedDoor.userData = {
            interactive: 'concealed-door', open: 0, motion: 'plug', reservedSpace: CONCEALED_DOOR.reservedSpace,
        };
    }
    group.add(concealedDoor);

    // ------------------------------------------------------ concrete wall (S)
    const sz = maxZ;
    const door = { x0: ENTRANCE.centreX - ENTRANCE.width / 2, x1: ENTRANCE.centreX + ENTRANCE.width / 2, h: ENTRANCE.height };
    const gap = 0.012;  // shadow gap around the flush display
    const tvW = DISPLAY.activeWidth + 0.010, tvH = DISPLAY.activeHeight + 0.010;
    const niche = {
        x0: DISPLAY.centreX - tvW / 2 - gap, x1: DISPLAY.centreX + tvW / 2 + gap,
        y0: DISPLAY.centreY - tvH / 2 - gap, y1: DISPLAY.centreY + tvH / 2 + gap,
    };
    anchors.display = new THREE.Vector3(DISPLAY.centreX, DISPLAY.centreY, sz);
    {
        // Shape in wall-local coords (x along the wall, y up); viewed from -z.
        const outline = rect(minX, WALNUT.shadowGap, maxX, H + COVE_DEPTH);
        const geo = planeWithHoles(outline, [
            rect(door.x0, WALNUT.shadowGap + 0.0001, door.x1, door.h),
            rect(niche.x0, niche.y0, niche.x1, niche.y1),
        ]);
        // ShapeGeometry faces +z; the wall faces the room (-z).
        geo.rotateY(Math.PI);
        geo.scale(-1, 1, 1);
        geo.translate(0, 0, sz);
        // Fix winding after the mirror so the face points into the room.
        const idx = geo.index.array;
        for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t; }
        geo.computeVertexNormals();
        boxUV(geo, { offset: [0.9, 0.15] });
        sb.add(geo, m.wallConcrete);
        // Base shadow gap.
        sb.box([minX, 0, sz - 0.001], [door.x0, WALNUT.shadowGap, sz + 0.02], m.reveal, { castShadow: false });
        sb.box([door.x1, 0, sz - 0.001], [maxX, WALNUT.shadowGap, sz + 0.02], m.reveal, { castShadow: false });
        // Niche returns (dark), so the display sits flush with the concrete.
        sb.box([niche.x0, niche.y0, sz + 0.035], [niche.x1, niche.y1, sz + 0.05], m.reveal, { castShadow: false });
        sb.box([niche.x0, niche.y0, sz], [niche.x0 + 0.002, niche.y1, sz + 0.05], m.reveal, { castShadow: false });
        sb.box([niche.x1 - 0.002, niche.y0, sz], [niche.x1, niche.y1, sz + 0.05], m.reveal, { castShadow: false });
        sb.box([niche.x0, niche.y0, sz], [niche.x1, niche.y0 + 0.002, sz + 0.05], m.reveal, { castShadow: false });
        sb.box([niche.x0, niche.y1 - 0.002, sz], [niche.x1, niche.y1, sz + 0.05], m.reveal, { castShadow: false });
        // Formwork joints and tie-holes on a 1.2 m x 2.4 m form panel grid.
        const tie = tieHoleTexture();
        const tieMat = new THREE.MeshStandardMaterial({ map: tie, transparent: true, roughness: 0.95,
            polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
        tieMat.name = 'tieHoles';
        m.tieHoles = tieMat;
        const tieGeo = [];
        const holeAt = (x, y) => {
            if (x > door.x0 - 0.08 && x < door.x1 + 0.08 && y < door.h + 0.08) return;
            if (x > niche.x0 - 0.06 && x < niche.x1 + 0.06 && y > niche.y0 - 0.06 && y < niche.y1 + 0.06) return;
            const g = new THREE.PlaneGeometry(0.05, 0.05);
            g.rotateY(Math.PI);
            g.translate(x, y, sz - 0.0005);
            tieGeo.push(g);
        };
        for (let x = minX + 0.3; x < maxX; x += 0.6) for (const y of [0.3, 1.05, 1.8, 2.55]) holeAt(x, y);
        for (const g of tieGeo) sb.add(g, tieMat, { castShadow: false });
        for (let x = minX + 1.2; x < maxX - 0.05; x += 1.2) {
            const segs = [[WALNUT.shadowGap, H]];
            for (const [a, b] of segs) {
                const cut = (y0, y1) => {
                    if (y1 - y0 > 0.02) sb.box([x - 0.0015, y0, sz - 0.0012], [x + 0.0015, y1, sz - 0.0002], m.reveal, { castShadow: false });
                };
                if (x > door.x0 && x < door.x1) cut(door.h, b);
                else if (x > niche.x0 && x < niche.x1) { cut(a, niche.y0); cut(niche.y1, b); }
                else cut(a, b);
            }
        }
        const hj = 2.4;
        const cutH = (x0, x1) => { if (x1 - x0 > 0.02) sb.box([x0, hj - 0.0015, sz - 0.0012], [x1, hj + 0.0015, sz - 0.0002], m.reveal, { castShadow: false }); };
        cutH(minX, door.x0 - 0.0); cutH(door.x1, niche.x0); cutH(niche.x1, maxX);
    }

    // Entrance door: walnut-veneered solid-core leaf in a slim black steel frame.
    const entranceDoor = new THREE.Group();
    entranceDoor.name = 'EntranceDoor';
    {
        const fb = new StaticBuilder('EntranceDoorParts');
        const f = 0.035; // frame face width
        fb.box([door.x0 - f, 0, sz - 0.004], [door.x0, door.h + f, sz + 0.12], m.steel, { radius: 0.001 });
        fb.box([door.x1, 0, sz - 0.004], [door.x1 + f, door.h + f, sz + 0.12], m.steel, { radius: 0.001 });
        fb.box([door.x0, door.h, sz - 0.004], [door.x1, door.h + f, sz + 0.12], m.steel, { radius: 0.001 });
        // Leaf, recessed 25 mm, with three gaps of 3 mm to the frame.
        const lz0 = sz + 0.025, lz1 = sz + 0.025 + 0.045;
        fb.box([door.x0 + 0.003, 0.008, lz0], [door.x1 - 0.003, door.h - 0.003, lz1], m.walnut,
            { radius: 0.002, grainAxis: 1, uvOffset: [0.21, 1.3] });
        // Stop and dark threshold behind the leaf.
        fb.box([door.x0, 0, lz1], [door.x1, door.h, lz1 + 0.01], m.reveal, { castShadow: false });
        fb.box([door.x0 - f, 0, sz - 0.004], [door.x1 + f, 0.006, sz + 0.12], m.brushed);
        // Two vertical inlaid brushed-steel lines give the leaf its decorative detail.
        for (const xo of [0.14, 0.86]) {
            const x = door.x0 + (door.x1 - door.x0) * xo;
            fb.box([x - 0.004, 0.18, lz0 - 0.0012], [x + 0.004, door.h - 0.18, lz0 + 0.002], m.brushed, { castShadow: false });
        }
        entranceDoor.add(fb.build());
        const lever = hardware.getObjectByName('DoorLever');
        if (lever) {
            const l = lever.clone();
            // Lever projects toward -z (into the room) on the latch side nearest the room centre.
            l.rotation.y = Math.PI;
            l.position.set(door.x1 - 0.075, 1.05, lz0);
            l.scale.x = -1;
            entranceDoor.add(l);
        }
        entranceDoor.userData = { interactive: null, decorative: true };
    }
    group.add(entranceDoor);

    // ------------------------------------------------------------- glazing
    const glassGroup = new THREE.Group();
    glassGroup.name = 'Glazing';
    const gb = new StaticBuilder('GlazingFrame');
    const mf = GLAZING.mullionFace / 2, md = GLAZING.mullionDepth;
    const headH = GLAZING.headHeight, sillH = GLAZING.sillHeight;
    const glassPanes = [];
    // North wall: z = minZ, x from minX to maxX.
    {
        const n = GLAZING.northPanels;
        const w = (maxX - minX) / n;
        for (let i = 0; i <= n; i++) {
            const x = minX + i * w;
            if (i === n) continue; // corner post handles the end
            gb.box([x - (i === 0 ? 0 : mf), 0, minZ - md / 2], [x + mf, H, minZ + md / 2], m.steelMullion, { radius: 0.002 });
        }
        for (let i = 0; i < n; i++) glassPanes.push({ axis: 'z', at: minZ, a: minX + i * w + mf, b: minX + (i + 1) * w - mf });
        gb.box([minX, H - headH, minZ - 0.05], [maxX, H, minZ + 0.07], m.steelMullion);
        gb.box([minX, 0, minZ - 0.05], [maxX, sillH, minZ + 0.06], m.steelMullion, { radius: 0.002 });
    }
    // East wall: x = maxX, z from minZ to maxZ.
    {
        const n = GLAZING.eastPanels;
        const w = (maxZ - minZ) / n;
        for (let i = 1; i <= n; i++) {
            const z = minZ + i * w;
            gb.box([maxX - md / 2, 0, z - mf], [maxX + md / 2, H, z + (i === n ? 0 : mf)], m.steelMullion, { radius: 0.002 });
        }
        for (let i = 0; i < n; i++) glassPanes.push({ axis: 'x', at: maxX, a: minZ + i * w + mf, b: minZ + (i + 1) * w - mf });
        gb.box([maxX - 0.07, H - headH, minZ], [maxX + 0.05, H, maxZ], m.steelMullion);
        gb.box([maxX - 0.06, 0, minZ], [maxX + 0.05, sillH, maxZ], m.steelMullion, { radius: 0.002 });
    }
    // Corner post where the two glass walls meet.
    gb.box([maxX - 0.035, 0, minZ - 0.035], [maxX + 0.035, H, minZ + 0.035], m.steelMullion, { radius: 0.003 });
    // Structural slab edges outside the glass so the floor and soffit read as a real
    // building edge when looking down or up through the glazing.
    gb.box([minX - 0.4, -0.75, minZ - 0.45], [maxX + 0.45, -0.0005, minZ - 0.07], m.steelMullion, { castShadow: false });
    gb.box([maxX + 0.07, -0.75, minZ - 0.45], [maxX + 0.45, -0.0005, maxZ + 0.4], m.steelMullion, { castShadow: false });
    gb.box([minX - 0.4, H, minZ - 0.45], [maxX + 0.45, H + 0.9, minZ - 0.07], m.steelMullion, { castShadow: false });
    gb.box([maxX + 0.07, H, minZ - 0.45], [maxX + 0.45, H + 0.9, maxZ + 0.4], m.steelMullion, { castShadow: false });
    glassGroup.add(gb.build());
    // Glass: insulated units, modelled as a single interior surface.
    const glassMeshes = [];
    for (const p of glassPanes) {
        const geo = new THREE.PlaneGeometry(p.b - p.a, H - headH - sillH);
        if (p.axis === 'z') geo.translate((p.a + p.b) / 2, (H - headH + sillH) / 2, p.at);
        else { geo.rotateY(-Math.PI / 2); geo.translate(p.at, (H - headH + sillH) / 2, (p.a + p.b) / 2); }
        const mesh = new THREE.Mesh(geo, m.glass);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 10;
        mesh.name = 'GlassPane';
        glassMeshes.push(mesh);
        glassGroup.add(mesh);
    }
    group.add(glassGroup);

    // ------------------------------------------------------------- ceiling
    const cb = new StaticBuilder('Ceiling');
    {
        // Exposed concrete soffit with a perimeter cove slot along the solid walls.
        const geo = new THREE.PlaneGeometry(maxX - (minX + COVE), (maxZ - COVE) - minZ);
        geo.rotateX(Math.PI / 2);
        geo.translate((minX + COVE + maxX) / 2, H, (minZ + maxZ - COVE) / 2);
        boxUV(geo, { offset: [0.2, 0.6] });
        cb.add(geo, m.ceilingConcrete);
        // Cove slot cavity: top and inner return.
        cb.box([minX, H + COVE_DEPTH, minZ], [maxX, H + COVE_DEPTH + 0.02, maxZ], m.ceilingConcrete, { castShadow: false });
        cb.box([minX + COVE, H, minZ], [minX + COVE + 0.012, H + COVE_DEPTH, maxZ - COVE], m.ceilingConcrete);
        cb.box([minX + COVE, H, maxZ - COVE - 0.012], [maxX, H + COVE_DEPTH, maxZ - COVE], m.ceilingConcrete);
        // Precast plank seams (1.2 m) running east-west.
        for (let z = minZ + 1.2; z < maxZ - COVE - 0.1; z += 1.2) {
            cb.box([minX + COVE, H - 0.0008, z - 0.003], [maxX, H, z + 0.003], m.reveal, { castShadow: false });
        }
        // Linear slot diffusers: concealed supply air along the glazing.
        const slot = (x0, z0, x1, z1) => {
            cb.box([x0, H - 0.003, z0], [x1, H, z1], m.steelMullion, { castShadow: false });
            const inset = 0.006;
            cb.box([x0 + inset, H - 0.0035, z0 + inset], [x1 - inset, H - 0.003, z1 - inset], m.ventSlot, { castShadow: false });
        };
        slot(-0.3, minZ + 0.32, 2.2, minZ + 0.36);
        slot(maxX - 0.36, -1.5, maxX - 0.32, 1.9);
        // Return air grille near the entrance.
        slot(-1.2, maxZ - 0.62, 0.0, maxZ - 0.58);
    }

    // Suspended walnut slat ceiling above the desk.
    const slatZone = { x0: minX + COVE + 0.08, x1: -0.55, z0: minZ + 0.18, z1: -0.30 };
    anchors.slatZone = slatZone;
    {
        const {width:slatW,depth:slatD,pitch} = SLAT;
        const bottom = H - 0.18;
        const count = Math.floor((slatZone.z1 - slatZone.z0) / pitch);
        const z0 = slatZone.z0 + ((slatZone.z1 - slatZone.z0) - count * pitch) / 2;
        for (let i = 0; i <= count; i++) {
            const z = z0 + i * pitch;
            cb.box([slatZone.x0, bottom, z - slatW / 2], [slatZone.x1, bottom + slatD, z + slatW / 2], m.walnut,
                { radius: 0.0025, grainAxis: 0, uvOffset: [rand() * 0.6, rand() * 2.4] });
        }
        // Black acoustic felt backer and concealed carrier rails.
        cb.box([slatZone.x0 - 0.01, bottom + slatD, slatZone.z0 - 0.01], [slatZone.x1 + 0.01, bottom + slatD + 0.012, slatZone.z1 + 0.01], m.felt, { castShadow: false });
        for (const x of [slatZone.x0 + 0.2, (slatZone.x0 + slatZone.x1) / 2, slatZone.x1 - 0.2]) {
            cb.box([x - 0.01, bottom + slatD + 0.012, slatZone.z0], [x + 0.01, bottom + slatD + 0.04, slatZone.z1], m.steel, { castShadow: false });
            for (const z of [slatZone.z0 + 0.15, slatZone.z1 - 0.15]) {
                cb.box([x - 0.002, bottom + slatD + 0.04, z - 0.002], [x + 0.002, H, z + 0.002], m.steel, { castShadow: false });
            }
        }
        anchors.slatBottom = bottom;
    }
    const ceiling = cb.build();
    group.add(ceiling);

    // Recessed downlight trims (instanced from the Blender hardware model).
    anchors.downlights = [
        { x: -2.05, z: -0.12, aim: [-2.05, 0, -0.95], cone: 38, lumens: 1.0 },   // desk task, just outside the slats
        { x: -1.15, z: -0.12, aim: [-1.25, 0, -1.0], cone: 38, lumens: 1.0 },
        { x: 0.55, z: -0.75, aim: [0.55, 0, -0.75], cone: 50, lumens: 0.8 },     // rug centre
        { x: 1.75, z: -1.55, aim: [2.12, 0.8, -1.86], cone: 30, lumens: 0.9 },   // plant accent
        { x: -1.9, z: 1.65, aim: [-1.9, 0, 1.9], cone: 46, lumens: 0.8 },        // entrance
        { x: 0.75, z: 1.55, aim: [0.75, 0, 1.55], cone: 46, lumens: 0.6 },       // in front of the display
    ];
    const trim = hardware.getObjectByName('Downlight');
    if (trim) {
        for (const d of anchors.downlights) {
            const t = trim.clone();
            t.position.set(d.x, H, d.z);
            group.add(t);
        }
    }

    // ------------------------------------------------------------------ rug
    {
        const [cx, cz] = RUG.centre;
        const geo = new RoundedBoxGeometry(RUG.width, RUG.thickness, RUG.depth, 3, 0.005);
        geo.translate(cx, RUG.thickness / 2 + 0.0004, cz);
        boxUV(geo, { offset: [0.13, 0.07] });
        const rug = new THREE.Mesh(geo, m.rug);
        rug.name = 'Rug';
        rug.receiveShadow = true;
        rug.castShadow = true;
        group.add(rug);
        anchors.rugTop = RUG.thickness + 0.0004;
    }

    const shell = sb.build();
    group.add(shell);

    // Collision volumes (XZ footprints) for the player. Walls are handled by bounds.
    const colliders = {
        bounds: { minX: wx, maxX: maxX - md / 2 - 0.005, minZ: minZ + 0.07, maxZ: sz - 0.004 },
        boxes: [],
        circles: [],
    };
    return { group, colliders, anchors, concealedDoor, entranceDoor, glassMeshes };
}

/** Small RGBA texture of a plugged form-tie hole: recessed grey cone with a rim. */
function tieHoleTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(70,68,64,0.95)');
    grad.addColorStop(0.35, 'rgba(95,93,88,0.9)');
    grad.addColorStop(0.45, 'rgba(60,58,55,0.9)');
    grad.addColorStop(0.55, 'rgba(120,118,112,0.35)');
    grad.addColorStop(1, 'rgba(120,118,112,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
