import {W,H,map,roofs,ceiling,cell,ground,groundAt,ledgeAt,adjacent,paths,sites} from './districts.js';
export {W,H,map,sites};
export const roundSeconds=115, shrineSeconds=45;
export const buySeconds=round=>round===1||round===4?45:30;
export const difficulties={
    Easy:{reaction:1.15,chance:.37,delay:.78},
    Normal:{reaction:.78,chance:.53,delay:.60},
    Hard:{reaction:.48,chance:.68,delay:.47},
    Expert:{reaction:.32,chance:.81,delay:.38}
};
export const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const angle=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const key=p=>cell(p.x,p.y);
const rand=()=>Math.random()-.5;
export const sides=['Sun','Moon'];
export const goal=['Hold E at A or B to light a shrine. Protect it until sunrise.','Guard A and B. Hold E at a lit shrine to extinguish it.'];
export const feet=p=>groundAt(p)+(p.jump||0)+(p.perch||0);
export const eye=p=>p.eye??(feet(p)+.79-(p.duck||0)*.31);

// Traverse only the cells between the two entities. Test the entire vertical
// interval inside each cell so a balcony, roof or stair can block the segment.
export function visible(p,b,z=feet(b)+.65){
    const start=eye(p),dx=b.x-p.x,dy=b.y-p.y;
    let x=p.x|0,y=p.y|0;
    const ix=dx<0?-1:1,iy=dy<0?-1:1;
    const sx=1/Math.max(.000001,Math.abs(dx)),sy=1/Math.max(.000001,Math.abs(dy));
    let ax=(dx<0?p.x-x:x+1-p.x)*sx,ay=(dy<0?p.y-y:y+1-p.y)*sy;
    let t=0;
    while(t<1){
        const k=y*W+x,end=Math.min(1,ax,ay);
        const lo=start+(z-start)*t,hi=start+(z-start)*end;
        const low=Math.min(lo,hi),high=Math.max(lo,hi);
        if(low<(map[k]?roofs[k]:ground(x+.5,y+.5))||
            (ceiling[k]&&low<ceiling[k]+.18&&high>ceiling[k]))return false;
        if(ax<ay){x+=ix;ax+=sx;}else{y+=iy;ay+=sy;}
        t=end;
    }
    return true;
}
export function move(p,dx,dy){
    const free=(x,y)=>{
        const a=cell(x-.2,y-.2), b=cell(x+.2,y-.2), c=cell(x-.2,y+.2), d=cell(x+.2,y+.2);
        const k=key(p);
        return adjacent(k,a)&&adjacent(k,b)&&adjacent(k,c)&&adjacent(k,d);
    };
    if(free(p.x+dx,p.y))p.x+=dx;
    if(free(p.x,p.y+dy))p.y+=dy;
}

// Resolve the player's feet independently of the navigation grid. Only short
// props, the rim of the fountain and balcony sills support a landing.
function support(x,y){
    const i=cell(x,y);
    if(map[i]===4&&Math.hypot(x-9,y-19)<.45)return Infinity;
    if(map[i]===2||map[i]===4||roofs[i]===Math.fround(1.94))return roofs[i];
    return Infinity;
}
function locomotion(p,dt,dx,dy,jump){
    let z=feet(p),air=!!p.jump;
    if(jump&&!p.jumpHeld&&!air){p.vertical=4.95;air=true;p.zoom=false;}
    p.jumpHeld=!!jump;
    let vz=p.vertical-9.8*dt;
    let next=z+(vz+p.vertical)*dt*.5;
    const clearance=.965-p.duck*.27;
    // Test a footprint so the player can step off a crate without snapping
    // down or phasing into its side.
    function bounds(x,y){
        let low=0,high=Infinity;
        for(const a of [x-.175,x+.175])for(const b of [y-.175,y+.175]){
            const k=cell(a,b);
            if(ceiling[k])high=Math.min(high,ceiling[k]-clearance-.025);
            if(map[k])low=Math.max(low,support(a,b));
            else low=Math.max(low,ground(a,b)-.06,ledgeAt(a,b));
        }
        return [Math.max(ground(x,y),low),high];
    }
    function free(x,y){
        const [low,high]=bounds(x,y);
        return low<=Math.max(z,next)+(air?.012:.08)&&z<=high+.01;
    }
    if(free(p.x+dx,p.y))p.x+=dx;
    if(free(p.x,p.y+dy))p.y+=dy;
    const [low,high]=bounds(p.x,p.y);
    if(!Number.isFinite(low))return;
    if(next>high){next=high;vz=Math.min(vz,0);}
    if(next<=low||(!air&&z-low<=.09)){
        p.jump=0;p.vertical=0;p.perch=low-groundAt(p);
    }else{
        p.jump=next-groundAt(p);p.vertical=vz;p.perch=0;
    }
}
// Breadth-first distance fields shared by every courier with the same destination.
const fields=new Map(), neighbors=[-W,1,W,-1];
function route(p,target){
    const end=key(target);
    if(!fields.has(end)){
        const costs=new Int16Array(map.length).fill(9999), queue=[end];
        costs[end]=0;
        for(let i=0;i<queue.length;i++){
            const n=queue[i];
            for(const j of neighbors){
                if(adjacent(n,n+j) && costs[n+j]===9999){
                    costs[n+j]=costs[n]+1;
                    queue.push(n+j);
                }
            }
        }
        fields.set(end,costs);
    }
    const costs=fields.get(end), here=key(p);
    if(here===end) return target;
    let next=here;
    for(let i=0;i<4;i++){
        const j=here+neighbors[(i+p.bias)%4];
        if(adjacent(here,j)&&costs[j]<costs[next]) next=j;
    }
    return {x:next%W+.5,y:Math.floor(next/W)+.5};
}

