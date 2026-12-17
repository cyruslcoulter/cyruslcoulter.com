import {gear} from './weapons.js';
import {cell,stairs,ground} from './districts.js';

const meshes=[];
// Positions are relative to the firing hand, in the grip frame. Each
// record starts with a vertex count and signed 16-bit barrel tip XYZ. Each
// vertex has three signed 16-bit coordinates followed by baked RGB.
export function decodeArsenal(bytes){
    const src=new DataView(bytes);
    let i=0;
    for(let id=0;id<16;id++){
        const n=src.getUint32(i,true);i+=4;
        if(n%3||!n||6+n*9>bytes.byteLength-i)throw Error('Invalid armory mesh');
        const muzzle=[0,2,4].map(j=>src.getInt16(i+j,true)*.0001);
        i+=6;
        const data=new Float32Array(n*6);
        let min=Infinity,max=-Infinity,lowerEdge=0,low=Infinity,high=-Infinity;
        for(let k=0;k<data.length;k+=6){
            for(let j=0;j<3;j++,i+=2)data[k+j]=src.getInt16(i,true)*.0001;
            for(let j=3;j<6;j++)data[k+j]=src.getUint8(i++)/255;
            min=Math.min(min,data[k]);max=Math.max(max,data[k]);
            lowerEdge=Math.max(lowerEdge,-data[k+1]);
            low=Math.min(low,data[k+2]);high=Math.max(high,data[k+2]);
        }
        meshes[id]={data,muzzle,center:(min+max)/2,lowerEdge,max,high,low};
    }
    return meshes;
}
export async function loadArsenal(){
    const response=await fetch('./armory.bin');
    if(!response.ok)throw Error('Armory could not load');
    decodeArsenal(await response.arrayBuffer());
}
// Append to Sunmarket's existing actor buffer, including the shadow pass.
// Columns of the transform are forward, right and up respectively.
function append(m,mesh,o,u,v,w,scale,tint=0){
    const a=mesh.data;
    m.reserve(a.length/6*8);
    const d=m.data;
    let k=m.n;
    for(let i=0;i<a.length;i+=6){
        const x=a[i]*scale,y=a[i+1]*scale,z=a[i+2]*scale;
        d[k++]=o[0]+u[0]*x+v[0]*y+w[0]*z;
        d[k++]=o[1]+u[1]*x+v[1]*y+w[1]*z;
        d[k++]=o[2]+u[2]*x+v[2]*y+w[2]*z;
        d[k++]=tint?25:21;d[k++]=0;
        d[k++]=a[i+3]+tint;d[k++]=a[i+4]+tint*.58;d[k++]=a[i+5]+tint*.09;
    }
    m.n=k;
}
export function heldGun(m,b,origin,front,time){
    const gun=gear[b.slots?.[b.slot]],mesh=meshes[gun?.modelId];
    if(!mesh)return;
    const dir=Math.atan2(front[1]-origin[1],front[0]-origin[0]);
    const c=Math.cos(dir),s=Math.sin(dir);
    const kick=Math.max(0,1-(time-(b.shotAt??-1))/.115)*gun.kick;
    const pitch=Math.atan2(front[2]-origin[2],Math.hypot(front[0]-origin[0],front[1]-origin[1]))+.061*kick;
    const u=[c*Math.cos(pitch),s*Math.cos(pitch),Math.sin(pitch)],v=[-s,c,0],w=[-c*u[2],-s*u[2],Math.cos(pitch)];
    const scale=gun.slot===1?.32:.265;
    for(let i=0;i<3;i++)origin[i]-=u[i]*.016*kick;
    append(m,mesh,origin,u,v,w,scale);
    const tip=b.tip??={};
    const [x,y,h]=mesh.muzzle;
    tip.x=origin[0]+scale*(u[0]*x+v[0]*y+w[0]*h);
    tip.y=origin[1]+scale*(u[1]*x+v[1]*y+w[1]*h);
    tip.z=origin[2]+scale*(u[2]*x+v[2]*y+w[2]*h);
    tip.time=time;tip.id=gun.id;
}
export function droppedGun(m,item,time){
    const gun=gear[item.id];
    if(!gun||gun.slot===2)return;
    const mesh=meshes[gun.modelId];
    const pulse=.5+.5*Math.sin(time*3.4);
    const age=Math.max(0,time-item.born),height=Math.max(0,item.height-4.9*age*age);
    const turn=height/item.height,angle=item.face+turn*(item.uid%2?1:-1);
    const c=Math.cos(angle),s=Math.sin(angle);
    if(mesh){
        const roll=turn*1.45,cr=Math.cos(roll),sr=Math.sin(roll);
        const scale=gun.slot===1?.49:.344;
        const k=stairs[cell(item.x,item.y)]*.32;
        const u=[c,s,s*k],v=[-s*sr,c*sr,cr+k*c*sr],w=[s*cr,-c*cr,sr-k*c*cr];
        const surface=k?ground(item.x,item.y):item.z;
        const z=surface+.009+mesh.lowerEdge*scale+height;
        const o=[item.x-c*mesh.center*scale,item.y-s*mesh.center*scale,z-u[2]*mesh.center*scale];
        append(m,mesh,o,u,v,w,scale,item.rare?.23+.24*pulse:0);
    }
    if(item.rare){
        const z=item.z+.23+.024*pulse+height;
        m.ring(item.x,item.y,z,0,.05,.07,0xff9c26,4,22);
        m.ring(item.x,item.y,z+.07,.05,0,.07,0xffed98,4,22);
    }
}
