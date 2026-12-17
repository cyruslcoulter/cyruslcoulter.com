import {gear} from './weapons.js';
import {cell,W,H,stairs} from './districts.js';
import {dist,visible,angle} from './market-physics.js';
import {navigation,nearest,squared} from './bot-navigation.js';
import {random,weaponValue,optimal} from './bot-combat.js';

const pick=a=>a[Math.floor(Math.random()*a.length)];
function patrol(game,p){
    const b=p.brain,{traits}=b;
    const {nodes,high}=navigation();
    let best=-Infinity,choice;
    for(let i=0;i<12;i++){
        const elevated=traits.name==='Sniper'&&i<4;
        const n=pick(elevated?high:i<4?game.routes:nodes);
        if(!n||dist(p,n)<4)continue;
        let score=Math.random()*4;
        for(const v of b.visits){
            if(squared(v,n)<49)score-=5*traits.curiosity*(1-(game.t-v.at)/35);
        }
        for(const v of b.danger)if(squared(v,n)<49)score-=2*traits.caution;
        if(!game.ffa)for(const q of b.neighbors){
            if(q.team===p.team&&squared(q.brain?.goal||q,n)<16)score-=4;
        }
        score-=Math.abs(dist(p,n)-14)*.12;
        if(elevated)score+=3;
        if(traits.name==='Sniper')score+=(n.range||0)*.15;
        if(Math.abs(n.y-H/2)<9)score+=1.65*traits.push;
        if(score>best){best=score;choice=n;}
    }
    return choice||pick(nodes);
}

function position(p,contact,behavior){
    const b=p.brain,{cells}=navigation();
    const origin=nearest(p);
    let choice=origin,best=-Infinity;
    const separation=dist(p,contact);
    const turn=angle(p,contact);
    for(let i=0;i<23;i++){
        const bearing=turn+(behavior==='flank'?b.strafe*random(.62,1.76):random(-Math.PI,Math.PI));
        const r=behavior==='flank'?random(3,7):random(1,5.5);
        const x=p.x+Math.cos(bearing)*r,y=p.y+Math.sin(bearing)*r;
        if(x<=1||x>=W-1||y<=1||y>=H-1)continue;
        const n=cells[cell(x,y)];
        if(!n||stairs[n.k]||Math.abs(n.z-origin.z)>1.2)continue;
        const d=dist(n,contact),open=visible(n,contact,contact.z ?? .6);
        let score=n.cover*.52+Math.random()*.55-r*.16;
        if(behavior==='cover'||behavior==='retreat')score+=open?-4:3;
        if(behavior==='retreat')score+=d-separation;
        if(behavior==='flank')score+=Math.min(3,r*.6)-Math.abs(d-separation)*.36;
        if(behavior==='peek')score+=open?4:-4;
        if(score>best){best=score;choice=n;}
    }
    return choice;
}

function loot(game,p){
    const b=p.brain;
    let value=.12,item=null;
    for(const r of b.items.values()){
        const gun=gear[r.id];
        let score=0;
        if(r.kind==='gun'&&r.loaded&&gun){
            const slot=gun.slot;
            const equipped=gear[p.slots[slot]];
            score=weaponValue(gun,b,b.traits.range)-weaponValue(equipped,b,b.traits.range);
            if(!p.ammo[slot]&&!p.reserve[slot])score+=1.1;
            if(r.rare)score+=.8;
        }else score=game.ground.evaluate(p,r);
        score-=dist(r,p)*.022+(game.t-r.at)*.034;
        if(score>value){value=score;item=r;}
    }
    b.item=item;
    return item?value+.53:0;
}

