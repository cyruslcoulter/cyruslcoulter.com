import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GLAZING, ROOM, STUDIO } from '../config.js';
import { stream } from './model.js';

// Resolve the HDR city before clearing depth for the room. Never sample the
// active framebuffer or include furniture in the light bent by a drop.
export class CityCopy extends Pass {
    constructor() {
        super();
        this.enabled = this.needsSwap = false;
        this.target = new THREE.WebGLRenderTarget(1,1,{ type: THREE.HalfFloatType, depthBuffer:false });
        this.quad = new FullScreenQuad(new THREE.MeshBasicMaterial({ depthTest:false, depthWrite:false }));
        this.quad.material.map = this.target.texture;
    }
    setSize(w,h) { this.target.setSize(w,h); }
    render(renderer,write,read) {
        this.quad.material.map = read.texture;
        renderer.setRenderTarget(this.target);
        this.quad.render(renderer);
        renderer.setRenderTarget(read);
    }
    dispose() {
        this.quad.material.dispose();
        this.quad.dispose();
        this.target.dispose();
    }
}

const maxDrops = 11000;
const { northPanels, eastPanels, headHeight, sillHeight } = GLAZING;
const original = northPanels + eastPanels;
const panels = original+4;
const height = ROOM.height-headHeight-sillHeight;
const width = i => i>=original?1.2:i<northPanels ? (ROOM.maxX-ROOM.minX)/northPanels : (ROOM.maxZ-ROOM.minZ)/eastPanels;
const wind = (s,i) => i<northPanels||i>=original ? s.wx : s.wz;
const facing = (s,i) => i<northPanels||i>=original ? s.wz : -s.wx;
const flow = (d,y) => y*d.slope+.0021*Math.sin(35*y+d.phase)+.0011*Math.cos(83*y+d.phase);

// Exterior beads and rivulets in physical panel coordinates, in metres. Large
// drops drain along winding tracks and collect smaller pinned drops en route.
export class WindowWater {
    constructor(scene) {
        const g = new THREE.InstancedBufferGeometry();
        const quad = new THREE.PlaneGeometry(1,1);
        g.index = quad.index;
        g.setAttribute('position',quad.attributes.position);
        this.bead = new THREE.InstancedBufferAttribute(new Float32Array(maxDrops*4),4).setUsage(THREE.DynamicDrawUsage);
        this.path = new THREE.InstancedBufferAttribute(new Float32Array(maxDrops*4),4).setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aDrop',this.bead);
        g.setAttribute('aPath',this.path);
        const u = this.u = { uCity: { value:null }, uEnergy: { value:1 } };
        const m = new THREE.ShaderMaterial({
            uniforms:u, transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
            vertexShader:`
                attribute vec4 aDrop, aPath;
                varying vec4 vPath, vShape;
                varying vec2 vLocal;
                float line(float y) { return y*aPath.y+.0021*sin(35.*y+aPath.z)+.0011*cos(83.*y+aPath.z); }
                void main() {
                    float r = aDrop.z, trail = aPath.x, y = aDrop.y;
                    bool studio = aDrop.w >= ${original}.;
                    bool east = !studio && aDrop.w >= ${northPanels}.;
                    float x = aDrop.x+line(y);
                    vec2 size = vec2(2.*r,2.6*r+trail);
                    if (trail > .0) size.x += .014+2.*abs(trail*aPath.y);
                    vLocal = position.xy*size+vec2(0.,trail*.5);
                    vec2 p = vec2(x,y)+vLocal;
                    vec3 world = studio?vec3(p.x,p.y,${STUDIO.minZ-.009}):east ? vec3(${ROOM.maxX+.009},p.y,p.x) : vec3(p.x,p.y,${ROOM.minZ-.009});
                    vPath = aPath;
                    vShape = vec4(r,y,line(y),east?1.:0.);
                    gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
                }`,
            fragmentShader:`
                uniform sampler2D uCity;
                uniform float uEnergy;
                varying vec4 vPath, vShape;
                varying vec2 vLocal;
                void main() {
                    float y = vShape.y+vLocal.y, r = vShape.x;
                    float l = y*vPath.y+.0021*sin(35.*y+vPath.z)+.0011*cos(83.*y+vPath.z);
                    vec2 p = vLocal/vec2(r,r*1.29);
                    float bead = length(p), tail = 2.;
                    if(vLocal.y>0. && vLocal.y<vPath.x) {
                        float taper = 1.-vLocal.y/vPath.x;
                        tail = abs(vLocal.x-l+vShape.z)/(r*(.115+.31*taper));
                    }
                    float d = min(bead,tail);
                    if(d>1.) discard;
                    vec2 slope = bead<=tail ? p : vec2(sign(vLocal.x-l+vShape.z)*tail,.15);
                    vec2 uv = gl_FragCoord.xy/vec2(textureSize(uCity,0));
                    vec3 refractCol = texture2D(uCity,clamp(uv-.021*slope,vec2(.001),vec2(.999))).rgb;
                    float glint = pow(max(0.,1.-length(slope-vec2(-.32,.54))),9.);
                    float alpha = (1.-smoothstep(.71,1.,d))*vPath.w*(bead<=tail?.9:.48);
                    vec3 c = refractCol*(.72+.38*slope.y)+vec3(.83,.92,1.)*uEnergy*(glint*1.65+.07*d);
                    gl_FragColor = vec4(c,alpha);
                }`,
        });
        this.mesh = new THREE.Mesh(g,m);
        this.mesh.name = 'Water on outer glazing';
        this.mesh.visible = false;
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 9;
        scene.add(this.mesh);
        this.drops = [];
        this.tick = 0;
    }

