import * as THREE from 'three';
import { ROOM, WALNUT, CONCEALED_DOOR } from '../config.js';
import { StaticBuilder, planeWithHoles, rect } from './builder.js';
import { boxUV } from '../engine/assets.js';

const { minX } = ROOM;
// Transitional room behind the walnut wall (inside the reserved volume).
export const VESTIBULE = Object.freeze({
    wallInner: -2.95,        // vestibule face of the shared wall
    minX: -5.4, minZ: -0.12, maxZ: 2.2, height: 2.8,
    screen: { x: -5.4, y: 1.45, z: 1.04, scale: 0.56 },
    view: new THREE.Vector3(-4.55, 1.5, 1.04),   // standing position to use the screen
});
const OPEN_ANGLE = -THREE.MathUtils.degToRad(92);

/**
 * Concealed door + vestibule.
 *
 * Mechanism: a push-to-open touch latch behind the two lower walnut panels, with a
 * concealed motorised pivot — the kind used for flush jib doors in panelled offices.
 * Pressing the panel (E, standing close) releases the latch; the leaf eases inward on
 * its pivot. There is no handle, light or prompt on the office side until the owner
 * has found it once. From the vestibule a flush pull on the charcoal back face closes it.
 */
export class HiddenRoom {
    constructor({ m, arch, colliders, lighting, sfx, tv, displays }) {
        this.door = arch.concealedDoor;
        this.colliders = colliders;
        this.sfx = sfx;
        this.angle = 0;
        this.target = 0;
        this.phase = 'closed';      // closed | unlatching | opening | open | closing
        this.timer = 0;
        this.discovered = false;
        this.group = new THREE.Group();
        this.group.name = 'Vestibule';

        // Give the leaf physical thickness: a charcoal-lined backer behind the veneer,
        // plus a recessed pull on the vestibule face.
        const back = new StaticBuilder('ConcealedDoorBack');
        back.box([-0.034, WALNUT.shadowGap + 0.002, 0.004], [0.0, CONCEALED_DOOR.height - 0.004, CONCEALED_DOOR.width - 0.004], m.reveal);
        back.box([-0.038, 0.95, CONCEALED_DOOR.width - 0.16], [-0.033, 1.25, CONCEALED_DOOR.width - 0.13], m.brushed, { radius: 0.002 });
        this.backFace = back.build();
        this.door.add(this.backFace);
        this.door.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

        this.build(m);
        // Room light: warm linear pendant-free fixture; registered at load so turning
        // it on never changes the light count (no shader recompilation).
        this.light = new THREE.PointLight(lighting.warm, 0, 5.5, 2);
        this.light.position.set((VESTIBULE.minX + VESTIBULE.wallInner) / 2, VESTIBULE.height - 0.25, (VESTIBULE.minZ + VESTIBULE.maxZ) / 2);
        lighting.addExternal('vestibule', this.light);
        this.lightDesign = 7;
        this.lightLevel = 0;

        // Games screen: a 55-inch version of the wall display, flush on the far wall.
        this.tv = tv.clone(true);
        const s = VESTIBULE.screen;
        this.tv.scale.setScalar(s.scale);
        this.tv.rotation.set(0, Math.PI / 2, 0);
        // Mounted on the face of the walnut panels (the office set is recessed into concrete).
        this.tv.position.set(s.x + WALNUT.thickness + 0.004, s.y, s.z);
        this.group.add(this.tv);
        let screen = null;
        this.tv.traverse((o) => { if (o.isMesh && !screen && /tv_screen/.test(o.name + (o.parent?.name || ''))) screen = o; });
        this.screenMesh = screen;
        this.display = screen ? displays.register('vestibule', screen, { nits: 200, aspect: 16 / 9, panel: 'oled' }) : null;
        if (this.display) {
            this.display.app = 'games';
            // The vestibule has no daylight: the shared office probe would mirror windows here.
            this.display.material.envMapIntensity = 0.18;
        }

        this.updateColliders();
        this.group.visible = false;
    }

