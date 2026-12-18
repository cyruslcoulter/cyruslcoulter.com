import * as THREE from 'three';
import { DESK } from '../config.js';

/**
 * A plain black push button set into the desk's front-left corner (by the walnut
 * wall). It is the trigger for the concealed door: no label, no light, just a matte
 * puck in a slightly raised bezel that travels 2 mm when pressed.
 */
export function buildDeskButton() {
    const group = new THREE.Group();
    group.name = 'DeskButton';
    const top = 0.74 + 0.003;
    const x = DESK.centre[0] - DESK.length / 2 + 0.09;   // 9 cm in from the wall end
    const z = DESK.centre[1] + DESK.depth / 2 - 0.1;     // 10 cm back from the front edge
    group.position.set(x, top, z);
    const bezelMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.55, metalness: 0.2 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x070708, roughness: 0.75, metalness: 0.0 });
    const bezelGeo = new THREE.CylinderGeometry(0.026, 0.028, 0.005, 40);
    const capGeo = new THREE.CylinderGeometry(0.019, 0.0195, 0.008, 40);
    const bezel = new THREE.Mesh(bezelGeo, bezelMat);
    bezel.position.y = 0.0025;
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 0.006;
    bezel.castShadow = cap.castShadow = true;
    bezel.receiveShadow = cap.receiveShadow = true;
    group.add(bezel, cap);
    let press = 0;
    return {
        group,
        position: group.position,
        press() { press = 1; },
        update(dt) {
            if (press <= 0) return;
            press = Math.max(0, press - dt / 0.22);
            cap.position.y = 0.006 - 0.002 * Math.sin(press * Math.PI);
        },
        dispose() { bezelGeo.dispose(); capGeo.dispose(); bezelMat.dispose(); capMat.dispose(); },
    };
}
