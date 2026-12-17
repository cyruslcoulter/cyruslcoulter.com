import {gear} from './weapons.js';
import {eye,feet,dist,clamp} from './market-physics.js';
import {W,map,cell,stairs} from './districts.js';
import {Pathfinder,corridor,squared} from './bot-navigation.js';
import {hear,Neighborhood,scan,remember} from './bot-senses.js';
import {ability,personality,botKit,manageWeapon,aim,random,optimal} from './bot-combat.js';
import {decide} from './bot-goals.js';

function mind(traits,level,p,t,settings){
    const offset=p.id*.037% .13;
    return {traits,skill:ability(level,settings),memory:new Map(),items:new Map(),sounds:[],danger:[],visits:[],
        visibleRecords:[],remembered:[],neighbors:[],avoid:new Map(),blocked:new Map(),priorities:{},
        path:[],index:0,goal:null,routeAt:0,checkAt:t+.72,lastX:p.x,lastY:p.y,escapeUntil:0,stuck:0,
        nextScan:t+offset,nextDecision:t+offset,nextMotor:t+offset,nextVisit:t,radioAt:0,gearAt:0,
        acquire:0,commit:0,underFire:0,lastCombat:-Infinity,swapAt:0,flankAt:0,holdAt:0,lootAt:0,
        changeAt:0,coverAt:0,nextShot:0,burst:0,spin:0,sweep:0,strafe:traits.side,
        correction:0,error:0,elevation:0,kick:0,dx:0,dy:0,vx:0,vy:0,jumpAt:0,
        input:{x:0,y:0,turn:0,tilt:0},anchor:null,failures:0,replans:0};
}
function route(ai,p,t){
    const b=p.brain,{avoid,blocked}=b;
    avoid.clear();
    for(const [k,until] of blocked)if(until<t)blocked.delete(k);
    for(const spot of b.danger){
        const k=cell(spot.x,spot.y);
        const cost=Math.max(0,1-(t-spot.at)/11)*b.traits.caution*b.skill.quality*3;
        for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++){
            const j=k+x+y*W;
            avoid.set(j,(avoid.get(j)||0)+cost);
        }
    }
    for(const q of b.neighbors){
        avoid.set(cell(q.x,q.y),4);
        const other=q.brain;
        if(other)for(let i=other.index;i<other.index+4&&i<other.path.length;i++){
            avoid.set(other.path[i].k,1.2);
        }
    }
    b.replans++;
    const path=ai.finder.search(p,b.goal,{avoid,blocked,bias:b.traits.side*b.traits.flank,
        skill:b.skill.quality,preferCover:b.traits.cover*.06});
    b.index=0;
    b.path=path||[];
    b.routeAt=t+random(1.6,2.9);
    if(!path){
        b.failures++;
        b.commit=b.patrolUntil=0;
        b.routeAt=t+.45;
        b.goal=null;
    }
}
function steer(ai,p,t){
    const b=p.brain,foe=p.target;
    if(p.action==='recover'&&b.escapeUntil<=t)p.action=b.interrupted;
    b.dx=b.dy=0;
    b.sprint=b.crouch=b.wantJump=false;
    let moving=false;
    if((p.action==='engage'||p.action==='reposition')&&foe){
        const d=dist(p,foe)||1;
        const push=clamp((d-(optimal(gear[p.slots[p.slot]])+b.traits.range)*.45)*.27,-.62,.87);
        const side=b.strafe*(.32+b.skill.quality*.35);
        const dx=(foe.x-p.x)/d,dy=(foe.y-p.y)/d;
        b.dx=dx*push-dy*side;b.dy=dy*push+dx*side;
        b.crouch=p.action==='engage'&&d>5&&b.strafe<0;
        moving=true;
    }else if(b.goal&&p.action!=='hold'){
        if(t>=b.routeAt)route(ai,p,t);
        let next=b.path[b.index];
        while(next&&squared(next,p)<.23**2&&Math.abs(feet(p)-next.z)<.45)next=b.path[++b.index];
        // Look ahead only through a swept, level corridor.
        for(let i=Math.min(b.path.length-1,b.index+3);i>b.index;i--){
            if(squared(p,b.path[i])<=16&&corridor(p,b.path[i],b.blocked.size?b.blocked:null)){b.index=i;next=b.path[i];break;}
        }
        if(!next&&b.goal&&squared(p,b.goal)>.25**2)next=b.goal;
        if(next){
            const d=dist(p,next)||1;
            // Ease off before stopping so feet stay planted at a hold point.
            const stop=next===b.goal?Math.min(1,d*2.8):1;
            b.dx=(next.x-p.x)*stop/d;b.dy=(next.y-p.y)*stop/d;
            b.sprint=!foe&&!p.refill&&!stairs[next.k]&&d>1.3&&
                (b.traits.pace>.95||p.action==='retreat'||p.action==='support'||!!ai.game.lit);
            b.crouch=(p.action==='cover'||p.action==='peek')&&d<1.35;
            if(map[next.k]&&next.z>feet(p)+.13&&d<=1.28&&!p.jump&&t>=b.jumpAt){
                b.wantJump=true;
                b.jumpAt=t+1.35;
                b.crouch=false;
            }
            b.anchor=next;
            moving=d>.18;
        }else{
            b.anchor=null;
            if(p.action==='cover')b.crouch=true;
            if(p.action==='shrine'&&p.team===1&&!ai.game.lit)b.sweep=Math.sin(t*.84+p.id)*1.07;
            if(p.action==='investigate'||p.action==='support')b.commit=0;
        }
    }else b.anchor=null;

    // Adapted from Yuka SeparationBehavior.calculate (MIT). Local physical
    // avoidance cannot update a target record or expose an unseen opponent.
    const near=ai.space.around(p,1.35,ai.near);
    for(const q of near){
        if(Math.abs(feet(q)-feet(p))>.96)continue;
        const x=p.x-q.x,y=p.y-q.y,len=Math.hypot(x,y)||.0001;
        const force=Math.max(0,1-len/1.28)*(q.team===p.team ? .83 : .48);
        b.dx+=force*x/(len*len);b.dy+=force*y/(len*len);
    }
    if(t>=b.checkAt){
        if(moving&&!p.jump&&Math.hypot(p.x-b.lastX,p.y-b.lastY)<.17){
            b.stuck++;
            b.failures++;
            b.escapeUntil=t+.37;
            b.strafe*=-1;
            // A look-ahead waypoint may be several cells away. Mark only
            // the immediate obstruction and keep the final goal reachable.
            if(b.anchor){
                const d=Math.max(1,dist(p,b.anchor));
                const k=cell(p.x+(b.anchor.x-p.x)/d,p.y+(b.anchor.y-p.y)/d);
                if(k!==b.goal?.k&&k!==cell(p.x,p.y))b.blocked.set(k,t+3.5);
            }
            b.routeAt=0;
            b.commit=0;
            if(b.stuck>=2){
                b.goal=null;b.patrolUntil=0;b.path=[];
                p.via=null;
            }
        }else b.stuck=0;
        b.checkAt=t+.72;b.lastX=p.x;b.lastY=p.y;
    }
    if(b.escapeUntil>t){
        const a=p.face+b.strafe*2.15;
        b.dx=Math.cos(a);b.dy=Math.sin(a);
        b.sprint=b.crouch=b.wantJump=false;
        if(p.action!=='recover')b.interrupted=p.action;
        p.action='recover';
    }
    const length=Math.max(1,Math.hypot(b.dx,b.dy));
    const pace=clamp(b.traits.pace*(.8+.19*b.skill.quality),.58,1);
    b.dx*=pace/length;b.dy*=pace/length;
    if(!moving&&!foe&&p.action!=='shrine'&&t>b.scanTurn){
        b.sweep=random(-1.85,1.85);b.scanTurn=t+1;
    }
}
function lookAt(p,b,t){
    if(b.clue&&b.clue.type==='impact'&&t-b.clue.at<.65)return b.clue;
    if(b.focus&&!b.focus.visible&&t-b.focus.at<1.32)return b.focus;
    if(p.action==='cover'&&b.focus)return b.focus;
    if(b.anchor&&squared(p,b.anchor)>.12)return b.anchor;
    if(b.goal&&squared(p,b.goal)>1)return b.goal;
    if(b.clue)return b.clue;
    return b.look;
}

