import * as THREE from 'three';
import { stream } from './model.js';

// Seeded world-space particle volume. Vertical motion, flake flutter and
// wind shear run on the GPU. Only the active instance count changes.
const budgets = { low: 7000, medium: 14000, high: 26000, ultra: 38000 };
export class Precipitation {
    constructor(scene,layer) {
        const g = new THREE.InstancedBufferGeometry();
        const quad = new THREE.PlaneGeometry();
        g.index = quad.index;
        g.setAttribute('position',quad.attributes.position);
        this.random = new THREE.InstancedBufferAttribute(new Float32Array(budgets.ultra*4),4);
        g.setAttribute('aSeed',this.random);
        const u = this.u = {
            uT: { value: 0 }, uSnow: { value: 0 }, uWind: { value: new THREE.Vector2() },
            uOffset: { value: new THREE.Vector2() }, uBrightness: { value: 1 },
        };
        const m = new THREE.ShaderMaterial({
            uniforms: u, transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
            vertexShader: `
                uniform vec2 uWind,uOffset;
                uniform float uT,uSnow;
                attribute vec4 aSeed;
                varying vec2 vUv;
                varying float vAlpha;
                void main(){
                    float r = aSeed.w;
                    float speed = mix(7.2+3.*r,.62+1.16*r,uSnow);
                    vec2 xz = aSeed.xz*60.+uOffset*(.44+.21*r);
                    float y = mod(aSeed.y*30.-uT*speed,30.)-15.;
                    float wave = uT*(1.+r)+aSeed.x*250.;
                    xz += uSnow*.39*vec2(sin(wave),cos(.79*wave));
                    xz = mod(xz,vec2(60.))-30.;
                    vec3 p = vec3(xz.x,y,xz.y);
                    vec4 mv = modelViewMatrix*vec4(p,1.);
                    float dist = length(mv.xyz);
                    vAlpha = smoothstep(6.,8.,-mv.z)*(1.-smoothstep(19.,30.,dist));
                    vAlpha *= (.45+.55*r)*mix(.45,.93,uSnow);
                    vec3 streak = mat3(viewMatrix)*vec3(uWind.x*.5,-speed,uWind.y*.5);
                    float width = max(.009,dist*.00124);
                    mv.xy += position.x*vec2(width,0.);
                    mv.xy += mix(streak.xy*.022*position.y,vec2(0.,width*position.y),uSnow);
                    mv.xy += position.xy*(.014+.044*r*r)*uSnow;
                    vUv = position.xy*2.;
                    gl_Position = projectionMatrix*mv;
                }`,
            fragmentShader: `
                uniform float uBrightness;
                varying vec2 vUv;
                varying float vAlpha;
                void main(){
                    float a = (1.-smoothstep(.08,1.,dot(vUv,vUv)))*vAlpha;
                    if (a<.002) discard;
                    gl_FragColor = vec4(vec3(.84,.91,1.)*uBrightness,a);
                }`,
        });
        this.mesh = new THREE.Mesh(g,m);
        this.mesh.name = 'Precipitation';
        this.mesh.visible = false;
        this.mesh.frustumCulled = false;
        this.mesh.layers.set(layer);
        this.mesh.renderOrder = 7;
        scene.add(this.mesh);
    }
    update(s,quality) {
        const amount = Math.max(s.rain,s.flakes);
        this.mesh.visible = amount > .002;
        if (!this.mesh.visible) return;
        if (this.seed !== s.seed) {
            this.seed = s.seed;
            const rand = stream(s.seed ^ 0xac655);
            for (let i=0;i<this.random.array.length;i++) this.random.array[i]=rand();
            this.random.needsUpdate = true;
        }
        const u = this.u;
        this.mesh.geometry.instanceCount = Math.ceil(budgets[quality]*amount);
        u.uT.value = s.elapsed;
        u.uSnow.value = Number(s.flakes > s.rain);
        u.uWind.value.set(s.wx,s.wz);
        u.uOffset.value.fromArray(s.offset).multiplyScalar(.8);
        u.uBrightness.value = .24 + 1.56*s.energy + s.flash;
    }
    dispose() {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.mesh.removeFromParent();
    }
}
