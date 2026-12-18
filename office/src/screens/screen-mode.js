import * as THREE from 'three';

/**
 * Focused use of a physical screen (the workstation, the games screen).
 *
 * enter(): the camera eases from the walking pose to a seated/standing viewing pose
 * framed on the screen, pointer lock is released and the real mouse drives the
 * in-screen cursor (a raycast against the screen mesh gives the UV, which is mapped
 * into canvas pixels through the texture transform). Movement is off.
 * exit(): eases back to exactly where the visitor was standing and looking.
 */
export class ScreenMode {
    constructor({ camera, canvas, controls }) {
        this.camera = camera;
        this.canvas = canvas;
        this.controls = controls;
        this.active = null;        // { mesh, screen, onExit }
        this.t = 0;                // 0 = walking pose, 1 = viewing pose
        this.dir = 0;
        this.from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 62 };
        this.to = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 42 };
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.uv = new THREE.Vector2();
        this.listeners = { exit: [] };

        // High-rate mice send several moves per frame: keep only the latest and map it
        // once per frame in update().
        this.onMove = (e) => { this.pendingMove = e; };
        this.onDown = (e) => {
            if (!this.ready) return;
            const p = this.active.screen ? this.pick(e) : null;
            if (p) { this.active.screen.pointerDown(p); return; }
            // A click away from the screen steps back (and, being a user gesture,
            // can re-lock the pointer straight away).
            this.exit(true);
        };
        this.onUp = (e) => this.pointer(e, 'pointerUp');
        this.onWheel = (e) => { if (this.ready && this.active.screen) { this.active.screen.wheel(e.deltaY); e.preventDefault(); } };
        this.onLeave = () => { this.active?.screen?.pointerMove(null); };
        this.onResize = () => { if (this.ready && this.active.overlay) this.active.overlay.place(this.rect()); };
        window.addEventListener('resize', this.onResize);
        canvas.addEventListener('pointermove', this.onMove);
        canvas.addEventListener('pointerdown', this.onDown);
        canvas.addEventListener('pointerup', this.onUp);
        canvas.addEventListener('pointerleave', this.onLeave);
        canvas.addEventListener('wheel', this.onWheel, { passive: false });
    }

    get using() { return !!this.active; }
    get ready() { return this.active && this.t >= 1 && this.dir >= 0; }
    on(evt, fn) { this.listeners[evt].push(fn); }

    /**
     * View the screen. `pose` is {position, target}; when omitted it is derived from
     * the screen mesh (a comfortable distance along the screen normal).
     */
    enter(mesh, screen, { distance = 0.62, fov = 42, lift = 0, overlay = null } = {}) {
        if (this.active) return;
        // `overlay` (optional): a DOM surface placed over the panel once the camera
        // has arrived (see WebOverlay); `screen` may then be null.
        this.active = { mesh, screen, overlay };
        const c = this.camera;
        this.from.pos.copy(c.position);
        this.from.quat.copy(c.quaternion);
        this.from.fov = c.fov;
        // Screen centre and facing direction in world space.
        mesh.geometry.computeBoundingBox();
        const centre = mesh.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
        const normal = this.facing(mesh, centre);
        this.to.pos.copy(centre).addScaledVector(normal, distance);
        this.to.pos.y += lift;
        const m = new THREE.Matrix4().lookAt(this.to.pos, centre, new THREE.Vector3(0, 1, 0));
        this.to.quat.setFromRotationMatrix(m);
        this.to.fov = fov;
        this.t = 0;
        this.dir = 1;
        this.canvas.style.cursor = 'default';
        this.controls.unlock();
    }

    /** Unit vector the screen faces, oriented toward where the visitor stands. */
    facing(mesh, centre) {
        const n = new THREE.Vector3();
        const g = mesh.geometry;
        if (g.attributes.normal) n.fromBufferAttribute(g.attributes.normal, 0);
        else n.set(0, 0, 1);
        n.transformDirection(mesh.matrixWorld);
        n.y = 0;
        n.normalize();
        const toViewer = this.camera.position.clone().sub(centre);
        toViewer.y = 0;
        if (n.dot(toViewer) < 0) n.negate();
        return n;
    }

    /** Step back. `relock` re-acquires pointer lock (only valid inside a user gesture). */
    exit(relock = false) {
        if (!this.active || this.dir < 0) return;
        this.active.screen?.pointerMove(null);
        this.active.overlay?.hide();
        this.dir = -1;
        this.canvas.style.cursor = '';
        this.relock = relock;
        if (relock) this.controls.lock();
    }

    update(dt) {
        if (!this.active) return false;
        if (this.pendingMove) { this.pointer(this.pendingMove, 'pointerMove'); this.pendingMove = null; }
        const speed = 1 / 0.75;
        this.t = THREE.MathUtils.clamp(this.t + this.dir * dt * speed, 0, 1);
        const e = this.t * this.t * (3 - 2 * this.t);
        const c = this.camera;
        c.position.lerpVectors(this.from.pos, this.to.pos, e);
        c.quaternion.slerpQuaternions(this.from.quat, this.to.quat, e);
        const fov = THREE.MathUtils.lerp(this.from.fov, this.to.fov, e);
        if (Math.abs(c.fov - fov) > 1e-4) { c.fov = fov; c.updateProjectionMatrix(); }
        if (this.dir > 0 && this.t >= 1 && this.active.overlay && !this.active.overlay.shown) {
            c.updateMatrixWorld();
            this.active.overlay.show(this.rect());
        }
        if (this.dir < 0 && this.t <= 0) {
            this.active = null;
            this.dir = 0;
            c.fov = this.from.fov;
            c.updateProjectionMatrix();
            // Hand the exact pose back to the walking controller.
            this.controls.apply(0);
            for (const fn of this.listeners.exit) fn(this.relock);
        }
        return true;
    }

    /** The panel's on-screen rectangle in CSS pixels (camera faces it square-on). */
    rect() {
        const m = this.active.mesh, g = m.geometry;
        g.computeBoundingBox();
        const b = g.boundingBox, r = this.canvas.getBoundingClientRect();
        const v = new THREE.Vector3();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < 8; i++) {
            v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld).project(this.camera);
            const x = (v.x + 1) / 2 * r.width, y = (1 - v.y) / 2 * r.height;
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
    }

    pick(e) {
        const r = this.canvas.getBoundingClientRect();
        this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        this.raycaster.setFromCamera(this.ndc, this.camera);
        const hit = this.raycaster.intersectObject(this.active.mesh, false)[0];
        if (!hit?.uv) return null;
        const s = this.active.screen;
        const tex = s.texture;
        tex.updateMatrix();
        this.uv.copy(hit.uv).applyMatrix3(tex.matrix);
        if (this.uv.x < 0 || this.uv.x > 1 || this.uv.y < 0 || this.uv.y > 1) return null;
        return { x: this.uv.x * s.w, y: this.uv.y * s.h };
    }

    pointer(e, kind) {
        if (!this.ready || !this.active.screen) return;
        this.active.screen[kind](this.pick(e));
    }

    dispose() {
        const c = this.canvas;
        c.removeEventListener('pointermove', this.onMove);
        c.removeEventListener('pointerdown', this.onDown);
        c.removeEventListener('pointerup', this.onUp);
        c.removeEventListener('pointerleave', this.onLeave);
        c.removeEventListener('wheel', this.onWheel);
        window.removeEventListener('resize', this.onResize);
        this.active?.overlay?.hide();
    }
}
