const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Deathmatch}=require('../deathmatch.js');
const {dist,feet,angle,wrap,gear,Match}=require('../sunmarket.js');
const {stairs,map,cell,halls,galleries}=require('../districts.js');
const {scan}=require('../bot-senses.js');
const {ability,personality,personalities,aim,manageWeapon}=require('../bot-combat.js');
const {navigation,nearest,Pathfinder}=require('../bot-navigation.js');
const {Mesh}=require('../market-art.js');
const {droppedGun}=require('../market-renderer.js');
const idle={x:0,y:0,turn:0,tilt:0};
const tick=1/60;

function seed(t,n=1905){
    t.mock.method(Math,'random',()=>((n=(Math.imul(1664525,n)+1013904223)>>>0)/4294967296));
}
function at(p,x,y,face=0){
    Object.assign(p,{x,y,face,heading:face,safeUntil:0,vertical:0,jump:0,perch:0,pitch:0});
}
function observe(g,p,dt=.1){
    g.t+=dt;
    g.ai.space.next=0;
    g.ai.space.update(g);
    scan(g,p,g.ai.space);
}
function solo(){
    const g=new Deathmatch({bots:1,minutes:0,autoRespawn:false});
    g.me.hp=0;
    g.freeCamera();
    return g;
}

test('walk graph is connected in both directions, reroutes and avoids blocked cells',()=>{
    const pf=new Pathfinder(),{nodes,cells}=navigation();
    assert.equal(pf.graph,new Pathfinder().graph);
    assert.equal(nodes.filter(n=>stairs[n.k]).length,40);
    const incoming=new Map(nodes.map(n=>[n.k,[]]));
    for(const n of nodes)for(const e of n.edges)incoming.get(e.to).push(n.k);
    for(const reverse of [false,true]){
        const seen=new Set([cell(30,48)]);
        for(const k of seen){
            const next=reverse?incoming.get(k):cells[k].edges.map(e=>e.to);
            for(const i of next)seen.add(i);
        }
        assert.equal(seen.size,nodes.length);
    }
    const a=cells[cell(30,48)],b=cells[cell(30,42)];
    const route=pf.search(a,b),block=route[1].k;
    const other=pf.search(a,b,{blocked:new Set([block])});
    assert.equal(other.at(-1),b);
    assert.ok(!other.some(n=>n.k===block));
    assert.equal(pf.search(a,b,{blocked:new Set(a.edges.map(e=>e.to))}),null);
    assert.deepEqual(pf.search(a,b),route);
});

// Lock only the destination. All movement goes through the normal planner,
// steering, animation, acceleration, collision and jump/landing solver.
function traverse(g,x,y,tx,ty){
    const p=g.units[1];
    at(p,x,y);
    g.ai.spawn(p,'Medium');
    const b=p.brain,end=nearest({x:tx,y:ty});
    Object.assign(b,{goal:end,nextScan:Infinity,nextDecision:Infinity});
    p.action='patrol';
    let top=0,jumped=false;
    const visited=new Set();
    for(let frame=0;frame<60*25;frame++){
        const {x,y,phase}=p;
        g.step(tick,idle);
        const d=Math.hypot(p.x-x,p.y-y);
        assert.ok(d<=3.48*tick+1e-7);
        assert.ok(Math.abs(wrap(p.phase-phase-d*2*Math.PI/.94))<1e-7);
        const k=cell(p.x,p.y);
        visited.add(k);
        assert.ok(![1,3].includes(map[k]));
        top=Math.max(top,feet(p));
        jumped||=!!p.jump;
        if(dist(p,end)<.32&&Math.abs(feet(p)-end.z)<.12&&!p.jump)return {visited,top,jumped};
    }
    assert.fail('Did not arrive at '+tx+', '+ty);
}
test('bot crosses both galleries, all stair approaches, halls and indoor/outdoor crates',t=>{
    seed(t);
    const g=solo();
    for(const {x,y} of galleries){
        for(const [start,end] of [[15.5,35.5],[35.5,15.5]]){
            const r=traverse(g,x+2.5,start,x+2.5,end);
            assert.ok(r.visited.has(cell(x+2,y+4)));
            assert.ok(r.top>1.59&&r.top<1.61);
            assert.ok(!r.jumped);
        }
        // Previously allowed a horizontal shortcut straight into a stair wall.
        traverse(g,x+5.5,18.5,x+2.5,19.5);
    }
    for(const {x,y} of halls){
        const r=traverse(g,x+3.5,y-.5,x+3.5,y+8.5);
        assert.ok(r.visited.has(cell(x+3,y+3)));
        assert.ok(traverse(g,x+3.5,y+3.5,x+1.5,y+1.5).jumped);
    }
    assert.ok(traverse(g,26.5,17.5,26.5,16.5).jumped);
});
test('stall detector backs away and replans after losing progress',t=>{
    seed(t);const g=solo(),p=g.units[1],b=p.brain;
    at(p,30.5,48.5,-Math.PI/2);
    Object.assign(b,{lastX:p.x,lastY:p.y,nextDecision:Infinity,nextScan:Infinity,goal:nearest({x:30,y:42})});
    p.action='patrol';
    for(let i=0;i<49;i++){g.step(tick,idle);at(p,30.5,48.5,-Math.PI/2);}
    assert.ok(b.failures>0&&b.blocked.size);
    for(let i=0;i<420;i++)g.step(tick,idle);
    assert.ok(b.replans>1);
    assert.ok(p.y<44);
});

