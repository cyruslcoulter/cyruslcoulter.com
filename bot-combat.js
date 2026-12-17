import {gear} from './weapons.js';
import {eye,wrap,angle,dist,clamp} from './market-physics.js';

export const random=(lo,hi)=>lo+Math.random()*(hi-lo);
const pick=a=>a[Math.floor(Math.random()*a.length)];
// reaction seconds, quality, aim deviation, recoil residual, hearing, angular speed, vision cone
const tuning={
    Easy:   [.45,.75,.23,.108,.92,.62,3.1,100],
    Medium: [.30,.50,.48,.069,.68,.81,4.4,112],
    Hard:   [.20,.35,.73,.044,.45,.98,5.5,122],
    Expert: [.15,.28,.91,.028,.28,1.12,6.7,132]
};
export function ability(level,settings={}){
    const [lo,hi,q,spread,kick,sound,turn,cone]=tuning[level]||tuning.Medium;
    const fov=clamp(settings.fov??cone+random(-4,4),35,170);
    return {level,reaction:random(lo,hi),quality:q+random(-.06,.06),deviation:spread*random(.85,1.12),
        recoil:kick*random(.82,1.15),hearing:sound*random(.92,1.07),range:17+q*10,
        turn:settings.turnRate??turn*random(.93,1.08),memory:3+q*5,fov,edge:Math.cos(fov*Math.PI/360)};
}
// Approach, cover, flank, preferred distance, pace, curiosity, risk aversion, opportunism.
const types={
    Aggressive:[1.42,.8,.8,5,1.07,.94,.65,1],
    Defensive:[.62,1.56,.68,10,.85,.7,1.28,1],
    Flanker:[.94,1,1.94,7,1.03,1.15,.9,1],
    Sniper:[.65,1.34,.9,15,.84,.8,1.17,.9],
    Rusher:[1.65,.55,.95,3,1.18,1,.66,.8],
    Opportunist:[.95,1,.9,8,1.02,1.16,1.02,2.2],
    Explorer:[.95,.75,1.28,7,1.07,1.7,.9,1],
    Cautious:[.66,1.43,.79,9,.83,.84,1.62,.95],
    Balanced:[1,1,1,7,1,1,1,1]
};
export const personalities=Object.keys(types);
export function personality(name=pick(personalities)){
    const [push,cover,flank,range,pace,curiosity,caution,opportunity]=types[name].map(n=>n*random(.88,1.12));
    const preferred=pick(name==='Sniper'?[9,10,11]:name==='Rusher'?[3,5,6,7,8]:
        name==='Defensive'?[4,9,12,14]:[3,4,5,6,7,8,9,10,11,12,13,14]);
    return {name,push,cover,flank,range,pace,curiosity,caution,opportunity,preferred,
        side:Math.random()<.5?1:-1,patience:random(.8,1.35),burst:random(.8,1.3)};
}
export function botKit(traits){
    const guns=gear.filter(g=>g.source==='standard'&&g.slot===0);
    const favorite=guns.find(g=>g.id===traits.preferred);
    const primary=favorite&&Math.random()<.57?favorite:pick(guns);
    const sidearm=pick(gear.filter(g=>g.source==='standard'&&g.slot===1));
    return [primary.id,sidearm.id,15];
}

