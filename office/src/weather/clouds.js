import * as THREE from 'three';
import { stream } from './model.js';

// The sky, building shadows and the light meter at the desk sample the same
// advected cloud base. One lattice cell spans 720 m. The second octave shears.
const N = 128;
export function cloudUniforms() {
    const rand = stream(2387);
    const field = Uint8Array.from({ length: N*N }, () => rand()*256);
    const tex = new THREE.DataTexture(field, N, N, THREE.RedFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return { uField: { value: tex }, uDrift: { value: new THREE.Vector2() },
        uCloud: { value: 0 }, uBase: { value: 0 }, uLocal: { value: 1 } };
}
export const CLOUDS = `
uniform sampler2D uField;
uniform vec2 uDrift;
uniform float uCloud, uBase, uLocal;
float lattice(vec2 p) {
    vec2 f = fract(p);
    return texture2D(uField, (floor(p) + f*f*(3.-2.*f) + .5) / 128.).r;
}
float massAt(vec2 p) {
    return .68*lattice(p/720.) + .32*lattice(p/317. + uDrift/3800.);
}
`;
export function coverAtOffice(u, sun) {
    const a = u.uField.value.image.data;
    const get = (x,y) => a[(x & 127) + (y & 127)*N]/255;
    const f = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
    function sample(x,y) {
        const i = Math.floor(x), j = Math.floor(y), t = f(x-i,0,1);
        return lerp(lerp(get(i,j),get(i+1,j),t), lerp(get(i,j+1),get(i+1,j+1),t), f(y-j,0,1));
    }
    const d = u.uDrift.value, h = u.uBase.value / Math.max(.065,sun.y);
    const x = sun.x*h-d.x, z = sun.z*h-d.y;
    const mass = .68*sample(x/720,z/720)+.32*sample(x/317+d.x/3800,z/317+d.y/3800);
    return 1 - .72*f(mass+u.uCloud.value,.85,1.22);
}