test('vision has a cone, delay, partial exposure, occlusion, protection and expiring snapshots',t=>{
    seed(t);
    const g=new Deathmatch({bots:1,difficulty:'Expert'},{perception:{fov:80}});
    const [q,p]=g.units,b=p.brain;
    at(p,27.5,24.5);
    at(q,32.5,24.5);
    observe(g,p);
    assert.equal(b.skill.fov,80);
    assert.equal(b.memory.size,0); // clock tower
    at(q,27.5,20.5);
    observe(g,p);
    assert.equal(b.memory.size,0); // outside FOV
    p.face=angle(p,q);
    q.safeUntil=1;
    observe(g,p);
    assert.equal(p.target,null);
    assert.equal(b.focus,null);
    q.safeUntil=0;
    observe(g,p);
    assert.equal(p.target,null);
    for(let i=0;i<5;i++)observe(g,p);
    assert.equal(p.target.id,0);
    assert.notEqual(p.target,q);
    g.cloud={x:27.5,y:22.5,end:10};
    observe(g,p);
    assert.equal(p.target,null);
    g.cloud=null;
    at(q,32.5,24.5);
    p.face=0;
    observe(g,p);
    assert.equal(b.focus.x,27.5);
    assert.ok(!b.focus.visible);
    observe(g,p,10);
    assert.equal(b.memory.size,0);
    at(p,6.5,18.5);at(q,11.5,18.5);
    observe(g,p);
    assert.ok(b.focus.partial);
    assert.ok(b.focus.ready-g.t>b.skill.reaction);
});

