import * as THREE from 'three';
import { buildKeypad,updateKeypadLeds } from './keypad.js';

export const ZONES=['Ceiling cove','Slats','Desk','Monitors','TV halo','Baseboard','Door / hall','Plant','PC interior'];
export const PRESETS=['Off','Warm Study','Mono Accent','Midnight','Full RGB'];
export const EFFECTS=['Static','Breathe','Drift','Flow','Wave','Spectrum'];
const key='calder.studio.v1',tau=2*Math.PI;
const clamp=v=>Math.max(0,Math.min(1,v));
export function white(k){
    const t=k/100;
    return '#'+[255,99.47*Math.log(t)-161.12,t<19?0:138.52*Math.log(t-10)-305.04]
        .map(v=>Math.round(clamp(v/255)*255).toString(16).padStart(2,'0')).join('');
}

// OKLab matrices operate on linear sRGB. Hue travels on the shortest arc.
export function lch(hex){
    const {r,g,b}=new THREE.Color(hex), c=Math.cbrt;
    const l=c(.412221*r+.536333*g+.051446*b),m=c(.211903*r+.6807*g+.107397*b),s=c(.088302*r+.281719*g+.629979*b);
    const a=1.977998*l-2.428592*m+.450594*s,bb=.025904*l+.782772*m-.808676*s;
    return [.210454*l+.793618*m-.004072*s,Math.hypot(a,bb),Math.atan2(bb,a)];
}
export function sample(zone,phase,u,out=new THREE.Color()){
    let [L,C,H]=zone.a;
    const t=phase*zone.dir*(.1+.95*zone.speed), f=zone.fx;
    let gain=1;
    if(f===1)gain=.65+.35*Math.sin(t);
    if(f===2)H+=.349*Math.sin(t*.55);
    if(f===3){
        const [l,c,h]=zone.b,q=.5+.5*Math.sin(t+u*tau);
        L+=(l-L)*q; C+=(c-C)*q; H+=Math.atan2(Math.sin(h-H),Math.cos(h-H))*q;
    }
    if(f===4)gain=.55+.45*Math.sin(t+u*tau);
    if(f===5){H+=t*.7+u*tau;C=.151;L=.72;}
    const a=C*Math.cos(H),b=C*Math.sin(H);
    const l=(L+.396338*a+.215804*b)**3, m=(L-.105561*a-.063854*b)**3,s=(L-.089484*a-1.291486*b)**3;
    return out.setRGB(clamp(4.076742*l-3.307712*m+.23097*s),clamp(-1.26844*l+2.609757*m-.341317*s),clamp(-.004196*l-.703419*m+1.707615*s)).multiplyScalar(gain);
}
function preset(i){
    const levels=[[0,0,0,0,0,0,0,0,0],[.25,0,.11,0,0,0,0,0,0],[.48,.14,.2,.32,.37,.12,.3,.3,0],[.09,0,.11,.15,.18,.12,.08,.14,0],[.57,.28,.44,.68,.65,.44,.55,.55,.22]][i];
    return {master:i!==0,brightness:1,mono:i===2,shared:'#84c9ef',tint:0,preset:PRESETS[i],
        zones:levels.map((v,j)=>({on:v>0,value:v||.25,hex:i===3?'#4784ff':white(2850),end:'#76abfa',temp:2850,fx:i===4?5:0,dir:1,speed:.4}))};
}
const V=(...a)=>new THREE.Vector3(...a);
export class StudioLights{
    constructor(rig){
        this.day={value:1};this.rig=rig;this.time=0;this.custom={};this.config=preset(1);
        try{
            const data=JSON.parse(localStorage.getItem(key));
            if(data?.config?.zones?.length===9){this.custom=data.custom||{};this.config=data.config;}
        }catch{}
        this.linear=ZONES.map(()=>new THREE.Color(0));
        this.bounce=new THREE.Color(0); this.estimate=new THREE.Color(0);this.age=1;
        this.lights=[
            [[-6.9,2.89,1.85],[-6.9,0,1.85],4.6,5.6],
            [[-7.45,1.1,4.51],[-7.45,.72,3.8],2.3,.35],
            [[-9.24,1.45,1.85],[-7,1.45,1.85],2.17,1.22],
            [[-3.6,2.91,.6],[-3.6,0,.6],1.66,1]
        ].map(([p,to,w,h],i)=>{
            const lamp=new THREE.RectAreaLight(0xffffff,0,w,h);
            lamp.position.set(...p);lamp.lookAt(...to);rig.addExternal('suiteLight'+i,lamp);return lamp;
        });
        ZONES.forEach((_,i)=>rig.addCircuit('studio'+i,[]));
        this.sync(false);
    }
    sync(save=true){
        const c=this.config;
        this.tones=c.zones.map((z,i)=>{
            const level=c.master&&z.on?z.value*c.brightness:0;
            const circuit=this.rig.circuits.get('studio'+i);
            circuit.level=circuit.target=level;
            return {...z,level,fx:c.mono?0:z.fx,a:lch(c.mono?c.shared:z.hex),b:lch(z.end)};
        });
        if(save)try{localStorage.setItem(key,JSON.stringify({config:c,custom:this.custom}));}catch{}
    }
    level(i,v){
        const z=this.config.zones[i];
        z.on=v>.001;if(z.on){z.value=clamp(v);this.config.master=true;}
        this.sync();
    }
    use(name){
        const i=PRESETS.indexOf(name);
        this.config=i>=0?preset(i):structuredClone(this.custom[name]);
        this.sync();
    }
    save(name){
        if(!name||PRESETS.includes(name)||Object.hasOwn(Object.prototype,name))return;
        this.config.preset=name;
        this.custom[name]=structuredClone(this.config);this.sync();
    }
    attach(s,m,interactions,sfx){
        this.s=s;
        const keys=ZONES.map((id,i)=>({id:'studio'+i,label:['COVE','SLATS','DESK','MONITORS','TV','BASE','HALL','PLANT','PC'][i]}));
        const pad=this.pad=buildKeypad(m,keys);
        pad.position.set(-4.502,1.2,1.52);pad.rotation.y=-Math.PI/2;
        s.studio.add(pad);
        keys.forEach(({id},i)=>{
            const get=()=>this.config.zones[i];
            interactions.add({id:'key:'+id,distance:1.4,objects:[pad.userData.buttons[i],pad.userData.leds[i]],
                prompt:()=>ZONES[i]+' · '+Math.round(this.rig.level(id)*100)+'%',
                action:()=>{const on=this.rig.level(id)>0;this.level(i,on?0:get().value);sfx.relay(pad.position,!on);},
                wheel:dy=>this.level(i,(get().on?get().value:0)-Math.sign(dy)*.05)});
        });
        this.paths=buildStrips(s,m);
    }
    update(dt,displays,energy){
        if(!this.s)return;
        this.day.value=energy;this.time+=dt; this.age+=dt;
        const colors=this.linear;
        this.tones.forEach((z,i)=>sample(z,this.time,.24,colors[i]).multiplyScalar(z.level));
        if(this.age>=.5){
            this.estimate.setRGB(0,0,0);
            colors.forEach((c,i)=>add(this.estimate,c,[.16,.09,.035,.032,.035,.054,.012,.014,.002][i]));
            this.age=0;
        }
        this.bounce.lerp(this.estimate,1-Math.exp(-dt/.4));
        const [cove,desk,tv,hall]=this.lights;
        add(cove.color.copy(colors[0]),colors[1],.5);
        add(cove.color,sky,.31*energy);
        desk.color.copy(colors[2]).add(colors[3]);
        tv.color.copy(colors[4]);add(hall.color.copy(colors[6]),warm,.32);
        // Sample content only after an image or application changes.
        if(this.image!==displays.wallpaper.texture||!this.ambient){
            this.image=displays.wallpaper.texture;
            this.ambient=displays.averageColor();
        }
        const ambient=this.ambient;
        const power=d=>d.texture?d.level*d.brightness*d.gain:0;
        for(const d of this.s.panels)add(desk.color,d.app?softWhite:ambient,.08*power(d));
        const screen=this.s.wall.display;
        add(tv.color,screen.app?softWhite:ambient,.4*power(screen));
        [cove,desk,tv,hall].forEach((l,i)=>l.intensity=this.s.group.visible?[4.3,1.32,1.35,3.4][i]*(1-.36*energy):0);
        updateKeypadLeds(this.pad,id=>this.rig.level(id));
        if(this.s.group.visible||!this.s.ready){
            if(this.last!==this.tones||this.tones.some(z=>z.level&&z.fx)){
                this.paths(this.tones,this.time);
                this.last=this.tones;
            }
        }
    }
}
const softWhite=new THREE.Color(0x716d62);
const sky=new THREE.Color(0xd9ecff);
const warm=new THREE.Color(white(2850));
function add(o,c,k){o.r+=k*c.r;o.g+=k*c.g;o.b+=k*c.b;return o;}