// Name, price, impact, delay, capacity, scatter, rays, focus, refill.
export const groups=['Pistols','SMG / Rifles','Shotguns','Scoped','Heavy','Melee'];
const roles=['Pistol','Auto pistol','Heavy pistol','SMG','Rifle','Rapid rifle','Shotgun','Repeating shotgun','Auto shotgun','Scout rifle','Scoped rifle','Sniper rifle','Light MG','Rapid MG','Heavy MG','Blade'];
export const gear=[
    ['Finch',0,26,.28,12,.018,1,1.22,1.05],
    ['Hornet',350,18,.126,19,.043,1,1.16,1.24],
    ['Vesper',650,56,.5,7,.012,1,1.48,1.42],
    ['Firefly',900,17,.086,28,.043,1,1.2,1.36],
    ['Kestrel',1450,30,.146,24,.023,1,1.4,1.55],
    ['Cicada',2050,23,.098,32,.026,1,1.42,1.67],
    ['Bloom',850,16,.86,6,.152,9,1.08,1.55],
    ['Briar',1550,14,.5,9,.13,8,1.1,1.8],
    ['Tempest',2200,16,.38,12,.15,7,1.15,2.05],
    ['Needle',1100,48,.42,10,.008,1,1.95,1.32],
    ['Sundial',1950,76,.7,8,.01,1,2.65,1.7],
    ['Eclipse',3200,122,1.48,4,.006,1,3.35,2.2],
    ['Ox',1350,27,.17,48,.058,1,1.2,2.4],
    ['Monsoon',2550,21,.093,68,.052,1,1.2,2.8],
    ['Atlas',3050,40,.16,54,.037,1,1.36,2.6],
    ['Gale',0,68,.44,0,0,1,1,0],
].map(([name,cost,power,delay,cap,spread,rays,zoom,load],id)=>({
    name,source:'standard',role:roles[id],cost,power,delay,cap,spread,rays,zoom,load,id,group:Math.floor(id/3),slot:id<3?1:id===15?2:0
}));
export const charms=[
    ['Smoke',300,'Hide in mist for 5s'],
    ['Radar',400,'Reveal rivals for 6s'],
    ['Health kit',500,'Restore 45 health'],
].map(([name,cost,info],id)=>({name,cost,info,id,source:'standard'}));
export const calls=['You','Ibis','Lark','Swift','Wren','Rook','Ash','Coral','Moth','Kite'];
export function participant(id,name,team,x,y){
    return {id,team,x,y,name,face:team?Math.PI/2:-Math.PI/2,hp:100,shield:0,wait:0,
        jump:0,perch:0,vertical:0,duck:0,fallAt:null,dirX:0,dirY:0,charge:0,hit:0,think:0,target:null,spot:0,flash:0,
        heading:team?Math.PI/2:-Math.PI/2,phase:Math.random()*Math.PI*2,blend:0,
        decision:0,bias:0,pace:1.22,action:'travel',scan:0};
}
export class Match {
    constructor(level="Normal",roundBased=true){
        this.level=level;
        this.flipped=false;
        this.wins=[0,0];
        this.round=0;
        this.cash=1600;
        this.kos=0;
        this.deaths=0;
        this.events=[];
        if(roundBased)this.prepare();
    }
    prepare(){
        this.round++;
        this.team=this.round<=3?0:1;
        this.lit=null;
        this.result=null;
        this.time=roundSeconds;
        this.t=0;
        this.ping=0;
        this.cloud=null;
        this.events=[];
        this.plan=sites[Math.random()<.5?0:1];
        this.guardOffset=Math.floor(Math.random()*2);
        this.scout=1+Math.floor(Math.random()*4);
        const prev=this.me;
        this.units=calls.map((name,id)=>{
            const i=id%5, team=id<5?this.team:1-this.team;
            // Two couriers lead each squad into the street, clear of the central sightline.
            const x=30.5+[0,-1.22,1.12,-3,3][i];
            const y=(team?3.5:48.5)+(team?1:-1)*[0,1.94,1.69,-1,-1][i];
            return {...participant(id,name,team,x,y),
                via:Math.random()<.53?paths[Math.floor(Math.random()*paths.length)]:null,
                site:team?sites[(i+this.guardOffset)%2]:i===this.scout?sites[1-sites.indexOf(this.plan)]:this.plan};
        });
        const p=this.me=this.units[0];
        this.view=p;
        p.pitch=0;
        p.zoom=false;
        p.bloom=0;
        p.refill=0;
        p.slots=prev?.hp>0?[...prev.slots]:this.flipped?[0,null,15]:[null,0,15];
        p.shield=prev?.hp>0?prev.shield:0;
        p.charm=prev?.hp>0?prev.charm:null;
        this.budget=this.cash;
        this.base={slots:[...p.slots],shield:p.shield,charm:p.charm};
        this.equip();
    }
    equip(p=this.me){
        p.ammo=p.slots.map(id=>gear[id]?.cap||0);
        p.reserve=p.ammo.map(n=>n*4);
        const main=Number(p===this.me&&this.flipped);
        p.slot=p.slots[main]===null?1-main:main;
    }
    swapSlots(){
        const p=this.me;
        if(!p.hp)return;
        this.flipped=!this.flipped;
        for(const a of [p.slots,p.ammo,p.reserve,this.base.slots])[a[0],a[1]]=[a[1],a[0]];
        if(p.slot<2)p.slot=1-p.slot;
    }
    buy(type,id){
        const p=this.me;
        const next={slots:[...p.slots],shield:p.shield,charm:p.charm};
        if(type==='gear'){
            if(gear[id]?.source!=='standard'||gear[id].slot===2)return false;
            const s=this.flipped?1-gear[id].slot:gear[id].slot;
            next.slots[s]=next.slots[s]===id?this.base.slots[s]:id;
        }else if(type==='shield') next.shield=p.shield===50?this.base.shield:50;
        else if(type==='charm'&&charms[id]?.source==='standard')next.charm=p.charm===id?this.base.charm:id;
        else return false;
        let cost=next.shield!==this.base.shield?450:0;
        if(next.charm!==this.base.charm) cost+=charms[next.charm].cost;
        next.slots.forEach((n,i)=>{if(n!==this.base.slots[i])cost+=gear[n].cost;});
        if(cost>this.budget) return false;
        Object.assign(p,next);
        this.equip();
        this.cash=this.budget-cost;
        return true;
    }
    emit(type,data={}){ this.events.push({type,...data}); }
    finish(team,why){
        const won=this.team===team;
        this.wins[won?0:1]++;
        this.result={won,why,done:this.wins.includes(4)};
        this.cash=Math.min(9000,this.cash+(won?1650:1350));
        this.emit('end');
    }
    switch(slot){
        const p=this.me;
        if(p.hp<=0||p.slots[slot]==null||p.slot===slot) return;
        p.slot=slot;
        p.zoom=false;
        p.refill=0;
        p.wait=.23;
        p.bloom=0;
    }
    reload(){
        const p=this.me, s=p.slot;
        if(p.hp<=0||p.refill||!p.reserve[s]||p.ammo[s]===gear[p.slots[s]].cap) return;
        p.refill=gear[p.slots[s]].load;
        p.zoom=false;
        this.emit('reload');
    }
    use(){
        const p=this.me;
        if(p.hp<=0||p.charm===null) return;
        if(p.charm===0) this.cloud={x:p.x,y:p.y,z:groundAt(p),end:this.t+5};
        if(p.charm===1) this.ping=6;
        if(p.charm===2) p.hp=Math.min(100,p.hp+45);
        this.emit('notice',{text:charms[p.charm].info});
        p.charm=null;
    }
    clear(a,b){
        const dx=b.x-a.x,dy=b.y-a.y;
        if(!visible(a,b,eye(b)))return false;
        if(this.cloud){
            const u=clamp(((this.cloud.x-a.x)*dx+(this.cloud.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
            if(Math.hypot(this.cloud.x-a.x-u*dx,this.cloud.y-a.y-u*dy)<1.55&&dist(a,b)>1.9) return false;
        }
        return true;
    }
    hurt(a,b,dmg,head=false){
        if(b.hp<=0) return;
        const absorb=Math.min(b.shield,Math.ceil(dmg*.6));
        b.shield-=absorb;
        b.hp=Math.max(0,b.hp-dmg+absorb);
        b.hit=.17;
        if(b===this.me) this.emit('hurt',{from:angle(b,a)});
        if(a===this.me) this.emit('hit',{kill:!b.hp});
        if(!b.hp){
            b.fallAt=this.t;
            b.fallSide=Math.random()<.5?-1:1;
            b.hit=b.flash=b.charge=0;
            b.target=null;
            if(a===this.me){this.kos++;if(!this.dm)this.cash+=250;}
            if(b===this.me){this.deaths++;b.zoom=false;this.freeCamera();}
            this.emit('ko',{a,b,head,weapon:this.dm?gear[a.slots[a.slot]].name:null});
        }
    }
    attack(){} // Mode hook for actual attacks, including misses.
    fire(moving){
        const p=this.me,s=p.slot,g=gear[p.slots[s]];
        if(!p.hp||this.result||p.wait||p.refill) return;
        if(g.cap&&!p.ammo[s]) return this.reload();
        this.attack(p);
        if(g.cap) p.ammo[s]--;
        p.wait=g.delay;
        p.flash=.12;
        const spread=g.spread*(p.zoom ? .42 : 1)*(moving?1.6:1)+p.bloom;
        p.bloom=Math.min(.07,p.bloom+(s===2?0:.013));
        this.emit('fire',{g});
        const hits=new Map();
        for(let i=0;i<g.rays;i++){
            const yaw=p.face+rand()*spread*2, pitch=p.pitch+rand()*spread;
            const dx=Math.cos(yaw),dy=Math.sin(yaw);
            let closest=s===2?1.38:60, hit=null, high=false;
            for(const b of this.units){
                if(!b.hp||b.team===p.team) continue;
                const x=b.x-p.x,y=b.y-p.y,z=x*dx+y*dy;
                const h=eye(p)+pitch*z-feet(b);
                if(z<=0||z>=closest||Math.abs(x*dy-y*dx)>(s===2 ? .52 : .29)||h<0||h>.99||!visible(p,b,feet(b)+h)) continue;
                hit=b; closest=z; high=h>.76;
            }
            if(hit){
                const record=hits.get(hit)||{damage:0,head:false};
                record.damage+=Math.round(g.power*(high?1.65:1));
                record.head||=high;
                hits.set(hit,record);
            }
        }
        for(const [b,hit] of hits) this.hurt(p,b,hit.damage,hit.head);
    }
    input(dt,input){
        const p=this.me;
        p.face=wrap(p.face+input.turn*dt*(p.zoom?1.05:2.5));
        p.pitch=clamp(p.pitch+input.tilt*dt,-.52,.52);
        p.duck+=(Number(!!input.crouch)-p.duck)*(1-Math.exp(-16*dt));
        p.sprinting=!!input.sprint&&!input.crouch&&!p.zoom;
        const speed=input.crouch?1.04:p.zoom?1.42:p.sprinting?3.48:2.14;
        const factor=dt*speed/Math.max(1,Math.hypot(input.x,input.y));
        const c=Math.cos(p.face),s=Math.sin(p.face);
        locomotion(p,dt,(c*input.y-s*input.x)*factor,(s*input.y+c*input.x)*factor,input.jump);
        const moving=Math.hypot(input.x,input.y)>.1;
        p.bloom=Math.max(0,p.bloom-dt*.076);
        if(p.refill){
            p.refill=Math.max(0,p.refill-dt);
            if(!p.refill){
                const k=p.slot, amount=Math.min(gear[p.slots[k]].cap-p.ammo[k],p.reserve[k]);
                p.ammo[k]+=amount;
                p.reserve[k]-=amount;
            }
        }
        if(input.fire&&!input.use) this.fire(moving);
    }
    botAttack(p,foe,skill){
        p.wait=skill.delay+Math.random()*.28;
        p.flash=.13; p.spot=1.3;
        if(Math.random()<skill.chance-dist(p,foe)*.016) this.hurt(p,foe,14+Math.floor(Math.random()*14));
    }
    bot(p,dt){
        const skill=difficulties[p.skill||(p.team===this.team?'Normal':this.level)];
        p.think-=dt;
        p.decision-=dt;
        const urgent=!!this.lit&&p.team===1&&this.time<11;
        if(p.think<=0){
            p.think=.105+Math.random()*.11;
            let closest=15,target=null;
            for(const b of this.units){
                if(!b.hp||b.team===p.team)continue;
                const d=dist(p,b);
                if(d<closest&&this.clear(p,b)){target=b;closest=d;}
            }
            if(target!==p.target){
                p.wait=skill.reaction+Math.random()*.32;
                p.decision=0;
            }
            p.target=target;
        }
        const foe=p.target;
        const seeing=foe?.hp&&this.clear(p,foe);
        if(p.decision<=0){
            p.decision=seeing ? .6+Math.random()*1.3:2+Math.random()*3;
            p.bias=Math.floor(Math.random()*4);
            p.pace=1.1+Math.random()*.32;
            p.scan=rand()*2.3;
            if(seeing){
                const choices=p.hp<33?['back','left','right','hold']:['forward','left','right','hold','back'];
                p.action=choices[Math.floor(Math.random()*choices.length)];
            }else{
                p.action='travel';
                if(!this.dm&&!this.lit&&this.t>36&&this.time>32&&!p.charge&&Math.random()<(p.team ? .07:.025)){
                    p.site=sites[1-sites.indexOf(p.site)];
                    p.via=null;
                }
            }
        }
        const site=this.lit||p.site;
        const near=dist(p,site)<1.5;
        if(seeing&&!urgent){
            p.face=angle(p,foe);
            if(p.wait===0){
                this.botAttack(p,foe,skill);
                if(p.flash&&dist(this.view,p)<11)this.emit('bot');
            }
            if(!near){
                const side=Number(p.action==='right')-Number(p.action==='left');
                const advance=Number(p.action==='forward'&&dist(p,foe)>2)-Number(p.action==='back');
                const rate=dt*p.pace*.54;
                const c=Math.cos(p.face),s=Math.sin(p.face);
                move(p,(c*advance-s*side)*rate,(s*advance+c*side)*rate);
            }
            return;
        }
        if(near){
            p.face=wrap((p.team?1:-1)*Math.PI/2+p.scan);
            return;
        }
        if(p.via&&(this.lit||this.t>43||dist(p,p.via)<.9))p.via=null;
        const waypoint=route(p,p.via||site);
        // Center on the corridor before a turn, instead of rubbing along a corner.
        if(Math.abs(waypoint.x-p.x)>.5&&Math.abs(waypoint.y-p.y)>.25)waypoint.x=(p.x|0)+.5;
        else if(Math.abs(waypoint.y-p.y)>.5&&Math.abs(waypoint.x-p.x)>.25)waypoint.y=(p.y|0)+.5;
        p.face=angle(p,waypoint);
        move(p,Math.cos(p.face)*p.pace*dt,Math.sin(p.face)*p.pace*dt);
    }
    freeCamera(){
        if(this.me.hp)return;
        const p=this.view;
        this.view={free:true,x:p.x,y:p.y,team:this.team,face:p===this.me?p.face:p.heading??p.face,
            pitch:p.pitch||0,eye:eye(p),glide:.65};
    }
    follow(next=1){
        if(this.me.hp)return;
        const live=this.units.filter(b=>b.hp);
        if(!live.length)return;
        const i=live.indexOf(this.view);
        this.view=live[i<0?0:(i+next+live.length)%live.length];
    }
    fly(dt,input){
        const cam=this.view;
        if(!cam.free)return;
        cam.face=wrap(cam.face+(input.turn||0)*dt*2.2);
        cam.pitch=clamp(cam.pitch+(input.tilt||0)*dt,-1.25,.52);
        const fwd=input.y||0,right=input.x||0;
        const scale=(input.sprint?10:5)*dt/Math.max(1,Math.hypot(fwd,right));
        const c=Math.cos(cam.face),s=Math.sin(cam.face);
        cam.x=clamp(cam.x+(c*fwd-s*right)*scale,1.02,W-1.02);
        cam.y=clamp(cam.y+(s*fwd+c*right)*scale,1.02,H-1.02);
        // Vertical flight works even when both horizontal axes are idle.
        const rise=Math.min(dt,cam.glide);
        cam.glide=input.lift?0:Math.max(0,cam.glide-dt);
        const eye=clamp(cam.eye+(input.lift?input.lift*dt*3:rise*1.45),.18,12);
        if(!input.lift)cam.pitch=clamp(cam.pitch-(eye-cam.eye)*.14,-1.25,.52);
        cam.eye=eye;
    }
    interact(p,dt,using){
        const site=this.lit||sites.find(s=>dist(s,p)<1.62);
        if(!using||!site||p.jump||feet(p)>.4||dist(site,p)>=1.62||p.team!==(this.lit?1:0)){
            p.charge=0;return;
        }
        p.charge+=dt/(this.lit?5:3);
        if(p.charge>=1){
            p.charge=0;
            if(this.lit) this.finish(1,'Shrine extinguished');
            else{
                this.lit=site;
                this.time=shrineSeconds;
                this.emit('notice',{text:'Shrine '+site.id+' lit'});
                if(p===this.me) this.cash+=300;
            }
        }
    }
    step(dt,input){
        if(this.result) return;
        this.t+=dt; this.time-=dt;
        this.advance(dt,input);
        if(this.result)return;
        this.checkRound();
    }
    advance(dt,input){
        if(this.cloud?.end<=this.t) this.cloud=null;
        this.ping=Math.max(0,this.ping-dt);
        for(const p of this.units){
            if(!p.hp) continue;
            for(const k of ['wait','hit','flash','spot']) p[k]=Math.max(0,p[k]-dt);
            const ox=p.x,oy=p.y;
            if(p===this.me) this.input(dt,input);
            else {
                this.bot(p,dt);
                for(const other of this.units){
                    if(!other.hp||p===other) continue;
                    const gap=dist(p,other);
                    if(gap>0&&gap<.49){
                        const push=Math.min((.49-gap)*.5,dt*.6)/gap;
                        move(p,(p.x-other.x)*push,(p.y-other.y)*push);
                    }
                }
            }
            const travel=Math.hypot(p.x-ox,p.y-oy);
            // One stride consists of two planted steps. Turning in place adds no steps.
            p.phase=(p.phase+travel*2*Math.PI/(p===this.me?1.5:.94))%(2*Math.PI);
            if(travel>.00001){
                p.dirX=(p.x-ox)/travel;
                p.dirY=(p.y-oy)/travel;
            }
            p.blend+=(Math.min(1,travel/(dt*.8||1))-p.blend)*(1-Math.exp(-dt*14));
            p.heading=wrap(p.heading+wrap(p.face-p.heading)*(1-Math.exp(-dt*10)));
            if(!this.dm)this.interact(p,dt,p===this.me?input.use:!p.target?.hp||!!(this.lit&&this.time<7));
            if(this.result) return;
        }
        if(!this.me.hp&&!this.view.free&&!this.view.hp)this.freeCamera();
    }
    checkRound(){
        if(!this.units.some(p=>p.hp&&p.team===1)) this.finish(0,'Moon team eliminated');
        else if(!this.lit&&!this.units.some(p=>p.hp&&p.team===0)) this.finish(1,'Sun team eliminated');
        else if(this.time<=0) this.finish(this.lit?0:1,this.lit?'Sunrise':'Shrines defended');
    }
}
