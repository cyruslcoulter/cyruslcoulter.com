import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { boxUV } from '../engine/assets.js';

/**
 * Collects static architectural pieces and merges them per material, so a room
 * built from hundreds of parts renders in a few draw calls. Geometry is transformed
 * into world space before merging and given world-scale (metre) UVs.
 */
export class StaticBuilder {
    constructor(name) {
        this.name = name;
        this.buckets = new Map();
    }

    add(geometry, material, { castShadow = true, receiveShadow = true } = {}) {
        const key = material.uuid + (castShadow ? 's' : '') + (receiveShadow ? 'r' : '');
        if (!this.buckets.has(key)) this.buckets.set(key, { material, castShadow, receiveShadow, list: [] });
        // Keep only the attributes every piece shares so merging is always valid.
        for (const name of Object.keys(geometry.attributes)) {
            if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
        }
        if (geometry.index) geometry = geometry.toNonIndexed();
        this.buckets.get(key).list.push(geometry);
        return geometry;
    }

    /** Axis-aligned box from min/max corners with optional bevel radius. */
    box(min, max, material, { radius = 0, grainAxis = null, uvOffset = [0, 0], ...opts } = {}) {
        const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
        const geo = radius > 0
            ? new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(radius, Math.min(...size) / 2 - 1e-4))
            : new THREE.BoxGeometry(size[0], size[1], size[2]);
        geo.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
        boxUV(geo, { grainAxis, offset: uvOffset });
        return this.add(geo, material, opts);
    }

    /** Transform an arbitrary geometry into place and add it. */
    place(geometry, material, matrix, { uv = 'box', grainAxis = null, uvOffset = [0, 0], ...opts } = {}) {
        geometry.applyMatrix4(matrix);
        if (uv === 'box') boxUV(geometry, { grainAxis, offset: uvOffset });
        return this.add(geometry, material, opts);
    }

    build() {
        const group = new THREE.Group();
        group.name = this.name;
        for (const { material, castShadow, receiveShadow, list } of this.buckets.values()) {
            const merged = mergeGeometries(list, false);
            list.forEach((g) => g.dispose());
            merged.computeBoundingSphere();
            const mesh = new THREE.Mesh(merged, material);
            mesh.castShadow = castShadow;
            mesh.receiveShadow = receiveShadow;
            mesh.matrixAutoUpdate = false;
            mesh.name = this.name + ':' + (material.name || material.type);
            group.add(mesh);
        }
        this.buckets.clear();
        return group;
    }
}

/** Flat polygon with holes in a vertical or horizontal plane, UVs in metres. */
export function planeWithHoles(outline, holes = []) {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const geo = new THREE.ShapeGeometry(shape);
    // ShapeGeometry UVs equal the shape coordinates, i.e. already metres.
    return geo;
}

export function rect(x0, y0, x1, y1) {
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