// Core and two soft falloff bands in one batch, with phase along each run.
// Only the LED core contributes to the 15% bloom term.
function buildStrips(s,m){
    const positions=[],colors=[],nodes=[],totals=Array(9).fill(0);
    function run(i,a,b,spread=[0,-1,0],width=.19){
        const p=V(...a),d=V(...b).sub(p),n=Math.ceil(d.length()/.16),v=V(...spread);
        const edge=(t,w)=>{
            positions.push(...p.clone().addScaledVector(d,t).addScaledVector(v,w).toArray());
            colors.push(0,0,0);
            nodes.push([i,totals[i]+d.length()*t,w===0?4:w<.01?2:w<width?.24:0]);
        };
        for(let k=0;k<n;k++)for(const [u,w] of [[0,.007],[.007,.028],[.028,width]]){
            const l=k/n,h=(k+1)/n;
            edge(l,u);edge(h,u);edge(h,w);edge(l,u);edge(h,w);edge(l,w);
        }
        totals[i]+=d.length();
    }
    const rect=(i,x,X,z,Z,y,dir)=>{
        run(i,[x,y,z],[X,y,z],dir); run(i,[X,y,z],[X,y,Z],dir);
        run(i,[X,y,Z],[x,y,Z],dir); run(i,[x,y,Z],[x,y,z],dir);
    };
    rect(0,-9.293,-4.507,-2.325,4.843,2.944);
    for(const z of [-1.69,.07,1.83,3.59])run(1,[-9.21,2.92,z],[-4.59,2.92,z],[0,0,1],.068);
    for(const z of [4.077,4.594])run(2,[-8.78,.688,z],[-5.82,.688,z]);
    for(let j=0;j<4;j++){
        const x=-6.54-j*.606;
        run(3,[x-.295,4/3,4.846],[x+.295,4/3,4.846],[0,1,0],.32);
        run(3,[x-.295,.9,4.846],[x+.295,.9,4.846]);
    }
    for(const y of [.797,2.104])run(4,[-9.295,y,.73],[-9.295,y,2.97],[0,y>1?1:-1,0],.28);
    for(const z of [.724,2.976])run(4,[-9.295,.81,z],[-9.295,2.09,z],[0,0,z>1?1:-1],.28);
    for(const [x,z,X,Z] of [[-9.28,-2.25,-9.28,4.83],[-9.28,4.83,-4.52,4.83],[-4.52,4.83,-4.52,1.18]])
        run(5,[x,.106,z],[X,.106,Z],[0,1,0],.16);
    rect(6,-4.44,-2.78,.018,1.18,2.926);
    for(const z of [.024,1.176])run(6,[-4.518,.06,z],[-4.518,2.22,z],[0,0,z<.05?-1:1],.075);
    run(7,[-9.294,.11,-2.18],[-9.294,.11,-1.76],[0,1,0],1.55);
    run(8,[-8.75,1.202,4.138],[-8.37,1.202,4.138],[0,-1,0],.22);
    const g=new THREE.BufferGeometry(),attr=new THREE.Float32BufferAttribute(colors,3);
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('color',attr);
    const material=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,side:THREE.DoubleSide,depthWrite:false,blending:THREE.AdditiveBlending});
    material.forceSinglePass=true;
    const strip=new THREE.Mesh(g,material);s.group.add(strip);strip.renderOrder=4;
    for(const x of [-4.26,-2.98]){
        const spot=new THREE.Mesh(new THREE.CylinderGeometry(.034,.034,.016,24),new THREE.MeshBasicMaterial({color:warm.clone().multiplyScalar(2)}));
        spot.position.set(x,2.918,.6);s.hall.add(spot);
    }
    const value=new THREE.Color();
    return (tones,t)=>{
        nodes.forEach(([i,u,k],j)=>{
            const z=tones[i];
            if(!z.level||!k){attr.setXYZ(j,0,0,0);return;}
            const c=sample(z,t,u/totals[i],value);
            const v=z.level*k;
            const intensity=v+(s.bloom?.15:0)*Math.max(0,v-1);
            attr.setXYZ(j,c.r*intensity,c.g*intensity,c.b*intensity);
        });
        attr.needsUpdate=true;
    };
}

