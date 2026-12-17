import {Match,participant,calls,gear,charms,sides,dist,sites,angle,clamp} from './sunmarket.js';
import {paths} from './districts.js';
import {SpawnPoints} from './spawn-points.js';

export const levels=['Easy','Medium','Hard','Expert'];
export const defaults={
    mode:'ffa',minutes:10,limit:0,bots:9,difficulty:'Mixed',mix:[20,40,30,10],
    autoRespawn:true,autoRestart:false,
    loadout:{primary:4,secondary:2,charm:1,random:false}
};
const names=[...calls,'Onyx','Nova','Gale','Pike','Cinder','Echo'];
const destinations=[...sites,...paths];
const pick=array=>array[Math.floor(Math.random()*array.length)];
export const standard=slot=>gear.filter(g=>g.source==='standard'&&g.slot===slot);
export const botLimit=(cores,mobile)=>cores&&cores<=2?5:mobile||cores<=4?9:names.length-1;
export const kd=s=>(s.kills/Math.max(1,s.deaths)).toFixed(2);
export const percent=(n,d)=>Math.round(n*100/(d||1))+'%';
const freshStats=()=>({kills:0,deaths:0,assists:0,headshots:0,shots:0,hits:0,damage:0,streak:0,longest:0});
const compare=(a,b)=>b.stats.kills-a.stats.kills||a.stats.deaths-b.stats.deaths;

export function assignments({bots,difficulty,mix}){
    if(levels.includes(difficulty))return Array(bots).fill(difficulty);
    const weights=difficulty==='Custom'?mix:defaults.mix;
    if(weights.length!==4||weights.some(n=>!Number.isInteger(n)||n<0)||weights.reduce((a,b)=>a+b,0)!==100)
        throw RangeError('Difficulty percentages must add up to 100.');
    // Largest remainders preserve the selected split even in a small lobby.
    const portions=weights.map((w,i)=>({count:Math.floor(w*bots/100),fraction:w*bots%100,level:levels[i]}));
    portions.sort((a,b)=>b.fraction-a.fraction);
    const spare=bots-portions.reduce((n,r)=>n+r.count,0);
    const result=portions.flatMap((r,i)=>Array(r.count+Number(i<spare)).fill(r.level));
    for(let i=result.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [result[i],result[j]]=[result[j],result[i]];
    }
    return result;
}

export function validLoadout({primary,secondary,charm}){
    return standard(0).some(g=>g.id===primary)&&standard(1).some(g=>g.id===secondary)
        &&(charm===null||Number.isInteger(charm)&&charms[charm]?.source==='standard');
}