    spawn(s,i,warm) {
        const r = this.rand;
        const w = width(i), x0 = i<northPanels ? ROOM.minX : ROOM.minZ;
        const start = i>=original?-9.3+(i-original)*1.2:x0+(i<northPanels ? i : i-northPanels)*w;
        const x = start+.052+(w-.104)*r();
        const y = sillHeight+.02+(height-.04)*r();
        const radius = .00145+.0052*r()**3;
        const d = { i,x,y,r:radius, start, phase:r()*6.28, slope:-wind(s,i)*.003, v:0,
            age:warm ? r()*6 : 0, length:0, life:12+r()*38 };
        d.x -= flow(d,y);
        if (warm && radius > .0053) d.length = Math.min(.26*r(),ROOM.height-headHeight-y);
        this.drops.push(d);
    }

    update(s,dt,quality,pass,reset) {
        const limit = quality==='low' ? 4400 : quality==='medium' ? 7200 : maxDrops;
        const fresh = reset || this.seed !== s.seed;
        if (fresh) {
            this.seed = s.seed;
            this.rand = stream(s.seed ^ 88078);
            this.drops.length = 0;
            this.tick = 0;
        }
        this.u.uCity.value = pass.target.texture;
        this.u.uEnergy.value = .23+s.energy+s.flash;
        this.tick += dt;
        if (fresh || this.tick >= 1/(quality==='low'?20:30)) {
            if (s.rain || this.drops.length) this.advance(s, Math.min(.1,this.tick),limit,fresh);
            this.tick = 0;
        }
        pass.enabled = this.mesh.visible = this.drops.length>0;
    }

    advance(s,dt,limit,fresh) {
        for (let i=0;i<panels;i++) {
            const exposure = .59+.41*Math.tanh(facing(s,i)/6)+.065*Math.cos(i*5.3);
            const count = s.rain*limit/panels*exposure*(fresh ? .89 : dt*.11);
            for (let j=Math.floor(count+this.rand());j>0 && this.drops.length<limit;j--) this.spawn(s,i,fresh);
        }
        const grid = new Map();
        let n = 0;
        for (const d of this.drops) {
            d.age += dt;
            const move = Math.max(0,d.r-.0049);
            d.v += (Math.min(.43,move*183)-d.v)*(1-Math.exp(-dt*6));
            d.y -= d.v*dt;
            d.length = Math.min(.38, (d.length+d.v*dt)*Math.exp(-dt*1.7));
            const x = d.x+flow(d,d.y);
            if (d.age>d.life || d.y<sillHeight+.012 || x<d.start+.03 || x>d.start+width(d.i)-.03) continue;
            const cell = d.i*100000+Math.floor((x+3)*100)*320+Math.floor(d.y*100);
            const a = grid.get(cell);
            if (a && (a.x+flow(a,a.y)-x)**2+(a.y-d.y)**2<(a.r+d.r)**2) {
                a.r = Math.min(.009,Math.cbrt(a.r**3+d.r**3));
                continue;
            }
            grid.set(cell,d);
            this.drops[n++] = d;
        }
        this.drops.length = n;
        this.drops.forEach((d,i) => {
            this.bead.setXYZW(i,d.x,d.y,d.r,d.i);
            this.path.setXYZW(i,d.length,d.slope,d.phase,Math.min(1,d.age*4,(d.life-d.age)*1.7));
        });
        this.bead.needsUpdate = this.path.needsUpdate = true;
        this.mesh.geometry.instanceCount = n;
    }
    dispose() {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.mesh.removeFromParent();
        this.drops.length = 0;
    }
}