// Local diffuse estimate avoids lighting the original office through solid walls.
export function patchBounce(m,lights,extra){
    const list=extra??[m.board,m.floor,m.walnut,m.walnutDesk,m.base,m.rug,m.ceramic,m.plastic,m.tray,m.aluDark,m.rotor,m.brushed,m.powder,m.fins,m.pcb,m.metal,m.rubber];
    for(const a of list){
        const previous=a.onBeforeCompile;
        // Keep earlier patches' keys (hex-tiling, wear): materials with different
        // shader code must not share a program.
        const previousKey=a.customProgramCacheKey.bind(a);
        a.customProgramCacheKey=()=>previousKey()+(a===m.board?'|seams-bounce':'|studio-bounce');
        a.onBeforeCompile=(s,r)=>{
            previous.call(a,s,r);
            s.uniforms.studioDay=lights.day;
            s.uniforms.studioBounce={value:lights.bounce};
            s.uniforms.emitters={value:lights.linear};
            s.fragmentShader='uniform float studioDay; uniform vec3 studioBounce,emitters[9];\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
            vec3 p=vBoxWorld;
            vec3 spill=studioBounce+emitters[0]*exp(-abs(2.97-p.y)*5.)*1.5
                +emitters[5]*exp(-abs(p.y-.1)*4.)*.7
                +emitters[7]*exp(-length((p-vec3(-8.85,.43,-1.95))*vec3(3.,1.3,3.)))*4.
                +emitters[2]*exp(-length((p-vec3(-7.3,.55,4.23))*vec3(.8,2.,2.)))
                +emitters[8]*exp(-12.*distance(p,vec3(-8.56,1.17,4.24)))*5.;
            float vertical=1.-abs((vec4(normal,0.)*viewMatrix).xyz.y);
            vec3 windowLight=vec3(.76,.86,1.)*studioDay*(.21+.21*vertical);
            outgoingLight+=(spill+windowLight)*diffuseColor.rgb;
            // Broad and narrow contact layers, retained on tiers without GTAO.
            if(p.y<.017){
                vec2 q=p.xz;
                float fig=length(q-vec2(-8.85,-1.95));
                float feet=length(abs(q-vec2(-7.30,4.45))-vec2(1.38,.30));
                float chair=length(q-vec2(-7.45,3.60));
                float edge=min(min(abs(p.x+9.30),abs(p.x+4.50)),abs(p.z-4.85));
                float desk=length(max(vec2(0.),abs(q-vec2(-7.30,4.45))-vec2(1.32,.25)));
                outgoingLight*=1.-.55*exp(-max(0.,fig-.155)*17.)-.52*exp(-feet*22.)-.20*exp(-chair*4.)
                    -.29*exp(-edge*14.)-.25*exp(-desk*4.);
            }
            if(abs(p.y-.74)<.001){
                vec2 q=p.xz;
                float tower=length(max(vec2(0.),abs(q-vec2(-8.56,4.233))-vec2(.225,.115)));
                float speaker=length(vec2(min(abs(q.x+6.27),abs(q.x+8.58)),q.y-4.551));
                outgoingLight*=1.-.53*exp(-tower*36.)-.52*exp(-speaker*26.);
            }
            #include <opaque_fragment>`);
        };
    }
}
