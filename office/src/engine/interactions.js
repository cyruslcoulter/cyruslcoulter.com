import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

/**
 * Centralised object interaction.
 *
 * Every interactive thing registers once:
 *   interactions.add({ id, objects, distance, prompt(hit) -> string|null, action(hit), wheel?(dy) })
 * Each frame (while exploring) one ray is cast from the crosshair against all solid
 * interior geometry. Only the *nearest* solid surface counts, so nothing can be used
 * through a wall, the glass, a monitor or the desk. Geometry is BVH-accelerated
 * (three-mesh-bvh), which keeps the cast well under 0.1 ms on the merged room meshes.
 */
export class InteractionSystem {
    constructor(camera, occluders, ui) {
        this.camera = camera;
        this.roots = occluders;            // groups whose meshes block the ray
        this.ui = ui;
        this.targets = [];
        this.byObject = new Map();
        this.raycaster = new THREE.Raycaster();
        this.raycaster.firstHitOnly = true;
        this.raycaster.far = 3.4;
        this.centre = new THREE.Vector2(0, 0);
        this.current = null;
        this.hit = null;
        this.accum = 0;
        this.meshes = [];
        this.bvh = [];
        this.refreshMeshes();
    }

    /** Collect solid meshes and build BVHs (glass, decals and foliage cards are skipped). */
    async prepare(root,next) {
        const meshes=[];
        root.traverse(o=>{if(o.isMesh&&!o.material?.transparent&&!o.material?.alphaTest)meshes.push(o);});
        let start=performance.now();
        for(const {geometry:g} of meshes){
            if(!g.boundsTree){
                g.computeBoundsTree=computeBoundsTree;
                g.disposeBoundsTree=disposeBoundsTree;
                g.computeBoundsTree();
                this.bvh.push(g);
            }
            if(performance.now()-start>1.8){await next();start=performance.now();}
        }
    }

    refreshMeshes() {
        this.meshes = [];
        for (const root of this.roots) root.traverse((o) => {
            if (!o.isMesh || !o.geometry?.attributes?.position) return;
            const mat = Array.isArray(o.material) ? o.material[0] : o.material;
            if (mat?.transparent || mat?.alphaTest > 0) return;
            if (!o.geometry.boundsTree) {
                o.geometry.computeBoundsTree = computeBoundsTree;
                o.geometry.disposeBoundsTree = disposeBoundsTree;
                o.geometry.computeBoundsTree();
                this.bvh.push(o.geometry);
            }
            o.raycast = acceleratedRaycast;
            this.meshes.push(o);
        });
    }

    add(target) {
        target.distance ??= 1.8;
        this.targets.push(target);
        for (const o of target.objects) o.traverse((c) => this.byObject.set(c, target));
        return target;
    }

    targetOf(object) {
        for (let o = object; o; o = o.parent) {
            const t = this.byObject.get(o);
            if (t) return t;
        }
        return null;
    }

    /** Update the hovered target; ~30 Hz is plenty for a prompt. */
    update(dt, enabled) {
        this.accum += dt;
        if (!enabled) { this.set(null, null); return; }
        if (this.accum < 1 / 30) return;
        this.accum = 0;
        this.raycaster.setFromCamera(this.centre, this.camera);
        const hits = this.raycaster.intersectObjects(this.meshes.filter((m) => isVisible(m)), false);
        const h = hits[0];
        const t = h ? this.targetOf(h.object) : null;
        if (t && h.distance <= t.distance && (t.enabled?.() ?? true)) this.set(t, h);
        else this.set(null, null);
    }

    set(target, hit) {
        this.hit = hit;
        const label = target ? target.prompt(hit) : null;
        this.current = label ? target : null;
        this.ui.prompt(label, label && target.altPrompt ? target.altPrompt(hit) : null);
    }

    /** E pressed. */
    activate() {
        if (!this.current) {
            // Targets with no prompt (a concealed touch latch) still respond to a press.
            const t = this.silentProbe();
            if (t?.silent && (t.enabled?.() ?? true) && this.hitDistance <= t.distance) { t.action(this.hit); return true; }
            return false;
        }
        this.current.action(this.hit);
        this.refresh();
        return true;
    }

    /** Q: the target's secondary action, if it has one (e.g. display power). */
    alternate() {
        if (!this.current?.alt) return false;
        this.current.alt(this.hit);
        this.refresh();
        return true;
    }

    refresh() {
        const t = this.current;
        if (t) this.ui.prompt(t.prompt(this.hit), t.altPrompt ? t.altPrompt(this.hit) : null);
    }

    /** A fresh cast for actions on targets that show no prompt. */
    silentProbe() {
        this.raycaster.setFromCamera(this.centre, this.camera);
        const h = this.raycaster.intersectObjects(this.meshes.filter((m) => isVisible(m)), false)[0];
        this.hit = h || null;
        this.hitDistance = h?.distance ?? Infinity;
        return h ? this.targetOf(h.object) : null;
    }

    wheel(dy) {
        if (this.current?.wheel) { this.current.wheel(dy); this.refresh(); return true; }
        return false;
    }

    dispose() {
        for (const g of this.bvh) g.disposeBoundsTree?.();
        this.targets = [];
        this.byObject.clear();
        this.ui.prompt(null);
    }
}

function isVisible(o) {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
}
