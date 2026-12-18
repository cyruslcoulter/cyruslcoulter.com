import * as THREE from 'three';
import { PLAYER } from '../config.js';

/**
 * First-person walker: WASD + mouse look under pointer lock. No sprint, jump,
 * crouch or sit. The player is a vertical capsule; on a flat floor that reduces
 * exactly to a circle in plan, resolved against the room bounds, furniture boxes
 * and round obstacles. The radius keeps the camera near plane clear of every
 * surface, so the view can never clip into walls or furniture.
 */
export class FirstPersonController {
    constructor(camera, domElement, colliders) {
        this.camera = camera;
        this.dom = domElement;
        this.colliders = colliders;
        this.position = new THREE.Vector3(PLAYER.spawn.x, 0, PLAYER.spawn.z);
        this.velocity = new THREE.Vector3();
        this.yaw = PLAYER.spawn.yaw;
        this.pitch = PLAYER.spawn.pitch;
        this.sensitivity = 0.0021;
        this.keys = new Set();
        this.enabled = false;
        this.locked = false;
        this.soft = false;         // walking and looking without pointer lock (see setSoft)
        this.bobPhase = 0;
        this.bobWeight = 0;
        this.listeners = { interact: [], lockchange: [] };
        this.resolve();
        this.apply(0);

        this.onKeyDown = (e) => {
            if (!this.enabled) return;
            const k = e.code;
            if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
                this.keys.add(k);
                e.preventDefault();
            }
            if (k === 'KeyE' && !e.repeat) this.emit('interact');
        };
        this.onKeyUp = (e) => this.keys.delete(e.code);
        this.onMouseMove = (e) => {
            if (!this.enabled) return;
            if (!this.locked) { this.cursorX = e.clientX / innerWidth; this.cursorY = e.clientY / innerHeight; }
            // Ignore the occasional huge delta some browsers emit on lock.
            if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
            this.yaw -= e.movementX * this.sensitivity;
            this.pitch -= e.movementY * this.sensitivity;
            this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);
        };
        this.onLockChange = () => {
            this.locked = document.pointerLockElement === this.dom;
            if (this.locked) this.soft = false;
            const was = this.enabled;
            this.enabled = this.locked || this.soft;
            if (!this.enabled && was) this.keys.clear();
            this.emit('lockchange', this.locked);
        };
        this.onBlur = () => this.keys.clear();
        document.addEventListener('keydown', this.onKeyDown);
        document.addEventListener('keyup', this.onKeyUp);
        document.addEventListener('mousemove', this.onMouseMove);
        document.addEventListener('pointerlockchange', this.onLockChange);
        window.addEventListener('blur', this.onBlur);
    }

    on(evt, fn) { this.listeners[evt].push(fn); }
    emit(evt, arg) { for (const fn of this.listeners[evt]) fn(arg); }

    /** Request pointer lock. Resolves false when the browser refuses (e.g. no click). */
    lock() {
        const p = this.dom.requestPointerLock?.({ unadjustedMovement: true });
        if (!p?.then) return Promise.resolve(true);
        // Some platforms reject unadjustedMovement; retry without it.
        return p.then(() => true, () => {
            try {
                const q = this.dom.requestPointerLock();
                return q?.then ? q.then(() => true, () => false) : true;
            } catch { return false; }
        });
    }

    unlock() {
        this.setSoft(false);
        if (document.pointerLockElement) document.exitPointerLock();
    }

    /**
     * Soft control: browsers only grant pointer lock on a click, so after Esc closes the
     * pause menu the visitor can still walk and look (with the cursor hidden) straight
     * away; the next click upgrades to a full lock.
     */
    setSoft(on) {
        this.soft = on;
        this.cursorX = this.cursorY = undefined;
        this.enabled = this.locked || on;
        this.dom.style.cursor = on ? 'none' : '';
        if (!this.enabled) this.keys.clear();
    }

    update(dt) {
        dt = Math.min(dt, 0.05);
        // Without pointer lock the cursor stops at the window edge: keep turning while
        // it rests there, so the view can still go all the way round.
        if (this.soft && !this.locked && this.cursorX !== undefined) {
            const edge = 0.04, rate = 2.4;
            if (this.cursorX < edge) this.yaw += rate * dt * (1 - this.cursorX / edge);
            else if (this.cursorX > 1 - edge) this.yaw -= rate * dt * (1 - (1 - this.cursorX) / edge);
            if (this.cursorY < edge) this.pitch += rate * 0.6 * dt * (1 - this.cursorY / edge);
            else if (this.cursorY > 1 - edge) this.pitch -= rate * 0.6 * dt * (1 - (1 - this.cursorY) / edge);
            this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);
        }
        const f = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
        const s = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
        const wish = new THREE.Vector3(
            -Math.sin(this.yaw) * f + Math.cos(this.yaw) * s, 0, -Math.cos(this.yaw) * f - Math.sin(this.yaw) * s,
        );
        if (wish.lengthSq() > 1) wish.normalize();
        wish.multiplyScalar(PLAYER.walkSpeed);
        // Exponential approach gives natural starts and stops without float.
        const k = 1 - Math.exp(-PLAYER.acceleration * dt);
        this.velocity.lerp(wish, k);
        if (this.velocity.lengthSq() < 1e-6) this.velocity.set(0, 0, 0);
        // Sub-step so fast frames and slow frames collide identically.
        const steps = Math.max(1, Math.ceil(this.velocity.length() * dt / 0.05));
        for (let i = 0; i < steps; i++) {
            this.position.addScaledVector(this.velocity, dt / steps);
            this.resolve();
        }
        this.apply(dt);
    }

    /** Push the player circle out of every obstacle and keep it inside the room. */
    resolve() {
        const r = PLAYER.radius;
        const p = this.position;
        // Tight corners may need more than four alternating projections.
        // Terminate at convergence to keep the open floor inexpensive.
        for (let iter = 0; iter < 48; iter++) {
            const beforeX=p.x,beforeZ=p.z;
            for (const b of this.colliders.boxes) {
                const cx = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
                const cz = THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
                let dx = p.x - cx, dz = p.z - cz;
                const d2 = dx * dx + dz * dz;
                if (d2 < r * r) {
                    if (d2 < 1e-10) {
                        // Centre inside the box: exit along the shallowest axis.
                        const pen = [p.x - b.minX, b.maxX - p.x, p.z - b.minZ, b.maxZ - p.z];
                        const i = pen.indexOf(Math.min(...pen));
                        if (i === 0) p.x = b.minX - r; else if (i === 1) p.x = b.maxX + r;
                        else if (i === 2) p.z = b.minZ - r; else p.z = b.maxZ + r;
                        continue;
                    }
                    const d = Math.sqrt(d2);
                    p.x = cx + (dx / d) * r;
                    p.z = cz + (dz / d) * r;
                    // Remove the velocity component into the surface (slide along it).
                    dx /= d; dz /= d;
                    const vn = this.velocity.x * dx + this.velocity.z * dz;
                    if (vn < 0) { this.velocity.x -= vn * dx; this.velocity.z -= vn * dz; }
                }
            }
            for (const c of this.colliders.circles) {
                const dx = p.x - c.x, dz = p.z - c.z;
                const min = r + c.r;
                const d2 = dx * dx + dz * dz;
                if (d2 < min * min) {
                    const d = Math.sqrt(d2) || 1e-4;
                    p.x = c.x + (dx / d) * min;
                    p.z = c.z + (dz / d) * min;
                    const nx = dx / d, nz = dz / d;
                    const vn = this.velocity.x * nx + this.velocity.z * nz;
                    if (vn < 0) { this.velocity.x -= vn * nx; this.velocity.z -= vn * nz; }
                }
            }
            const b = this.colliders.bounds;
            p.x = THREE.MathUtils.clamp(p.x, b.minX + r, b.maxX - r);
            p.z = THREE.MathUtils.clamp(p.z, b.minZ + r, b.maxZ - r);
            if(Math.abs(p.x-beforeX)+Math.abs(p.z-beforeZ)<1e-8)break;
        }
    }

    apply(dt) {
        const speed = Math.hypot(this.velocity.x, this.velocity.z);
        const moving = THREE.MathUtils.clamp(speed / PLAYER.walkSpeed, 0, 1);
        this.bobWeight += (moving - this.bobWeight) * (1 - Math.exp(-6 * dt));
        this.bobPhase += dt * PLAYER.bobFrequency * Math.PI * 2 * (0.4 + 0.6 * moving);
        const bobY = Math.abs(Math.sin(this.bobPhase / 2)) * 2 - 1;
        const y = PLAYER.eyeHeight + bobY * PLAYER.bobAmplitude * this.bobWeight;
        this.camera.position.set(this.position.x, y, this.position.z);
        this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    }

    dispose() {
        document.removeEventListener('keydown', this.onKeyDown);
        document.removeEventListener('keyup', this.onKeyUp);
        document.removeEventListener('mousemove', this.onMouseMove);
        document.removeEventListener('pointerlockchange', this.onLockChange);
        window.removeEventListener('blur', this.onBlur);
        this.unlock();
    }
}
