import {eye,feet,visible,clamp,dist} from './market-physics.js';
import {squared} from './bot-navigation.js';
import {W,H} from './districts.js';

const radius={step:5.8,sprint:13,creep:1.9,reload:6,jump:7,landing:9,
    gunfire:24,impact:8,explosion:39,melee:4};
const random=()=>Math.random()*2-1;
const stride=8,columns=Math.ceil(W/stride);

// A reusable broad phase for steering, sight and local radio traffic.
export class Neighborhood {
    constructor(){
        this.bins=Array.from({length:columns*Math.ceil(H/stride)},()=>[]);
        this.next=0;
    }
    update(game){
        if(game.t<this.next)return;
        this.next=game.t+.05;
        for(const bin of this.bins)bin.length=0;
        for(const p of game.units)if(p.hp)this.bins[Math.floor(p.x/stride)+columns*Math.floor(p.y/stride)].push(p);
    }
    around(p,r,results){
        results.length=0;
        const x1=Math.max(0,Math.floor((p.x-r)/stride)),x2=Math.min(columns-1,Math.floor((p.x+r)/stride));
        const y1=Math.max(0,Math.floor((p.y-r)/stride)),y2=Math.min(Math.ceil(H/stride)-1,Math.floor((p.y+r)/stride));
        for(let y=y1;y<=y2;y++)for(let x=x1;x<=x2;x++){
            for(const q of this.bins[x+columns*y])if(q!==p&&q.hp&&squared(p,q)<r*r)results.push(q);
        }
        return results;
    }
}

export function remember(list,entry,cap){
    if(list.length===cap)list.shift();
    list.push(entry);
}
export function hear(game,p,event){
    const b=p.brain;
    if(!p.hp||!b||event.id===p.id||event.team===p.team)return;
    const d=dist(p,event);
    const range=(radius[event.type]||8)*event.intensity*b.skill.hearing;
    if(d>range)return;
    const blocked=!visible(p,event,event.z);
    const strength=1-d/(range*(blocked ? .52 : 1));
    if(strength<=0)return;
    const uncertainty=(.5+1.8*(1-strength)+(blocked?1.8:0))*(1.18-b.skill.quality*.6);
    const sound={
        type:event.type,x:clamp(event.x+random()*uncertainty,1,W-1),
        y:clamp(event.y+random()*uncertainty,1,H-1),strength,
        at:game.t,ready:game.t+.08+b.skill.reaction*.42+Math.random()*.13
    };
    remember(b.sounds,sound,9);
    if(event.type==='explosion'||event.type==='impact'||event.type==='gunfire'){
        remember(b.danger,{x:sound.x,y:sound.y,at:game.t},6);
    }
}

// The rest of the brain gets a sample, never the opponent's live transform.
// Only consider moving bodies after the cone test. Partial exposure costs time.
function observe(game,p,q,b,t){
    const dx=q.x-p.x,dy=q.y-p.y,d=Math.hypot(dx,dy)||.001;
    const dot=(dx*b.cos+dy*b.sin)/d;
    if(dot<b.skill.edge||d>b.skill.range)return;
    const h=feet(q),duck=q.duck||0;
    const top=h+.824-duck*.265,chest=h+.56-duck*.176;
    if(Math.abs((top-eye(p))/d-p.pitch)>1.08&&d>1.5)return;
    const head=game.clear(p,q,top),body=game.clear(p,q,chest);
    if(!body&&!head)return;
    const peripheral=dot<.68;
    const hidden=!(head&&body);
    if(!q.flash&&d>14&&(q.duck>.7||peripheral)&&Math.random()<.2)return;
    let record=b.memory.get(q.id);
    if(!record){
        record={id:q.id,at:-Infinity,visible:false};
        b.memory.set(q.id,record);
    }
    const gap=t-record.at,wasVisible=gap<.27;
    const factor=1+Math.max(0,d-6)*.017+(peripheral ? .42 : 0)+(hidden ? .5 : 0);
    if(!wasVisible){
        record.ready=t+b.skill.reaction*factor;
        record.vx=record.vy=0;
    }else if(gap>0){
        record.vx=clamp((q.x-record.x)/gap,-3.48,3.48);
        record.vy=clamp((q.y-record.y)/gap,-3.48,3.48);
    }
    Object.assign(record,{x:q.x,y:q.y,z:body?chest:top,head:head?top:chest,
        at:t,visible:true,partial:hidden,protected:game.protected?.(q)??false,
        distracted:Math.cos(q.face)*dx+Math.sin(q.face)*dy>0,shooting:!!q.flash,
        weak:!!q.hit||!!q.refill});
}