export class BotDirector {
    constructor(game,settings={}){
        this.game=game;
        this.settings=settings;
        this.finder=new Pathfinder();
        this.profiles=new Map();
        this.near=[];
        this.measuring=false;
        this.metrics={total:0,updates:0,max:0};
        this.reset();
    }
    reset(){
        this.space=new Neighborhood();
        this.near.length=0;
    }
    dispose(){
        this.profiles.clear();
        this.reset();
        this.game=null;
    }
    spawn(p,level){
        let traits=this.profiles.get(p.id);
        if(!traits){
            traits=personality();
            this.profiles.set(p.id,traits);
        }
        const prev=p.brain;
        const b=p.brain=mind(traits,level,p,this.game.t,this.settings);
        b.look={x:p.x+Math.cos(p.face),y:p.y+Math.sin(p.face)};
        b.scanTurn=0;
        if(prev){
            if(prev.skill.level===level)b.skill=prev.skill;
            b.visits=prev.visits;
            b.danger=prev.danger;
        }
        p.personality=traits.name;p.difficulty=level;
        p.slots=botKit(traits);
        p.pitch=p.bloom=p.refill=0;
        p.zoom=false;p.stepDistance=0;
        this.game.equip(p);
        this.space.next=0;
    }
    noise(type,source,position=source,intensity=1){
        const game=this.game;
        const event={type,x:position.x,y:position.y,z:position.z??eye(position),
            id:source?.id,team:source?.team,intensity};
        for(const p of game.units)if(p.brain)hear(game,p,event);
    }
    hit(p){
        const b=p.brain,t=this.game.t;
        if(b){
            b.underFire=t+1.42;
            b.commit=0;
            remember(b.danger,{x:p.x,y:p.y,at:t},6);
        }
        if(this.game.ffa)return;
        for(const ally of this.game.units){
            if(ally!==p&&ally.hp&&ally.team===p.team&&ally.brain&&squared(p,ally)<144){
                remember(ally.brain.sounds,{x:p.x+random(-.8,.8),y:p.y+random(-.8,.8),
                    type:'ally',strength:.95,at:t,ready:t+random(.34,.85)},9);
            }
        }
    }
    update(p,dt){
        const g=this.game,t=g.t,b=p.brain;
        const start=this.measuring?performance.now():0;
        if(!g.dm){
            const level=p.team===g.team?'Medium':g.level==='Normal'?'Medium':g.level;
            if(level!==b.skill.level){b.skill=ability(level,this.settings);p.difficulty=level;}
        }
        if(t>=b.nextVisit){
            remember(b.visits,{x:p.x,y:p.y,at:t},12);
            b.nextVisit=t+2.5;
        }
        if(t>=b.nextScan){
            b.nextScan=t+random(.077,.113)-b.skill.quality*.027;
            scan(g,p,this.space);
        }
        if(t>=b.nextDecision){
            manageWeapon(g,p);
            decide(g,p);
            b.nextDecision=t+random(.19,.32)-b.skill.quality*.08;
        }
        if(t>=b.nextMotor){
            steer(this,p,t);
            b.nextMotor=t+random(.053,.084);
        }
        if(p.action==='collect'&&b.item&&squared(p,b.item)<1.36){
            g.ground.collect(p,b.item.uid);
            b.items.delete(b.item.uid);
            b.lootAt=t+5;b.commit=0;b.item=null;
        }
        const input=b.input;
        const smooth=1-Math.exp(-dt*(10+4*b.skill.quality));
        b.vx+=(b.dx-b.vx)*smooth;b.vy+=(b.dy-b.vy)*smooth;
        input.fire=aim(g,p,dt,lookAt(p,b,t));
        const c=Math.cos(p.face),s=Math.sin(p.face);
        input.y=c*b.vx+s*b.vy;input.x=c*b.vy-s*b.vx;
        input.jump=b.wantJump; b.wantJump=false;
        input.crouch=b.crouch;input.sprint=b.sprint;
        g.input(dt,input,p);
        if(this.measuring){
            b.ms=performance.now()-start;
            this.metrics.total+=b.ms;
            this.metrics.max=Math.max(this.metrics.max,b.ms);
            this.metrics.updates++;
        }
    }
    // Pull-only snapshots for tests and the later owner tools. No overlay,
    // performance timers or per-frame diagnostic allocations by default.
    inspect(id){
        const p=this.game.units[id],b=p?.brain;
        if(!b)return null;
        return structuredClone({action:p.action,target:p.target?.id??null,goal:b.goal?.k,
            path:b.path.slice(b.index).map(n=>n.k),blocked:[...b.blocked.keys()],
            vision:{face:p.face,fov:b.skill.fov,range:b.skill.range},contacts:[...b.memory.values()],
            sounds:b.sounds,items:[...b.items.values()],danger:b.danger,visits:b.visits,
            personality:b.traits,difficulty:b.skill,priorities:b.priorities,stuck:b.stuck,
            failures:b.failures,replans:b.replans,ms:b.ms,timing:this.metrics});
    }
    mesh(){return structuredClone(this.finder.graph.nodes);}
}