    build(m) {
        const V = VESTIBULE, H = V.height;
        const sb = new StaticBuilder('VestibuleShell');
        const floor = new THREE.PlaneGeometry(V.wallInner - V.minX, V.maxZ - V.minZ);
        floor.rotateX(-Math.PI / 2);
        floor.translate((V.wallInner + V.minX) / 2, 0, (V.minZ + V.maxZ) / 2);
        boxUV(floor, { offset: [0.3, 0.2] });
        sb.add(floor, m.floor);
        const ceil = new THREE.PlaneGeometry(V.wallInner - V.minX, V.maxZ - V.minZ);
        ceil.rotateX(Math.PI / 2);
        ceil.translate((V.wallInner + V.minX) / 2, H, (V.minZ + V.maxZ) / 2);
        boxUV(ceil);
        sb.add(ceil, m.ceilingConcrete);
        // Side walls (architectural concrete) and the shared wall with the door opening.
        sb.box([V.minX, 0, V.minZ - 0.2], [V.wallInner, H, V.minZ], m.wallConcrete);
        sb.box([V.minX, 0, V.maxZ], [V.wallInner, H, V.maxZ + 0.2], m.wallConcrete);
        const z0 = CONCEALED_DOOR.hingeZ, z1 = z0 + CONCEALED_DOOR.width, dh = CONCEALED_DOOR.height;
        {
            const g = planeWithHoles(rect(V.minZ, 0, V.maxZ, H), [rect(z0, -0.01, z1, dh)]);
            g.rotateY(-Math.PI / 2);        // shape x -> world z; faces -x (into the vestibule)
            g.translate(V.wallInner, 0, 0);
            boxUV(g, { offset: [0.4, 0.9] });
            sb.add(g, m.wallConcrete);
        }
        // Wall thickness lined in black steel around the opening.
        sb.box([V.wallInner, 0, z0 - 0.012], [minX - 0.02, dh, z0], m.steel);
        sb.box([V.wallInner, 0, z1], [minX - 0.02, dh, z1 + 0.012], m.steel);
        sb.box([V.wallInner, dh, z0], [minX - 0.02, dh + 0.012, z1], m.steel);
        // Far wall: dark walnut panels on the module grid, continuing the office language.
        for (let z = V.minZ, i = 0; z < V.maxZ - 0.01; z += WALNUT.module, i++) {
            const za = z + WALNUT.reveal / 2, zb = Math.min(V.maxZ, z + WALNUT.module) - WALNUT.reveal / 2;
            sb.box([V.minX, WALNUT.shadowGap, za], [V.minX + WALNUT.thickness, H - 0.01, zb], m.walnut,
                { radius: 0.0015, grainAxis: 1, uvOffset: [0.13 * i, 0.7 * i] });
        }
        sb.box([V.minX - 0.02, 0, V.minZ], [V.minX + 0.001, H, V.maxZ], m.reveal, { castShadow: false });
        // Linear ceiling luminaire.
        this.fixtureMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
        const fx = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.012, 0.05), this.fixtureMat);
        fx.position.set((V.minX + V.wallInner) / 2, H - 0.006, (V.minZ + V.maxZ) / 2);
        this.group.add(sb.build(), fx);
    }

    /** Walls and door state as collision boxes for the walker. */
    updateColliders() {
        const c = this.colliders;
        const V = VESTIBULE;
        if (!this.static) {
            // Union bounds of office + vestibule; walls are explicit obstacles.
            const b = c.bounds;
            this.officeBounds = { ...b };
            c.bounds = { minX: V.minX + 0.02, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
            const wallFront = b.minX;   // walnut face
            this.static = [
                // Shared wall either side of the opening.
                { minX: V.wallInner - 0.01, maxX: wallFront, minZ: -10, maxZ: CONCEALED_DOOR.hingeZ },
                { minX: V.wallInner - 0.01, maxX: wallFront, minZ: CONCEALED_DOOR.hingeZ + CONCEALED_DOOR.width, maxZ: 10 },
                // Vestibule side walls (everything west of the shared wall outside its depth).
                { minX: -10, maxX: V.wallInner, minZ: -10, maxZ: V.minZ },
                { minX: -10, maxX: V.wallInner, minZ: V.maxZ, maxZ: 10 },
            ];
            c.boxes.push(...this.static);
            this.plug = { minX: V.wallInner - 0.01, maxX: wallFront, minZ: CONCEALED_DOOR.hingeZ, maxZ: CONCEALED_DOOR.hingeZ + CONCEALED_DOOR.width };
            this.leaf = { minX: minX - 1.25, maxX: minX, minZ: -0.07, maxZ: 0.02 };
        }
        const open = this.phase === 'open';
        const i1 = c.boxes.indexOf(this.plug), i2 = c.boxes.indexOf(this.leaf);
        if (!open && i1 < 0) c.boxes.push(this.plug);
        if (open && i1 >= 0) c.boxes.splice(i1, 1);
        if (open && i2 < 0) c.boxes.push(this.leaf);
        if (!open && i2 >= 0) c.boxes.splice(c.boxes.indexOf(this.leaf), 1);
    }

    get isOpen() { return this.phase === 'open' || this.phase === 'opening' || this.phase === 'unlatching'; }

    /** Toggle from either side. Returns false while already moving. */
    operate() {
        if (this.phase === 'opening' || this.phase === 'closing' || this.phase === 'unlatching') return false;
        const pos = this.door.position;
        if (this.phase === 'closed') {
            this.discovered = true;
            this.phase = 'unlatching';
            this.timer = 0;
            this.sfx?.latch(pos);
        } else {
            this.phase = 'closing';
            this.timer = 0;
            this.updateColliders();
            this.sfx?.motor(pos, 2.3);
        }
        return true;
    }

    /** Restore a saved state without animation (returning from a game). */
    setOpen(open) {
        this.phase = open ? 'open' : 'closed';
        this.angle = open ? OPEN_ANGLE : 0;
        this.door.rotation.y = this.angle;
        if (open) this.discovered = true;
        this.updateColliders();
    }

    update(dt, playerX) {
        const ease = (t) => t * t * (3 - 2 * t);
        if (this.phase === 'unlatching') {
            // The latch releases and the leaf kicks out a few millimetres first.
            this.timer += dt;
            this.door.rotation.y = -0.006 * Math.sin(Math.min(1, this.timer / 0.35) * Math.PI);
            if (this.timer >= 0.35) { this.phase = 'opening'; this.timer = 0; this.sfx?.motor(this.door.position, 2.4); }
        } else if (this.phase === 'opening' || this.phase === 'closing') {
            this.timer += dt;
            const t = Math.min(1, this.timer / 2.4);
            this.angle = this.phase === 'opening' ? OPEN_ANGLE * ease(t) : OPEN_ANGLE * (1 - ease(t));
            this.door.rotation.y = this.angle;
            if (t >= 1) {
                if (this.phase === 'closing') this.sfx?.latch(this.door.position, true);
                else this.sfx?.thunk(this.door.position);
                this.phase = this.phase === 'opening' ? 'open' : 'closed';
                this.updateColliders();
            }
        }
        // The vestibule renders (and is lit) only when it can be seen.
        const inside = playerX < VESTIBULE.wallInner + 0.4;
        const show = this.phase !== 'closed' || inside;
        this.group.visible = show;
        const target = show ? 1 : 0;
        this.lightLevel = THREE.MathUtils.damp(this.lightLevel, target, 3, dt);
        this.light.intensity = this.lightDesign * this.lightLevel;
        this.fixtureMat.color.setRGB(3.2, 2.5, 1.8).multiplyScalar(this.lightLevel);
        return show;
    }

    dispose() {
        this.fixtureMat.dispose();
        this.group.traverse((o) => { if (o.geometry && o.parent !== this.tv) o.geometry.dispose?.(); });
    }
}
