import * as THREE from 'three';
import { ROOM, ENTRANCE } from '../config.js';

export const KEYS = [
    { id: 'cove', label: 'PERIMETER', name: 'perimeter lighting' },
    { id: 'spots', label: 'SPOTS', name: 'spotlights' },
    { id: 'slats', label: 'SLATS', name: 'slat ceiling light' },
    { id: 'desk', label: 'DESK', name: 'desk lighting' },
    { id: 'tint', label: 'GLASS', name: 'glass tint' },
];

/**
 * Lighting keypad beside the entrance: a dark anodised plate with engraved labels,
 * one button per zone plus electrochromic glass, and a pin-prick status LED for each.
 * E switches a zone; the scroll wheel dims it while you look at its button.
 */
export function buildKeypad(m,keys=KEYS) {
    const group = new THREE.Group();
    group.name = 'LightingKeypad';
    const x = ENTRANCE.centreX + ENTRANCE.width / 2 + 0.24, y = 1.18, z = ROOM.maxZ;
    group.position.set(x, y, z);
    group.rotation.y = Math.PI;          // face into the room (-z)
    const W = 0.12, H = .041*keys.length;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.007), m.aluDark);
    plate.position.z = 0.0035;
    plate.castShadow = true;
    group.add(plate);

    // Engraved labels: one small canvas decal on the plate face.
    const c = document.createElement('canvas');
    c.width = 256; c.height = 90*keys.length;
    const g = c.getContext('2d');
    g.font = '500 22px "Helvetica Neue", Inter, system-ui, sans-serif';
    g.fillStyle = 'rgba(205,203,198,0.85)';
    g.textBaseline = 'middle';
    const rowY = (i) => (i + 0.5) / keys.length;
    keys.forEach((k, i) => g.fillText(k.label, 18, c.height * (0.08 + rowY(i) * 0.84)));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const labelMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, metalness: 0.2, depthWrite: false });
    const labels = new THREE.Mesh(new THREE.PlaneGeometry(W, H), labelMat);
    labels.position.z = 0.0072;
    group.add(labels);

    const buttons = [], leds = [];
    const btnGeo = new THREE.BoxGeometry(0.036, 0.024, 0.006);
    const ledGeo = new THREE.CircleGeometry(0.0016, 12);
    keys.forEach((k, i) => {
        const by = H / 2 - H * (0.08 + rowY(i) * 0.84);
        const b = new THREE.Mesh(btnGeo, m.brushed);
        b.position.set(W / 2 - 0.028, by, 0.009);
        b.castShadow = true;
        b.userData.key = k.id;
        group.add(b);
        buttons.push(b);
        const ledMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
        const led = new THREE.Mesh(ledGeo, ledMat);
        led.position.set(W / 2 - 0.054, by, 0.0074);
        group.add(led);
        leds.push(led);
    });
    group.userData = { buttons, leds, textures: [tex], materials: [labelMat, ...leds.map((l) => l.material)], geometries: [btnGeo, ledGeo] };
    return group;
}

/** Light each LED warm when its zone is on. */
export function updateKeypadLeds(group, levelOf) {
    group.userData.leds.forEach((led, i) => {
        const v = levelOf(group.userData.buttons[i].userData.key);
        led.material.color.setRGB(2.2, 1.4, 0.6).multiplyScalar(v > 0.01 ? 0.35 + 0.65 * v : 0);
    });
}