test('hearing attenuates through walls, approximates location and distinguishes stealth',t=>{
    seed(t);
    const g=new Deathmatch({bots:1,difficulty:'Hard'});
    const [q,p]=g.units,b=p.brain;
    at(p,27.5,24.5);at(q,32.5,24.5);
    g.ai.noise('creep',q);g.ai.noise('step',q);
    assert.equal(b.sounds.length,0);
    g.ai.noise('sprint',q);
    assert.equal(b.sounds.length,1);
    const behind=b.sounds[0];
    assert.notEqual(behind.x,q.x);
    assert.ok(behind.ready>g.t);
    at(q,27.5,19.5);
    g.ai.noise('sprint',q);
    assert.ok(b.sounds.at(-1).strength>behind.strength);
    at(q,27.5,22.5);
    for(const type of ['step','sprint','reload','jump','landing','impact','gunfire','explosion']){
        g.ai.noise(type,q);
        assert.equal(b.sounds.at(-1).type,type);
    }
    observe(g,p,.001);
    assert.equal(b.clue,null);
    observe(g,p,.8);
    assert.ok(b.clue);
    assert.equal(p.target,null);
    observe(g,p,8);
    assert.equal(b.clue,null);
    assert.equal(b.sounds.length,0);
});
test('TDM shares delayed approximate reports and holds fire around an ally',t=>{
    seed(t);
    const g=new Deathmatch({mode:'team',bots:3});
    const [q,p,r,ally]=g.units;
    r.hp=0;
    at(q,30.5,43.5);at(p,30.5,48.5,-Math.PI/2);at(ally,30.5,46.5,Math.PI/2);
    for(let i=0;i<65&&!ally.brain.sounds.length;i++)observe(g,p);
    const report=ally.brain.sounds[0];
    assert.equal(report.type,'ally');
    assert.ok(report.ready>g.t&&report.ready-g.t>=.34);
    assert.ok(!p.brain.memory.has(ally.id));
    assert.equal(p.target.id,0);
    observe(g,ally,.01);
    assert.equal(ally.brain.clue,null);
    observe(g,ally,1);
    assert.equal(ally.brain.clue.type,'ally');
    assert.equal(ally.target,null);
    for(let i=0;i<50;i++)assert.equal(aim(g,p,tick,q),false);
    g.hurt(p,ally,100);
    assert.equal(ally.hp,100);
});
test('FFA evaluates the closer bot without preferring a human and respects a turn limit',t=>{
    seed(t);
    const g=new Deathmatch({bots:2,difficulty:'Expert'},{perception:{turnRate:2}});
    const [q,p,r]=g.units;
    at(p,30.5,48.5,-Math.PI/2);
    at(r,30.5,46.5);at(q,30.5,42.5);
    for(let i=0;i<8;i++)observe(g,p);
    assert.equal(p.target.id,r.id);
    p.face+=1;
    const before=p.face;
    assert.ok(!aim(g,p,tick,q));
    assert.ok(Math.abs(wrap(before-p.face))<=2*tick);
    r.safeUntil=10;
    observe(g,p);
    assert.equal(p.target,null);
    assert.equal(p.brain.focus.id,q.id);
    assert.ok(p.brain.acquire>g.t);
});