// Reuse the round game's physics, hitscan weapons, navigation and camera.
// Each new match owns its scores, respawn history, extensions and simulation clock.
export class Deathmatch extends Match {
    constructor(options={},services={}){
        super('Normal',false);
        const cfg=this.settings={...defaults,...options,loadout:{...defaults.loadout,...options.loadout}};
        if(!['ffa','team'].includes(cfg.mode)||!Number.isInteger(cfg.bots)||cfg.bots<0||cfg.bots>=names.length||
            !Number.isFinite(cfg.minutes)||cfg.minutes<0||!Number.isSafeInteger(cfg.limit)||cfg.limit<0||
            !validLoadout(cfg.loadout))throw RangeError('Invalid match settings.');
        this.dm=true;
        this.ffa=cfg.mode==='ffa';
        this.team=0;
        this.teams=[0,0];
        this.t=0;
        this.duration=this.time=cfg.minutes*60||Infinity;
        this.ping=0;
        this.cloud=this.lit=this.result=null;
        this.revision=0;
        // Systems can own match-scoped pickups, modifiers and deployables.
        // A life resets effects. A new match resets the unique-item registry.
        this.claimedItems=new Set();
        this.spawns=services.spawns||new SpawnPoints();
        this.routes=services.routes||destinations;
        this.systems=services.systems||[];
        this.controller=services.controller;
        const skills=assignments(cfg);
        this.units=names.slice(0,cfg.bots+1).map((name,id)=>{
            const team=this.ffa?id:id%2;
            const difficulty=skills[id-1];
            return {id,team,name,hp:0,stats:freshStats(),enemy:team!==this.team,
                difficulty,skill:difficulty==='Medium'?'Normal':difficulty,lastKill:-Infinity,
                attackers:new Map(),effects:new Map()};
        });
        this.me=this.units[0];
        this.base={slots:[]};
        this.order=[...this.units];
        this.rank();
        for(const p of this.units)this.respawn(p,true);
        for(const system of this.systems)system.start?.(this);
    }
    dispose(){
        for(const system of this.systems)system.dispose?.(this);
        this.systems=[];
        this.claimedItems.clear();
        for(const p of this.units)p.effects.clear();
        this.events.length=0;
    }
    buy(){return false;}
    select(loadout){
        if(!validLoadout(loadout))return false;
        this.settings.loadout={...loadout};
        return true;
    }
    respawn(p,initial=false){
        if(this.result||p.hp||(!initial&&this.t+1e-8<p.readyAt))return false;
        const spawn=this.spawns.choose(p,this.units,this.t,!this.ffa);
        if(!spawn)return false;
        const local=p===this.me;
        const kit=local?this.settings.loadout:{random:true,charm:null};
        const primary=kit.random?pick(standard(0)).id:kit.primary;
        const secondary=kit.random?pick(standard(1)).id:kit.secondary;
        const slots=local&&this.flipped?[secondary,primary,15]:[primary,secondary,15];
        const site=pick(this.routes);
        const face=spawn.face??angle(spawn,site);
        Object.assign(p,participant(p.id,p.name,p.team,spawn.x,spawn.y),{
            spawn,slots,site,face,heading:face,shield:50,charm:kit.charm,via:null,
            pitch:0,bloom:0,zoom:false,refill:0,jumpHeld:false,sprinting:false,
            safeUntil:this.t+3,readyAt:Infinity,routeUntil:this.t+12,
            burst:null,shotConnected:false,recap:null
        });
        p.effects.clear();
        p.attackers.clear();
        this.equip(p);
        if(local){
            this.view=p;
            this.base.slots=[...slots];
        }
        if(!initial)this.emit('spawn',{p});
        return true;
    }
    protected(p){return p.hp>0&&p.safeUntil>this.t+1e-8;}
    attack(p){
        p.safeUntil=0;
        p.stats.shots++;
        p.shotConnected=false;
        this.spawns.record(p,this.t);
    }
    use(){
        if(this.me.hp&&this.me.charm!==null)this.me.safeUntil=0;
        super.use();
    }
    rank(){
        this.order.sort(compare);
        let rank=1;
        this.order.forEach((p,i)=>{
            if(i&&compare(this.order[i-1],p))rank=i+1;
            p.rank=rank;
        });
        this.revision++;
    }
    leading(){
        return this.ffa?this.me.rank===1&&this.order[1]?.rank!==1:this.teams[0]>this.teams[1];
    }
    feedback(text,hz){
        this.emit('award',{text,hz});
    }
    hurt(a,b,damage,head=false){
        if(this.result||!a.hp||!b.hp||a.team===b.team||damage<=0)return;
        a.safeUntil=0;
        if(this.protected(b))return;
        const before=b.hp+b.shield;
        super.hurt(a,b,damage,head);
        const amount=before-b.hp-b.shield;
        const s=a.stats;
        s.damage+=amount;
        if(!a.shotConnected&&s.hits<s.shots){s.hits++;a.shotConnected=true;}
        b.attackers.set(a.id,{damage:(b.attackers.get(a.id)?.damage||0)+amount,at:this.t});
        this.revision++;
        if(b.hp){
            if(head&&a===this.me)this.feedback('Head hit',1030);
            return;
        }
        const wasLeading=this.leading();
        const weapon=gear[a.slots[a.slot]].name;
        b.recap={killer:a.name,weapon,received:b.attackers.get(a.id).damage,
            dealt:a.attackers.get(b.id)?.damage||0,health:a.hp};
        b.stats.deaths++;
        b.stats.streak=0;
        b.multi=0;
        b.readyAt=this.t+2;
        b.killer=a.id;
        this.spawns.record(b,this.t,true);
        this.spawns.record(a,this.t);
        for(const p of this.units){
            const hit=b.attackers.get(p.id);
            if(p!==a&&hit&&this.t-hit.at<=10){
                p.stats.assists++;
                if(p===this.me)this.feedback('Assist · '+b.name,640);
            }
        }
        s.kills++;
        s.streak++;
        s.longest=Math.max(s.longest,s.streak);
        if(head)s.headshots++;
        a.multi=this.t-a.lastKill<=4?a.multi+1:1;
        a.lastKill=this.t;
        if(!this.ffa)this.teams[a.team]++;
        if(a===this.me){
            this.feedback((head?'Headshot':'Eliminated')+' · '+b.name,head?1430:880);
            if(a.multi>=2)this.feedback(a.multi===2?'Double kill':a.multi===3?'Triple kill':a.multi+'× multi-kill',1160);
            if(s.streak===3||s.streak%5===0)this.feedback(s.streak+' kill streak',1330);
            if(a.killer===b.id)this.feedback('Revenge',765);
        }
        if(a.killer===b.id)a.killer=null;
        this.rank();
        if(wasLeading!==this.leading())this.feedback(wasLeading?'Lead lost':'In the lead',wasLeading?280:1650);
        const score=this.ffa?s.kills:this.teams[a.team];
        if(this.settings.limit&&score>=this.settings.limit)this.finish('Elimination limit');
    }
    finish(why){
        if(this.result)return;
        const leaders=this.order.filter(p=>p.rank===1);
        const draw=this.ffa?leaders.length>1:this.teams[0]===this.teams[1];
        const team=Number(this.teams[1]>this.teams[0]);
        const winner=draw?'Draw':this.ffa?leaders[0].name:sides[team];
        this.result={why,draw,winner,won:!draw&&this.leading(),done:true,elapsed:this.t};
        this.emit('end');
    }
    bot(p,dt){
        if(this.controller)return this.controller(this,p,dt);
        if(dist(p,p.site)<1.5||this.t>=p.routeUntil){
            p.site=pick(this.routes);
            p.routeUntil=this.t+9+Math.random()*8;
        }
        super.bot(p,dt);
    }
    botAttack(p,foe,skill){
        const g=gear[p.slots[p.slot]];
        if(g.cap&&!p.ammo[p.slot]){
            if(!p.reserve[p.slot]){
                if(p.slot===0&&p.ammo[1]){p.slot=1;return;}
                p.slot=2;
            }else{
                const amount=Math.min(p.reserve[p.slot],g.cap);
                p.ammo[p.slot]=amount;
                p.reserve[p.slot]-=amount;
                p.wait=g.load;
                return;
            }
        }
        const active=gear[p.slots[p.slot]];
        if(p.slot===2&&dist(p,foe)>1.38){p.action='forward';return;}
        this.attack(p);
        if(active.cap)p.ammo[p.slot]--;
        p.wait=Math.max(active.delay,skill.delay*.8)+Math.random()*.25;
        p.flash=.13;p.spot=1.3;
        if(Math.random()<skill.chance-dist(p,foe)*.016){
            const head=Math.random()<skill.chance*.24;
            const impact=active.power*(active.rays>1?clamp(8-dist(p,foe)*.55,1,7):1);
            this.hurt(p,foe,Math.round(impact*(head?1.65:1)),head);
        }
    }
    step(dt,input){
        if(this.result)return;
        this.t=Math.min(this.duration,this.t+dt);
        this.time=this.duration-this.t;
        if(this.time<=1e-8){
            this.time=0;
            this.t=this.duration;
            return this.finish('Time limit');
        }
        for(const p of this.units){
            if(!p.hp&&this.t+1e-8>=p.readyAt&&(p!==this.me||this.settings.autoRespawn))this.respawn(p);
        }
        for(const system of this.systems)system.update?.(this,dt);
        this.advance(dt,input);
    }
}
