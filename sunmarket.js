import {W,H,map,groundAt,paths,sites} from './districts.js';
import {dist,angle,clamp,wrap,eye,feet,visible,locomotion} from './market-physics.js';
import {gear,charms,drawWeapon} from './weapons.js';
import {fired} from './bot-combat.js';
import {BotDirector} from './bots.js';
import {GroundGear} from './ground-gear.js';
export {dist,angle,clamp,wrap,eye,feet,visible,move} from './market-physics.js';
export {gear,charms,groups} from './weapons.js';
export {W,H,map,sites};
export const roundSeconds=115, shrineSeconds=45;
export const buySeconds=round=>round===1||round===4?45:30;
const rand=()=>Math.random()-.5;
export const sides=['Sun','Moon'];
export const goal=['Hold E at A or B to light a shrine. Protect it until sunrise.','Guard A and B. Hold E at a lit shrine to extinguish it.'];
export const calls=['You','Ibis','Lark','Swift','Wren','Rook','Ash','Coral','Moth','Kite'];
export function participant(id,name,team,x,y){
    return {id,team,x,y,name,face:team?Math.PI/2:-Math.PI/2,hp:100,shield:0,wait:0,
        tip:null,emptyLoad:false,loadCycle:0,shotAt:null,equipAt:null,castAt:null,inspectAt:null,rise:0,drift:0,shotNumber:0,heldIds:[],jump:0,perch:0,vertical:0,duck:0,fallAt:null,dirX:0,dirY:0,charge:0,hit:0,stepDistance:0,target:null,spot:0,flash:0,
        heading:team?Math.PI/2:-Math.PI/2,phase:Math.random()*Math.PI*2,blend:0,
        action:'travel'};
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
        this.routes=[...paths,...sites];
        this.ai=new BotDirector(this);
        this.ground=new GroundGear(this);
        if(roundBased)this.prepare();
    }
    dispose(){
        this.effects?.reset();
        this.effects=null;
        this.ai.dispose();
        this.ground.reset();
        this.ground.adapters.clear();
        this.events.length=0;
    }
    prepare(){
        this.effects?.reset();
        this.ai.reset();
        this.ground.reset();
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
        for(const b of this.units.slice(1))this.ai.spawn(b,b.team===this.team||this.level==='Normal'?'Medium':this.level);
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
        for(const a of [p.slots,p.ammo,p.reserve,p.heldIds,this.base.slots])[a[0],a[1]]=[a[1],a[0]];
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
    switch(slot,p=this.me){
        if(p.hp<=0||p.slots[slot]==null||p.slot===slot) return;
        p.slot=slot;
        drawWeapon(p,gear[p.slots[slot]],this.t);
        this.effects?.sound('switch',p,.34);
    }
    inspect(){
        const p=this.me;
        if(p.hp&&!p.refill&&!p.sprinting&&!p.wait){
            p.zoom=false;
            p.inspectAt=p.inspectAt!=null&&this.t-p.inspectAt<3.25?null:this.t;
        }
    }
    reload(p=this.me){
        const s=p.slot;
        if(p.hp<=0||p.refill||!p.reserve[s]||p.ammo[s]===gear[p.slots[s]].cap) return;
        p.inspectAt=null;
        p.emptyLoad=!p.ammo[s];
        p.refill=gear[p.slots[s]].load;
        this.effects?.reload(p,gear[p.slots[s]]);
        p.zoom=false;
        this.ai.noise('reload',p);
        if(p===this.me)this.emit('reload');
    }
    use(){
        const p=this.me;
        if(p.hp<=0||p.charm===null) return;
        p.inspectAt=null;p.castAt=this.t;
        if(p.charm===0) this.cloud={x:p.x,y:p.y,z:groundAt(p),end:this.t+5};
        if(p.charm===1) this.ping=6;
        if(p.charm===2) p.hp=Math.min(100,p.hp+45);
        this.emit('notice',{text:charms[p.charm].info});
        p.charm=null;
    }
    clear(a,b,z=eye(b)){
        const dx=b.x-a.x,dy=b.y-a.y;
        if(!visible(a,b,z))return false;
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
        this.ai.hit(b);
        if(b===this.me) this.emit('hurt',{from:angle(b,a)});
        if(a===this.me) this.emit('hit',{kill:!b.hp});
        if(!b.hp){
            this.ground.release(b);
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
    fire(moving,p=this.me){
        const s=p.slot,g=gear[p.slots[s]];
        if(!p.hp||this.result||p.wait||p.refill) return;
        p.inspectAt=null;
        if(g.cap&&!p.ammo[s]){
            this.effects?.sound(g.slot?'pistol_dry':'rifle_dry',p,.34);
            if(!p.reserve[s])p.wait=.23;
            return this.reload(p);
        }
        this.attack(p);
        if(g.cap) p.ammo[s]--;
        p.wait=g.delay;
        p.flash=.12;
        p.shotAt=this.t;p.shotNumber++;
        const penalty=(moving?1+.53*g.weight:1)+(p.jump?.84:0)+(p.sprinting&&moving?.3:0);
        const spread=(g.spread*(p.zoom?.42:1)*penalty+p.bloom)*(1-.15*p.duck);
        p.bloom=Math.min(.07,p.bloom+g.climb);
        this.effects?.shot(p,g);
        if(p===this.me)this.emit('fire',{g});
        else{
            fired(this,p,g);
            p.spot=1.3;
            if(dist(this.view,p)<11)this.emit('bot');
        }
        this.ai.noise(g.cap?'gunfire':'melee',p);
        const hits=new Map();
        for(let i=0;i<g.rays;i++){
            const yaw=p.face+p.drift+rand()*spread*2, pitch=p.pitch+p.rise+rand()*spread;
            const dx=Math.cos(yaw),dy=Math.sin(yaw);
            let closest=s===2?1.38:60, hit=null, high=false;
            for(const b of this.units){
                if(!b.hp||b.team===p.team) continue;
                const x=b.x-p.x,y=b.y-p.y,z=x*dx+y*dy;
                const h=eye(p)+pitch*z-feet(b);
                if(z<=0||z>=closest||Math.abs(x*dy-y*dx)>(s===2 ? .52 : .29)||h<0||h>.99-b.duck*.25||!visible(p,b,feet(b)+h)) continue;
                hit=b; closest=z; high=h>.76-b.duck*.25;
            }
            if(g.cap)this.effects?.ray(p,g,dx,dy,pitch,closest,hit,i);
            if(!i&&g.cap){
                const impact={};
                if(hit||!visible(p,{x:p.x+dx*60,y:p.y+dy*60},eye(p)+pitch*60,impact)){
                    this.ai.noise('impact',p,hit||impact);
                }
            }
            if(hit){
                const record=hits.get(hit)||{damage:0,head:false};
                const falloff=g.cap?Math.max(.62,1-Math.max(0,closest-g.range)*(g.rays>1?.037:.009)):1;
                record.damage+=Math.round(g.power*falloff*(high?1.65:1));
                record.head||=high;
                hits.set(hit,record);
            }
        }
        const impulse=g.kick*(p.zoom?.64:1)*(1-.2*p.duck);
        p.rise=Math.min(.066,p.rise+.014*impulse);
        p.drift=clamp(p.drift+.008*Math.sin(p.shotNumber*1.84+g.id)*impulse,-.027,.027);
        for(const [b,hit] of hits) this.hurt(p,b,hit.damage,hit.head);
    }
    input(dt,input,p=this.me){
        p.face=wrap(p.face+input.turn*dt*(p.zoom?1.05:2.5));
        p.pitch=clamp(p.pitch+input.tilt*dt,-.52,.52);
        p.duck+=(Number(!!input.crouch)-p.duck)*(1-Math.exp(-16*dt));
        if(input.sprint||p.zoom)p.inspectAt=null;
        p.sprinting=!!input.sprint&&!input.crouch&&!p.zoom;
        const speed=input.crouch?1.04:p.zoom?1.42:p.sprinting?3.48:2.14;
        const factor=dt*speed/Math.max(1,Math.hypot(input.x,input.y));
        const c=Math.cos(p.face),s=Math.sin(p.face);
        const airborne=!!p.jump;
        locomotion(p,dt,(c*input.y-s*input.x)*factor,(s*input.y+c*input.x)*factor,input.jump);
        if(airborne!==!!p.jump)this.ai.noise(p.jump?'jump':'landing',p);
        const moving=Math.hypot(input.x,input.y)>.1;
        const gun=gear[p.slots[p.slot]],decay=Math.exp(-dt*8.6/gun.weight);
        p.rise*=decay;p.drift*=decay;
        p.bloom=Math.max(0,p.bloom-dt*gun.recovery);
        if(p.refill){
            p.refill=Math.max(0,p.refill-dt);
            if(!p.refill){
                const k=p.slot, amount=Math.min(gear[p.slots[k]].cap-p.ammo[k],p.reserve[k]);
                p.ammo[k]+=amount;
                p.reserve[k]-=amount;
            }
        }
        if(input.fire&&!input.use)this.fire(moving,p);
    }
    // Kept for custom controllers. The same hit ray, reload and animation
    // rules apply to every actor, including third-party controllers.
    botAttack(p){this.fire(p.blend>.1,p);}
    bot(p,dt){
        if(this.controller)return this.controller(this,p,dt);
        this.ai.update(p,dt);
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
        this.ai.space.update(this);
        this.ground.tick(this.t);
        this.effects?.tick(dt);
        if(this.cloud?.end<=this.t) this.cloud=null;
        this.ping=Math.max(0,this.ping-dt);
        for(const p of this.units){
            if(!p.hp) continue;
            for(const k of ['wait','hit','flash','spot']) p[k]=Math.max(0,p[k]-dt);
            const ox=p.x,oy=p.y;
            if(p===this.me) this.input(dt,input);
            else this.bot(p,dt);
            const travel=Math.hypot(p.x-ox,p.y-oy);
            if(!p.jump&&(p.stepDistance+=travel)>.78){
                p.stepDistance=0;
                this.ai.noise(p.duck>.5?'creep':p.sprinting?'sprint':'step',p);
            }
            // One stride consists of two planted steps. Turning in place adds no steps.
            p.phase=(p.phase+travel*2*Math.PI/(p===this.me?1.5:.94))%(2*Math.PI);
            if(travel>.00001){
                p.dirX=(p.x-ox)/travel;
                p.dirY=(p.y-oy)/travel;
            }
            p.blend+=(Math.min(1,travel/(dt*.8||1))-p.blend)*(1-Math.exp(-dt*14));
            // Hips follow the stride while the upper body remains on aim.
            const offset=Math.sin(Math.atan2(p.dirY,p.dirX)-p.face)*p.blend*.54;
            p.heading=wrap(p.heading+wrap(p.face+offset-p.heading)*(1-Math.exp(-dt*12)));
            if(!this.dm)this.interact(p,dt,p===this.me?input.use:!p.target||!!(this.lit&&this.time<7));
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