// Dive TargetSystem.update and Yuka MemorySystem.getValidMemoryRecords,
// adapted for sampled positions, threat weighting and decaying evidence.
// MIT notices in solstice-licenses.md.
function chooseContact(p,b,t){
    const {visibleRecords,remembered}=b;
    visibleRecords.length=remembered.length=0;
    for(const [id,record] of b.memory){
        if(t-record.at>b.skill.memory){b.memory.delete(id);continue;}
        if(record.visible&&!record.protected)visibleRecords.push(record);
        else if(!record.protected)remembered.push(record);
    }
    let minDistance=Infinity,current=null;
    for(const r of visibleRecords){
        const opportunity=b.traits.opportunity*((r.distracted ? .4 : 0)+(r.weak ? .6 : 0));
        const weight=1+opportunity+(r.shooting ? .4 : 0)+(r.id===b.focus?.id ? .52 : 0);
        const distance=squared(p,r)/weight;
        if(distance<minDistance){minDistance=distance;current=r;}
    }
    if(!current){
        let last=-Infinity;
        for(const r of remembered)if(r.at>last){current=r;last=r.at;}
    }
    return current;
}
function callout(game,p,b){
    const focus=b.focus;
    if(game.ffa||!focus?.visible||game.t<b.acquire||game.t<b.radioAt)return;
    b.radioAt=game.t+1.3+Math.random()*1.3;
    for(const q of b.neighbors){
        if(!q.brain||q.team!==p.team||squared(p,q)>14**2||Math.random()>.84)continue;
        const eta=game.t+.35+Math.random()*.55;
        remember(q.brain.sounds,{x:focus.x+random(),y:focus.y+random(),at:game.t,ready:eta,
            strength:.84,type:'ally'},9);
    }
}
export function scan(game,p,space){
    const b=p.brain,t=game.t;
    b.cos=Math.cos(p.face);b.sin=Math.sin(p.face);
    for(const r of b.memory.values())r.visible=false;
    space.around(p,b.skill.range+.24,b.neighbors);
    // Retain only teammates after the sensor pass. Enemy transforms never
    // enter the planner or the motion controller between observations.
    let friends=0;
    for(const q of b.neighbors){
        if(q.team!==p.team)observe(game,p,q,b,t);
        else b.neighbors[friends++]=q;
    }
    b.neighbors.length=friends;
    const current=chooseContact(p,b,t);
    if(current?.id!==b.focus?.id){
        b.acquire=Math.max(current?.ready||0,t+b.skill.reaction*(b.focus?.visible ? .75 : 1));
        b.nextDecision=t;
        b.burst=0;
    }
    b.focus=current;
    if(current)b.acquire=Math.max(b.acquire,current.ready);
    p.target=current?.visible&&t>=b.acquire?current:null;
    callout(game,p,b);
    b.clue=null;
    let best=.05;
    for(const sound of b.sounds){
        const age=t-sound.at;
        if(sound.ready>t||age>5||sound.checked)continue;
        if(squared(sound,p)<1.5){sound.checked=true;continue;}
        const confidence=(sound.strength+.28)*(1-age/5);
        if(confidence>best){b.clue=sound;best=confidence;}
    }
    while(b.sounds.length&&t-b.sounds[0].at>6)b.sounds.shift();
    while(b.danger.length&&t-b.danger[0].at>11)b.danger.shift();
    // Throttle equipment queries separately. The bot remembers only a snapshot.
    if(t>=b.gearAt){
        b.gearAt=t+.35;
        for(const [id,r] of b.items)if(t-r.at>9||squared(r,p)<1)b.items.delete(id);
        for(const item of game.ground.items){
            if(squared(item,p)>100)continue;
            if((item.x-p.x)*b.cos+(item.y-p.y)*b.sin<.1||!game.clear(p,item,item.z+.12))continue;
            b.items.set(item.uid,{uid:item.uid,kind:item.kind,id:item.id,x:item.x,y:item.y,at:t,
                loaded:item.ammo+item.reserve>0,rare:item.rare});
        }
    }
}