test('persistent traits are independent of reaction tiers, and diagnostics are read-only snapshots',t=>{
    seed(t);
    const ranges={Easy:[.45,.75],Medium:[.30,.50],Hard:[.20,.35],Expert:[.15,.28]};
    for(const [level,[lo,hi]] of Object.entries(ranges))for(let i=0;i<50;i++){
        const s=ability(level);
        assert.ok(s.reaction>=lo&&s.reaction<=hi);
    }
    assert.equal(personalities.length,9);
    for(const name of personalities)assert.notDeepEqual(personality(name),personality(name));
    assert.ok(personality('Rusher').pace>personality('Cautious').pace);
    const g=new Deathmatch({bots:10},{diagnostics:true}),p=g.units[1];
    for(let i=0;i<40;i++)g.step(tick,idle);
    const info=g.ai.inspect(p.id);
    assert.ok(info.ms>=0&&info.timing.updates>0);
    assert.ok(info.priorities.explore>0&&info.path.length);
    assert.ok(g.ai.mesh().length>1900);
    info.personality.push=0;
    assert.notEqual(p.brain.traits.push,0);
    const old=p.brain;
    p.safeUntil=0;
    g.hurt(g.me,p,200);
    g.t+=2;g.respawn(p);
    assert.equal(p.brain.traits,old.traits);
    assert.equal(p.brain.skill,old.skill);
    assert.equal(p.brain.memory.size,0);
    assert.equal(p.brain.sounds.length,0);
    assert.ok(g.protected(p));
    g.dispose();
    assert.equal(g.ai.profiles.size,0);
    assert.equal(g.ai.game,null);
});
test('bot gunfire uses the same damage, recoil, spread, cover and reload path as player shots',t=>{
    seed(t);
    const g=new Deathmatch({bots:1}),[q,p]=g.units;
    at(q,30.5,44.5);at(p,30.5,48.5,-Math.PI/2);
    p.slots=[4,2,15];
    g.equip(p);
    p.pitch=(.56-.79)/4;
    g.fire(false,p);
    assert.equal(q.hp+q.shield,150-gear[4].power);
    assert.equal(p.ammo[0],gear[4].cap-1);
    assert.equal(p.stats.hits,1);
    assert.ok(p.bloom>0&&p.brain.kick>0);
    at(p,27.5,24.5);at(q,32.5,24.5);
    p.wait=0;g.fire(false,p);
    assert.equal(p.stats.shots,2);
    assert.equal(p.stats.hits,1);
    p.ammo[0]=0;p.reserve[0]=0;
    manageWeapon(g,p);
    assert.equal(p.slot,1);
    p.ammo[1]=1;g.t=4;
    manageWeapon(g,p);
    assert.ok(p.refill);
    const reserve=p.reserve[1];
    for(let i=0;i<110;i++)g.input(tick,idle,p);
    assert.equal(p.ammo[1],gear[2].cap);
    assert.equal(p.reserve[1],reserve-gear[2].cap+1);
});
test('both modes stay active without a human and respect invulnerability and team totals',t=>{
    seed(t);
    for(const mode of ['ffa','team']){
        const g=new Deathmatch({bots:8,mode,autoRespawn:false,minutes:1});
        g.me.hp=0;g.freeCamera();
        const protectedHits=[];
        const hurt=g.hurt.bind(g);
        g.hurt=(a,b,d,h)=>{
            const old=b.hp+b.shield,protectedNow=g.protected(b);
            hurt(a,b,d,h);
            if(protectedNow&&b.hp+b.shield!==old)protectedHits.push(b.name);
        };
        while(!g.result){g.step(tick,idle);g.events.length=0;}
        assert.deepEqual(protectedHits,[]);
        const count=k=>g.units.reduce((s,p)=>s+p.stats[k],0);
        assert.ok(count('kills')>2&&count('hits')<count('shots'));
        assert.equal(count('kills'),count('deaths'));
        if(!g.ffa)assert.equal(count('kills'),g.teams[0]+g.teams[1]);
        assert.equal(g.me.stats.deaths+g.me.stats.kills,0);
    }
});
test('each death drops guns once, never blades, and exchanges the actual ammo in flipped slots',t=>{
    seed(t);
    for(const mode of ['ffa','team']){
        const g=new Deathmatch({bots:1,mode},{controller(){}});
        const [p,b]=g.units;
        at(p,30.5,47,-Math.PI/2);at(b,30.5,46);
        g.swapSlots();
        b.slots=[11,0,15];g.equip(b);
        b.ammo[0]=3;b.reserve[0]=7;
        b.slot=2;
        g.hurt(p,b,200);g.hurt(p,b,200);
        const items=g.ground.items;
        assert.deepEqual(items.map(i=>i.id),[11,0]);
        assert.ok(items.every(i=>!i.rare));
        const id=items[0].uid;
        assert.ok(!g.ground.collect(b,id));
        assert.ok(g.ground.collect(p,id));
        assert.ok(!g.ground.collect(p,id));
        assert.deepEqual(p.slots,[2,11,15]);
        assert.equal(p.slot,1);
        assert.deepEqual([p.ammo[1],p.reserve[1]],[3,7]);
        assert.deepEqual(items.map(i=>i.id),[0,4]);
        g.step(2,idle);g.hurt(b,p,200);
        assert.deepEqual(items.map(i=>i.id),[0,4,2,11]);
        g.step(2,idle);
        assert.deepEqual(p.slots,[2,4,15]);
        g.step(36,idle);
        assert.equal(items.length,0);
    }
});
test('map-only fixture glows only while dropped, stays unique through exchanges and survives cleanup',t=>{
    seed(t);
    // Power equipment itself is a later task. No map weapon is in the shipped catalog.
    const g=new Deathmatch({bots:1}),[p,b]=g.units;
    const power={...gear[4],id:gear.length,source:'map'};
    gear.push(power);
    t.after(()=>gear.pop());
    at(p,30.5,47);at(b,30.5,46);
    b.slots=[power.id,0,15];g.equip(b);
    g.hurt(p,b,200);
    const [item,normal]=g.ground.items;
    assert.ok(item.rare&&!normal.rare);
    const mesh=new Mesh(80);
    const count=i=>{mesh.n=0;droppedGun(mesh,i,0);return mesh.n;};
    assert.ok(count(item)>count({...item,rare:false}));
    assert.equal(count({...normal,id:15}),0);
    g.ground.tick(60);
    assert.deepEqual(g.ground.items,[item]);
    assert.ok(g.ground.collect(p,item.uid));
    assert.equal(g.ground.items.filter(i=>i.rare).length,0);
    g.ground.release(p);
    for(let i=0;i<100;i++)g.ground.drop(p,1);
    assert.equal(g.ground.items.filter(i=>i.rare).length,1);
    assert.equal(g.ground.items.length,72);
    g.dispose();
    assert.equal(g.ground.items.length,0);
});
test('classic loadouts, pickup visibility, equipment hook and cleanup on next round',t=>{
    seed(t);
    const g=new Match(),p=g.me,b=g.units[5];
    at(p,27.5,24.5);at(b,32.5,24.5);
    g.hurt(p,b,200);
    assert.equal(g.ground.items.length,2);
    const gun=g.ground.items[0];
    assert.ok(!g.ground.collect(p,gun.uid));
    at(p,gun.x,gun.y);
    assert.ok(g.ground.collect(p,gun.uid));
    const fixture={kind:'fixture',uid:99,x:p.x,y:p.y,z:0};
    g.ground.register('fixture',{score:()=>.8,collect:()=>true,use:()=>42});
    g.ground.items.push(fixture);
    assert.equal(g.ground.evaluate(p,fixture),.8);
    assert.ok(g.ground.collect(p,fixture.uid));
    assert.equal(g.ground.activate(p,'fixture'),42);
    g.prepare();
    assert.equal(g.ground.items.length,0);
    assert.equal(g.me.slots[0],gun.id);
    assert.ok(!g.ai.measuring);
});