// Adapted from Yuka Think.arbitrate (MIT). Keep a committed goal unless the
// world changes enough to interrupt it. Evaluate spatial candidates only
// for the winning goal, never for every option on every physics step.
export function decide(game,p){
    const b=p.brain,t=game.t,traits=b.traits,skill=b.skill;
    const enemy=p.target,last=t>=b.acquire?b.focus:null;
    const near=enemy?dist(p,enemy):Infinity;
    const arrival=b.goal&&squared(p,b.goal)<.64;
    if(!game.dm&&p.via&&(dist(p,p.via)<1||t>32))p.via=null;
    const objective=!game.dm&&(game.lit||p.via||p.site);
    const urgent=game.lit&&p.team===1;
    const newThreat=enemy&&b.opponent!==enemy.id;
    b.opponent=enemy?.id;
    const observing=p.action==='hold'||p.action==='reposition'||p.action==='engage';
    const lost=!enemy&&(p.action==='engage'||p.action==='advance'||p.action==='reposition');
    if(t<b.commit&&!newThreat&&!lost&&(!urgent||p.action==='shrine')&&
        (!arrival||observing)&&!(b.underFire>t&&p.action==='patrol')&&
        (!p.refill||p.action==='reload'||p.action==='cover'))return;
    const hasCover=nearest(p)?.cover>0;
    const danger=b.underFire>t;
    const fought=t-b.lastCombat<4;
    const wounded=1-p.hp/100;
    const utility=b.priorities;
    const preferred=(traits.range+optimal(gear[p.slots[p.slot]]))*.5;
    const targets=enemy||last||b.danger.at(-1);
    const investigate=b.clue&&(!last||b.clue.at>last.at);
    const known=!enemy&&last&&t-last.at<skill.memory;
    const fighting=enemy&&(!urgent||game.time>9);
    utility.patrol=game.dm ? .32 : 0;
    utility.explore=game.dm ? .23*traits.curiosity:0;
    utility.shrine=objective?(urgent?2.4:.55):0;
    utility.search=known ? .7*(1-(t-last.at)/skill.memory):0;
    utility.pursue=known&&dist(last,p)>2 ? .72*traits.push:0;
    utility.investigate=investigate ? .65*traits.curiosity:0;
    utility.support=investigate&&b.clue.type==='ally' ? .96 : 0;
    utility.collect=t>b.lootAt&&!enemy?loot(game,p):0;
    utility.reload=p.refill ? .93 : 0;
    utility.engage=fighting?1.05:0;
    utility.advance=fighting&&near>preferred+1 ? .95*traits.push:0;
    utility.flank=fighting&&near>4&&t>=b.flankAt ? .68*traits.flank*(.85+skill.quality*.52):0;
    utility.retreat=targets&&(danger||fighting||fought)?
        (wounded*.92+(near<preferred*.5 ? .34 : 0)+(p.refill ? .42 : 0))*traits.caution:0;
    utility.cover=targets&&(danger||fighting||p.refill&&fought)&&t>b.coverAt?
        (.39+skill.quality*.55+(danger ? .26 : 0)+(p.refill ? .69 : 0))*traits.cover:0;
    utility.peek=targets&&p.action==='cover'&&!p.refill?1.33:0;
    utility.hold=!fighting&&!urgent&&t>b.holdAt&&hasCover&&arrival?
        traits.cover*.42+(traits.name==='Sniper' ? .57 : 0):0;
    utility.reposition=fighting&&timeToMove(b,t) ? .99*traits.pace:0;
    let bestDesirability=-1,goal='patrol';
    for(const id in utility){
        const score=utility[id];
        if(!score)continue;
        const desirability=score*random(.81,.99+(1-skill.quality)*.56);
        if(desirability>bestDesirability){bestDesirability=desirability;goal=id;}
    }
    const previous=p.action;
    p.action=goal;
    b.commit=t+random(.58,1.34)*traits.patience;
    b.strafe=Math.random()<.62?traits.side:-traits.side;
    b.sweep=0;
    let point;
    switch(goal){
        case 'shrine':point=objective;break;
        case 'collect':point=b.item;break;
        case 'investigate':case 'support':point=b.clue;break;
        case 'search':case 'pursue':
            point=last;
            if(squared(p,point)<1){
                b.memory.delete(point.id);b.focus=null;b.sweep=random(-1.8,1.8);
                point=patrol(game,p);
            }
            break;
        case 'hold':
            point=p;b.sweep=random(-1.65,1.65);
            b.holdAt=t+6;
            b.commit=t+random(1.1,2.25);
            break;
        case 'reload':point=b.goal||p;break;
        case 'advance':point=enemy;break;
        case 'cover':case 'flank':case 'peek':case 'retreat':
            point=position(p,targets,goal);
            if(goal==='cover')b.coverAt=t+random(2.3,4.4);
            if(goal==='flank'){b.flankAt=t+5;b.commit=t+2.1;}
            break;
        case 'engage':case 'reposition':
            b.changeAt=t+random(1.3,3.2);
            point=p;
            break;
        default:
            if((previous==='explore'||previous==='patrol')&&b.goal&&!arrival&&t<b.patrolUntil)point=b.goal;
            else{
                point=patrol(game,p);
                b.patrolUntil=t+random(8,16);
            }
            break;
    }
    const n=nearest(point||p);
    if(!b.goal||b.goal.k!==n.k||previous!==p.action&&observing){
        b.goal=n;
        b.routeAt=0;
    }
}
function timeToMove(b,t){return b.changeAt<t;}
