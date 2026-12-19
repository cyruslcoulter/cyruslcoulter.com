import * as THREE from 'three';
import { DESK, CHAIR, DISPLAY, PLANT, ROOM, RUG } from '../config.js';
import { bindModelMaterials } from '../engine/materials.js';

/**
 * Places the Blender-built furnishings. Each loader returns its root so the scene
 * can stream them in independently (desk first: it is in view from the spawn).
 */
export async function loadFurnishings(assets, m, scene, displays, colliders, anchors) {
    const group = new THREE.Group();
    group.name = 'Furnishings';
    scene.add(group);
    const rugTop = anchors.rugTop ?? RUG.thickness;

    const [desk, chair, tv, plant] = await Promise.all([
        assets.model('desk_set'), assets.model('chair'), assets.model('television'), assets.model('plant'),
    ]);

    // Desk set: user side faces +z; the window is to the north (-z).
    for (const root of [desk, chair, tv, plant]) bindModelMaterials(root, m);
    // Legs settle slightly into the wool pile, as they would under load.
    desk.position.set(DESK.centre[0], 0.003, DESK.centre[1]);
    group.add(desk);
    const left = meshOf(desk.getObjectByName('MonitorLeft_screen'));
    const right = meshOf(desk.getObjectByName('MonitorRight_screen'));
    if (left) displays.register('monitor-left', left, { nits: 160, aspect: 16 / 9 });
    if (right) displays.register('monitor-right', right, { nits: 160, aspect: 16 / 9 });
    colliders.boxes.push({
        minX: DESK.centre[0] - DESK.length / 2 - 0.01, maxX: DESK.centre[0] + DESK.length / 2 + 0.01,
        minZ: DESK.centre[1] - DESK.depth / 2 - 0.01, maxZ: DESK.centre[1] + DESK.depth / 2 + 0.06,
    });

    // Chair pulled out slightly, turned toward the desk (model faces +z, rotate to face -z).
    chair.position.set(CHAIR.position[0], rugTop - 0.004, CHAIR.position[1]);
    chair.rotation.y = Math.PI + CHAIR.yaw;
    group.add(chair);
    colliders.circles.push({ x: CHAIR.position[0], z: CHAIR.position[1] + 0.02, r: 0.36 });

    // Wall display: flush in the concrete niche, screen toward the room (-z).
    tv.scale.set(DISPLAY.scale, DISPLAY.scale, 1);
    tv.position.set(DISPLAY.centreX, DISPLAY.centreY, ROOM.maxZ + 0.013);
    tv.rotation.y = Math.PI;
    group.add(tv);
    const tvScreen = meshOf(tv.getObjectByName('tv_screen'));
    if (tvScreen) displays.register('wall', tvScreen, { nits: 220, aspect: DISPLAY.activeWidth / DISPLAY.activeHeight, panel: 'oled' });

    // Bird of paradise in the glass corner, turned so its fullest side faces the room.
    plant.position.set(PLANT.position[0], 0, PLANT.position[1]);
    plant.rotation.y = 2.3;
    group.add(plant);
    colliders.circles.push({ x: PLANT.position[0], z: PLANT.position[1], r: 0.42 });

    group.traverse((o) => {
        if (o.isMesh) {
            o.matrixAutoUpdate = true;
            if (o.material?.transparent) o.castShadow = false;
        }
    });
    return { group, desk, chair, tv, plant };
}

/** glTF nodes may wrap their mesh in a group; return the first mesh inside. */
function meshOf(node) {
    if (!node || node.isMesh) return node;
    let found = null;
    node.traverse((o) => { if (!found && o.isMesh) found = o; });
    return found;
}