test('desktop and touch players can pick up the aimed-at weapon, retaining both ammo counts', async t=>{
    const {chromium}=require('playwright');
    const {readFileSync}=require('node:fs');
    const {join}=require('node:path');
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
    t.after(()=>browser.close());
    const errors=[];
    for(const phone of [false,true]){
        const page=await browser.newPage({viewport:phone?{width:393,height:852}:{width:960,height:540},
            isMobile:phone,hasTouch:phone});
        page.setDefaultTimeout(25000);
        page.on('pageerror',e=>errors.push(e.message));
        page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
        await page.route('**/*',r=>{
            const file=new URL(r.request().url()).pathname.slice(1);
            if(!/^[a-z-]+\.(html|js|css|svg|webp|bin)$/.test(file))return r.abort();
            const path=join(__dirname,'..',file);
            if(file!=='solstice.js')return r.fulfill({path});
            return r.fulfill({contentType:'text/javascript',body:readFileSync(path,'utf8')+
                '\nObject.defineProperty(window,"sim",{get:()=>game});'});
        });
        await page.goto('https://localhost/solstice.html');
        await page.selectOption('#botCount','1');
        if(phone)await page.tap('#deploy');else await page.click('#deploy');
        await page.waitForSelector('#score');
        await page.evaluate(()=>{
            const [p,b]=sim.units;
            sim.controller=()=>{};
            Object.assign(b,{x:30.5,y:44.8,face:0,heading:0,hp:100,safeUntil:0,slots:[11,0,15]});
            sim.equip(b);b.ammo[0]=3;b.reserve[0]=7;
            sim.hurt(p,b,500);
            b.readyAt=Infinity;
            const item=sim.ground.items[0];
            item.rare=true;
            Object.assign(p,{x:item.x,y:item.y+1.17,face:-Math.PI/2,pitch:-.49});
        });
        await page.waitForFunction(()=>document.querySelector('#prompt').textContent.includes('Eclipse'));
        if(phone)await page.tap('#use');else await page.keyboard.press('e');
        await page.waitForFunction(()=>sim.me.slots[0]===11);
        assert.deepEqual(await page.evaluate(()=>[sim.me.slot,sim.me.ammo[0],sim.me.reserve[0],
            sim.ground.items.map(i=>i.id),sim.ground.items.some(i=>i.rare)]),[0,3,7,[0,4],false]);
        await page.close();
    }
    assert.deepEqual(errors,[]);
});
