// Run with node tests/bot-benchmark.mjs [minutes] [bot counts...]
// Seeded bot-only matches. Timings cover the AI and the full simulation,
// separately, without drawing, desktop input, asset loading or audio.
import {Deathmatch,assignments,levels} from '../deathmatch.js';
import {dist} from '../market-physics.js';
import {cell,stairs,ceiling} from '../districts.js';

const idle={x:0,y:0,turn:0,tilt:0},tick=1/60;
const minutes=Number(process.argv[2]||5);
const counts=process.argv.length>3?process.argv.slice(3).map(Number):[4,8,12,16,24];
let seed=0;
Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
const round=(n,places=2)=>Number(n.toFixed(places));
const accuracy=Object.fromEntries(levels.map(name=>[name,{shots:0,hits:0,kills:0,deaths:0}]));
const actions={},styles={};
for(const mode of ['ffa','team'])for(const bots of counts){
    seed=18976+bots;
    // Add extra competitors only in the stress harness. The normal device
    // caps, player spawn rules and the production launcher are unchanged.
    const g=new Deathmatch({mode,minutes,autoRespawn:false,bots:0},{diagnostics:true});
    g.me.hp=0;
    g.freeCamera();
    const mix=assignments({...g.settings,bots});
    for(let id=1;id<=bots;id++){
        const team=g.ffa?id:id%2,difficulty=mix[id-1];
        const p={id,name:'Bot '+id,team,difficulty,enemy:!!team,hp:0,attackers:new Map(),
            effects:new Map(),lastKill:-Infinity,stats:{...g.me.stats}};
        g.units.push(p);
        if(!g.respawn(p,true))throw Error('No initial spawn');
    }
    g.order=[...g.units];
    g.rank();
    const units=g.units.slice(1),times=[],ai=[];
    let distance=0,hits=0,life=0,kills=0,failures=0,stalled=0,active=0,picked=0;
    const touched=new Set();
    const hurt=g.hurt.bind(g),collect=g.ground.collect.bind(g.ground);
    g.ground.collect=(p,id)=>{const ok=collect(p,id);if(ok)picked++;return ok;};
    g.hurt=(a,b,d,h)=>{
        const old=b.hp;
        hurt(a,b,d,h);
        if(old===b.hp)return;
        distance+=dist(a,b);hits++;
        if(!b.hp){
            kills++;
            life+=g.t-b.born;
            failures+=b.brain.failures;
        }
    };
    for(const p of units)p.born=0;
    while(!g.result){
        const start=performance.now(),before=g.ai.metrics.total;
        g.step(tick,idle);
        times.push(performance.now()-start);
        ai.push(g.ai.metrics.total-before);
        for(const e of g.events)if(e.type==='spawn'){e.p.born=g.t;e.p.still=0;}
        g.events.length=0;
        for(const p of units){
            if(!p.hp)continue;
            const b=p.brain;
            const k=cell(p.x,p.y);
            if(stairs[k]||ceiling[k])touched.add(k);
            active++;
            const ordered=Math.hypot(b.dx,b.dy)>.25;
            p.still=ordered&&!p.jump&&p.blend<.07?(p.still||0)+tick:0;
            if(p.still>.3)stalled++;
            actions[p.action]=(actions[p.action]||0)+1;
            const style=styles[p.personality]??={frames:0,sprint:0,shelter:0,flank:0};
            style.frames++;style.sprint+=Number(p.sprinting);
            style.shelter+=Number(['cover','retreat','hold'].includes(p.action));
            style.flank+=Number(p.action==='flank');
        }
    }
    for(const p of units){
        if(p.hp)failures+=p.brain.failures;
        for(const k of Object.keys(accuracy[p.difficulty]))accuracy[p.difficulty][k]+=p.stats[k];
    }
    const p95=a=>round(a.sort((a,b)=>a-b)[Math.floor(a.length*.95)],3);
    console.log({mode,bots,kills,perMinute:round(kills/minutes),lifeSec:round(life/(kills||1)),
        hitDist:round(distance/(hits||1)),stalledPct:round(100*stalled/active,3),recoveries:failures,
        indoorsAndStairs:touched.size,picked,aiMeanMs:round(g.ai.metrics.total/times.length,3),
        aiP95Ms:p95(ai),simP95Ms:p95(times),items:g.ground.items.length});
    g.dispose();
}
for(const v of Object.values(accuracy))v.accuracy=round(100*v.hits/(v.shots||1));
for(const v of Object.values(styles))for(const k of ['sprint','shelter','flank'])v[k]=round(100*v[k]/v.frames);
console.table(accuracy);console.table(styles);console.log(actions);
