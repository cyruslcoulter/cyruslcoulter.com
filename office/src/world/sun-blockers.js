import * as THREE from 'three';

/**
 * Shadow-only volumes that keep daylight out of the rooms except through glass.
 *
 * The rooms are built from thin finish boards that meet edge to edge. In a shadow
 * map (finite texel size, plus the normal bias that prevents acne) the hairline
 * cracks where boards meet at corners, wall bases and door pockets let thin shafts
 * of sun through: a bright wedge across the floor in the afternoon, when the sun is
 * on the solid south-west side. Real buildings have solid wall mass and a structural
 * slab there; these boxes stand in for it. They sit wholly outside every interior
 * volume (seen only through a hairline crack, if at all) and leave the north and
 * east glazing clear.
 */
export function addSunBlockers(scene) {
    // Dark, matte and opaque: what you'd see through a crack in a real wall. The
    // reflection probes also capture it, so a polished floor reflects wall mass
    // through gaps under doors and at wall bases instead of the bright sky behind.
    const material = new THREE.MeshBasicMaterial({ color: 0x050505 });
    material.name = 'sunBlocker';
    const group = new THREE.Group();
    group.name = 'Sun blockers';
    const Y0 = -0.3, Y1 = 3.9, ROOF = 3.32;
    // [x0, x1, z0, z1, y0, y1]. Interiors kept clear: Office 1 [-2.7,2.7]x[-2.4,2.4]
    // (soffit slot to 3.16), passage [-4.5,-2.7]x[0,1.2], door pockets
    // [-2.85,-2.7]x[1.2,2.4], [-3.135,-2.7]x[-.23,0], [-4.5,-4.075]x[1.2,1.43],
    // Office 2 [-9.3,-4.5]x[-2.4,4.85] (ceiling 3.0, slab to 3.3).
    const boxes = [
        [-9.7, 3.1, -2.85, 5.25, ROOF, Y1],      // roof over everything
        [-9.7, -9.34, -2.45, 5.25, Y0, ROOF],    // Office 2 west wall
        [-9.7, -4.46, 4.89, 5.25, Y0, ROOF],     // Office 2 south wall
        [-4.46, -2.89, 1.47, 5.25, Y0, ROOF],    // mass south of the passage
        [-2.89, 3.1, 2.44, 5.25, Y0, ROOF],      // Office 1 south wall (and below the pocket)
        [-4.46, -2.74, -2.45, -0.27, Y0, ROOF],  // mass north of the passage
        [-4.46, -3.17, -0.27, -0.03, Y0, ROOF],  // passage north wall, clear of its pocket
        [-4.04, -2.89, 1.24, 1.47, Y0, ROOF],    // passage south wall, clear of both pockets
    ];
    for (const [x0, x1, z0, z1, y0, y1] of boxes) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
        mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        group.add(mesh);
    }
    group.updateMatrixWorld(true);
    scene.add(group);
    return group;
}
