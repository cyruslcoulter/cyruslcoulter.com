import {preferences as pref} from './armory-settings.js';
import {impactSounds} from './armory-audio.js';
import {eye,dist,clamp} from './market-physics.js';
import {ground,roofs,cell,ledgeAt,map,ceiling} from './districts.js';

const foleyRates=[1,1.23,.94,1.06,1,.97,.91,1.08,1.23,1.05,.97,.94,.92,1.12,.86];
export const impactTints={wood:0xc88b4a,metal:0xffc156,glass:0x9af3fa,brick:0xc6744e,stone:0xe5c9a0,
    fabric:0xdfb5ac,dirt:0x99735b,sand:0xfade91,water:0x90def9};
const jitter=()=>Math.random()-.5;
const capMarks=[0,32,96,192],capShells=[0,14,56];
function pool(n){
    const spare=Array.from({length:n},()=>({})),live=[];
    return {live,
        take(limit=n){
            if(!limit)return null;
            const o=live.length>=limit?live.shift():spare.pop();
            live.push(o);return o;
        },
        tick(t,limit=n){
            let j=0;
            for(let i=0;i<live.length;i++){
                const o=live[i];
                if(t>=o.end||i<live.length-limit)spare.push(o);
                else live[j++]=o;
            }
            live.length=j;
        },
        clear(){spare.push(...live);live.length=0;}
    };
}
function floorAt(x,y){
    const i=cell(x,y);
    return map[i]?roofs[i]:Math.max(ground(x,y),ledgeAt(x,y));
}
function bounce(o,dt,sound,trace){
    if(o.rest)return;
    const drag=Math.exp(-dt*(o.rolling?9:.6));
    let x=o.x+o.vx*dt,y=o.y+o.vy*dt;
    if(floorAt(x,o.y)>o.z+.012){x=o.x;o.vx*=-.43;}
    if(floorAt(x,y)>o.z+.012){y=o.y;o.vy*=-.43;}
    o.vx*=drag;o.vy*=drag;o.x=x;o.y=y;o.vz-=9.8*dt;
    o.z+=o.vz*dt;o.angle+=o.spin*dt;
    const roof=ceiling[cell(x,y)],floor=floorAt(x,y)+o.r;
    if(roof&&o.z>roof&&o.vz>0){o.vz*=-.32;o.z=roof-.01;}
    if(o.z<=floor){
        if(o.vz<-.56){
            const surface=trace(x,y,floor+.12,0,0,-1,.2);
            sound(impactSounds[surface?.kind]||'generic_light',o,Math.min(.22,-o.vz*.05),o.shotgun?1.42:2.15);
        }
        o.z=floor;o.vz*=-.34;o.spin*=.73;
        o.rolling=o.vz<.32;o.rest=o.rolling&&Math.hypot(o.vx,o.vy)<.036;
    }
}
export function effects(game,trace,mixer){
    const marks=pool(192),rays=pool(48),brass=pool(56),chips=pool(192),bursts=pool(32);
    const pending=[];
    const sound=(...args)=>mixer()?.play(game.view,...args);
    function cue(p,delay,key,volume,rate=1,reload=false){
        pending.push({p,when:game.t+delay,key,volume,rate,reload,id:p.slots[p.slot],cycle:p.loadCycle});
    }
    function reload(p,g){
        p.loadCycle=(p.loadCycle||0)+1;
        const f=g.slot===1?'pistol':g.id===4||g.id===14?'ak':'rifle';
        const play=(progress,k,v=.39)=>cue(p,g.load*progress,k,v,1,true);
        if(g.id===6||g.id===7||g.id===10){
            for(let i=0;i<3;i++)play((i+.82)/3,'shotgun_shell',.33);
        }else{
            play(.18,f+'_magout');
            play(.62,f+'_magin');
        }
        if(p.emptyLoad)play(.78,g.slot?'pistol_slide':g.group===2?'shotgun_pump':f==='ak'?'ak_rack':'rifle_rack');
    }
    function shot(p,g){
        const t=game.t,c=Math.cos(p.face),s=Math.sin(p.face);
        if(!g.cap){sound('switch',p,.42,.72);return;}
        sound(g.sample,p,g.id===9?.39:.85,foleyRates[g.id]);
        sound(g.slot?'pistol_slide':'rifle_boltdrop',p,.13,1.35);
        const bolt=g.id===10||g.id===11,pump=g.id===6||g.id===7;
        if(bolt){cue(p,.15,'bolt_back',.31,1.35);cue(p,.45,'bolt_fwd',.31,1.55);}
        if(pump)cue(p,.11,'shotgun_pump',.41,1.38);
        if(dist(p,game.view)>32)return;
        const tip=p.tip;
        const use=tip?.id===g.id&&t>=tip.time&&t-tip.time<.075;
        const forward=g.slot?.31:.49;
        const b=bursts.take();
        Object.assign(b,{x:use?tip.x:p.x+c*forward-s*.067,y:use?tip.y:p.y+s*forward+c*.067,
            z:use?tip.z:eye(p)-.073+p.pitch*forward,actor:p.id,t,end:t+.4,power:g.flash,variant:p.shotNumber%5,spin:jitter()*6});
        if(!pref.shells||dist(p,game.view)>14)return;
        const o=brass.take(capShells[pref.shells]);
        const right=1.3+jitter()*.7,front=.24+jitter()*.6;
        const delay=bolt?.31:pump?.18:.012;
        let x=p.x+c*.18-s*.1,y=p.y+s*.18+c*.1;
        const z=eye(p)-.06;
        if(floorAt(x,y)>z){x=p.x;y=p.y;}
        Object.assign(o,{x,y,z,actor:p.id,vx:c*front-s*right,vy:s*front+c*right,vz:1.24+jitter()*.54,
            r:g.group===2?.009:.006,shotgun:g.group===2,length:g.slot?.016:g.group===2?.037:.029,
            spin:16+jitter()*30,angle:jitter()*6,rest:false,rolling:false,t:t+delay,end:t+(pref.shells===1?3:9)});
    }
    function ray(p,g,dx,dy,dz,range,hit,i){
        const t=game.t,z=eye(p),view=game.view;
        const wall=hit?null:trace(p.x,p.y,z,dx,dy,dz,range);
        const d=wall?.d??range,x=p.x+dx*d,y=p.y+dy*d,h=z+dz*d;
        const b=bursts.live.at(-1);
        if(pref.tracers&&b&&b.actor===p.id&&b.t===t&&i<=pref.particles){
            Object.assign(rays.take(),{ax:b.x,ay:b.y,az:b.z,x,y,z:h,t,end:t+.142,actor:p.id,
                duration:clamp(d/(g.group===3?330:220),.039,.102),power:g.flash});
        }
        if(!i&&view!==p&&view!==hit){
            const along=clamp(((view.x-p.x)*dx+(view.y-p.y)*dy+(eye(view)-z)*dz)/(1+dz*dz),0,d);
            const pt={x:p.x+along*dx,y:p.y+along*dy,z:z+along*dz};
            if(along>.9&&Math.hypot(pt.x-view.x,pt.y-view.y,pt.z-eye(view))<.8)sound('switch',pt,.27,1.72);
        }
        if(!wall)return;
        const {kind,nx,ny,nz}=wall,near=dist(view,wall);
        if(!i&&near<23)sound(impactSounds[kind],wall,.31,kind==='water'?.66:1.12);
        if(pref.decals&&kind!=='water'){
            const radius=(.024+.012*Math.random())*(g.rays>1?.7:1)*(kind==='glass'?2.3:1);
            Object.assign(marks.take(capMarks[pref.decals]),wall,{radius,t,end:t+38,spin:Math.random()*6.28});
        }
        if(near>18)return;
        const count=(i?1:2)+pref.particles*(i?1:3);
        for(let j=0;j<count;j++){
            const speed=.5+Math.random()*(kind==='metal'?2.6:1.2);
            const life=.12+Math.random()*.26;
            Object.assign(chips.take([22,48,112,192][pref.particles]),{x,y,z:h,
                dx:nx*speed+jitter()*1.5,dy:ny*speed+jitter()*1.5,dz:nz*speed+jitter()+.58,
                t,end:t+life,kind,dust:j===0,spin:jitter()*6});
        }
    }
    function tick(dt){
        const t=game.t;
        for(let i=pending.length-1;i>=0;i--){
            const a=pending[i],p=a.p;
            if(!p.hp||p.slots[p.slot]!==a.id||a.reload&&(!p.refill||p.loadCycle!==a.cycle)){
                pending.splice(i,1);continue;
            }
            if(t>=a.when){sound(a.key,p,a.volume,a.rate);pending.splice(i,1);}
        }
        brass.tick(t,capShells[pref.shells]);
        marks.tick(t,capMarks[pref.decals]);
        rays.tick(t,pref.tracers?48:0);bursts.tick(t);chips.tick(t);
        for(const o of brass.live)if(t>=o.t)bounce(o,dt,sound,trace);
    }
    function reset(){
        pending.length=0;
        for(const group of [marks,brass,bursts,rays,chips])group.clear();
        mixer()?.stop();
    }
    return {sound,shot,ray,reload,tick,reset,marks:marks.live,brass:brass.live,bursts:bursts.live,rays:rays.live,chips:chips.live};
}