const reach=[5,3,8,5,10,7,3,3,4,13,16,18,9,7,11,1];
export function optimal(g){return reach[g.id]??g.range??8;}
export function weaponValue(g,b,d){
    if(g.slot===2)return d<=1.22?1.45:.01;
    const fit=1/(1+Math.abs(optimal(g)-d)*.11);
    return fit+(g.id===b.traits.preferred ? .21 :0)+(g.slot===0 ? .28 :0)
        +(g.source==='map' ? .4 :0)-(g.group===3&&d<5 ? .48 :0);
}
export function manageWeapon(game,p){
    const b=p.brain,g=gear[p.slots[p.slot]],foe=p.target;
    const d=foe?dist(p,foe):b.traits.range;
    if(p.refill&&(!foe||p.refill<.4||d>6))return;
    let best=-1,slot=p.slot;
    for(let i=0;i<3;i++){
        const w=gear[p.slots[i]];
        if(!w)continue;
        if(w.cap&&!p.ammo[i]&&!p.reserve[i])continue;
        const empty=w.cap&&!p.ammo[i];
        const value=weaponValue(w,b,d)+(p.slot===i ? .16 :0)+random(0,.24)*(1-b.skill.quality)
            -(empty&&foe ? .95 :0);
        if(value>best){best=value;slot=i;}
    }
    if(slot!==p.slot&&(!p.ammo[p.slot]||game.t>b.swapAt)){
        game.switch(slot,p);
        b.swapAt=game.t+1.35;
        b.burst=0;
    }else if(g.cap&&p.reserve[p.slot]&&!p.refill&&(!p.ammo[p.slot]||
        (!foe&&game.t-b.lastCombat>.6&&p.ammo[p.slot]<=g.cap*(.21+b.skill.quality*.34)))){
        game.reload(p);
    }
}

// Damped angular velocity, with a small underdamped overshoot, independent
// tracking error samples and a finite acquisition delay even after switching.
export function aim(game,p,dt,look){
    const b=p.brain,s=b.skill,foe=p.target;
    const target=foe||look;
    const d=target?Math.max(.35,dist(p,target)):1;
    const t=game.t;
    if(t>=b.correction){
        b.correction=t+random(.12,.29);
        const error=s.deviation*(.55+Math.min(1,d/14)*.53+(p.sprinting ? .55 : 0));
        b.error=random(-error,error);
        b.elevation=random(-error,error)*.45;
        b.high=Math.random()<.1+s.quality*.26;
    }
    const tracking=foe?Math.min(.18,t-foe.at)*s.quality:0;
    const desired=foe?Math.atan2(foe.y+tracking*foe.vy-p.y,foe.x+tracking*foe.vx-p.x)+b.error:
        target?angle(p,target)+b.sweep: p.face;
    const pitch=foe?((b.high?foe.head:foe.z)-eye(p))/d+b.elevation+b.kick:0;
    const acceleration=16+16*s.quality,rate=s.turn;
    const diff=wrap(desired-p.face);
    const want=clamp(diff*(8+6*s.quality),-rate,rate);
    b.spin+=clamp(want-b.spin,-acceleration*dt,acceleration*dt);
    p.face=wrap(p.face+b.spin*dt);
    p.pitch+=clamp((clamp(pitch,-.52,.52)-p.pitch)*(1-Math.exp(-15*dt)),-rate*dt*.5,rate*dt*.5);
    b.kick*=Math.exp(-dt*(4+s.quality*3));
    const g=gear[p.slots[p.slot]];
    p.zoom=!!(foe&&!p.refill&&!p.jump&&d>7&&g.zoom>=1.38&&Math.abs(diff)<.24);
    if(!foe||p.refill||p.wait||t<b.nextShot||t<b.acquire||!foe.visible||foe.protected)return false;
    if(Math.abs(diff)>.052+.22/d||Math.abs(p.pitch-pitch)>.08||g.slot===2&&d>1.36)return false;
    if(!game.ffa){
        // Hold fire if an ally is crossing the muzzle.
        const u=Math.cos(p.face),v=Math.sin(p.face);
        for(const q of b.neighbors){
            if(q.team!==p.team||!q.hp)continue;
            const x=q.x-p.x,y=q.y-p.y,forward=x*u+y*v;
            if(forward>0&&forward<d&&Math.abs(x*v-y*u)<.3)return false;
        }
    }
    if(!b.burst){
        if(Math.random()<.16-.13*s.quality){b.nextShot=t+random(.12,.4);return false;}
        const shots=g.delay>.23||d>15?1:d>7?random(2,4):random(5,10);
        b.burst=Math.max(1,Math.round(shots*b.traits.burst));
    }
    return true;
}

export function fired(game,p,g){
    const b=p.brain;
    b.kick=Math.min(.13,b.kick+random(.023,.055)*b.skill.recoil);
    b.lastCombat=game.t;
    if(--b.burst<=0){
        b.burst=0;
        b.nextShot=game.t+g.delay+random(.12,.33)*(1.32-b.skill.quality*.64);
    }
}
