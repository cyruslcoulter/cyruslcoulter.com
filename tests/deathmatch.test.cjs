const {test}=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');
const rules=import('../deathmatch.js');
const idle={x:0,y:0,turn:0,tilt:0};
const passive={controller(){}};
function shot(g,a,b,damage=200,head=false){
    g.attack(a);
    g.hurt(a,b,damage,head);
}
function ready(g){
    for(const p of g.units)p.safeUntil=0;
    return g.units;
}

test('default deathmatch, every clock setting, unlimited exploration and first limit reached',async()=>{
    const {Deathmatch}=await rules;
    const start=new Deathmatch();
    assert.ok(start.ffa);
    assert.equal(start.time,600);
    assert.equal(start.settings.limit,0);
    assert.equal(start.settings.difficulty,'Mixed');
    for(const mode of ['ffa','team']){
        for(const minutes of [5,10,15,20,30,6.25,0]){
            const g=new Deathmatch({minutes,bots:0,mode,limit:10});
            assert.equal(g.units.length,1);
            const until=minutes?minutes*60:7200;
            // Advance the simulated clock with no opponents and no movement.
            for(let i=0;i<until-1;i++)g.step(1,idle);
            assert.equal(g.result,null);
            g.step(1,idle);
            if(!minutes){assert.equal(g.time,Infinity);assert.equal(g.result,null);}
            else {assert.equal(g.time,0);assert.equal(g.result.why,'Time limit');assert.equal(g.result.elapsed,until);}
        }
        for(const limit of [10,25,50,100,3,0]){
            const g=new Deathmatch({minutes:30,limit,bots:1,mode},passive);
            const [p,b]=ready(g);
            for(let i=0;i<(limit||125);i++){
                assert.equal(g.result,null);
                shot(g,p,b);
                if(!g.result){g.step(2,idle);g.step(3.1,idle);}
            }
            if(limit){
                assert.equal(g.result.why,'Elimination limit');
                assert.ok(g.result.won);
                assert.equal(p.stats.kills,limit);
                assert.ok(g.time>0);
                const t=g.t;
                g.step(30,idle);
                assert.equal(g.t,t);
            }else assert.equal(g.result,null);
        }
    }
});

test('mixed difficulty distribution, fixed levels, custom weights and hardware limits',async()=>{
    const {Deathmatch,levels,botLimit}=await rules;
    assert.deepEqual([botLimit(2,false),botLimit(8,true),botLimit(16,false)],[5,9,15]);
    const count=g=>levels.map(d=>g.units.filter(p=>p.difficulty===d).length);
    const g=new Deathmatch({bots:10},passive);
    assert.deepEqual(count(g),[2,4,3,1]);
    assert.equal(new Set(g.units.map(b=>b.name)).size,11);
    const skills=g.units.map(p=>p.skill);
    for(const p of ready(g).slice(1))shot(g,g.me,p);
    g.step(2,idle);
    assert.deepEqual(g.units.map(p=>p.skill),skills);
    assert.deepEqual(count(new Deathmatch({bots:8,difficulty:'Custom',mix:[0,25,25,50]})),[0,2,2,4]);
    for(const difficulty of levels){
        const m=new Deathmatch({difficulty});
        assert.ok(m.units.slice(1).every(p=>p.difficulty===difficulty&&p.skill===(difficulty==='Medium'?'Normal':difficulty)));
    }
    for(const options of [{bots:-1},{bots:16},{minutes:-1},{limit:3.5},{difficulty:'Custom',mix:[1,1,1,1]}])
        assert.throws(()=>new Deathmatch(options),RangeError);
});

test('team balancing, friendly fire and combined score limit across multiple players',async()=>{
    const {Deathmatch}=await rules;
    for(const bots of [0,1,2,6,9,15]){
        const g=new Deathmatch({mode:'team',bots});
        const n=g.units.filter(p=>!p.team).length;
        assert.ok(Math.abs(2*n-g.units.length)<=1);
        assert.ok(g.units.every(p=>p.enemy===(p.team!==g.team)));
    }
    const g=new Deathmatch({mode:'team',bots:3,limit:2},passive);
    const [p,b,ally,c]=ready(g);
    shot(g,p,ally);
    assert.equal(ally.hp,100);
    assert.equal(p.stats.damage,0);
    shot(g,p,b);
    assert.equal(g.result,null);
    shot(g,ally,c);
    assert.deepEqual(g.teams,[2,0]);
    assert.equal(g.result.winner,'Sun');
    assert.equal(p.stats.kills,1);
    const ffa=new Deathmatch({bots:15});
    assert.equal(new Set(ffa.units.map(p=>p.team)).size,16);
});

test('damage is capped, assists are per victim, accuracy counts one hit per trigger, lead and revenge feedback',async()=>{
    const {Deathmatch,kd,percent}=await rules;
    const g=new Deathmatch({bots:4},passive);
    const [p,a,b,c,d]=ready(g);
    shot(g,p,a,35);
    shot(g,a,p,240,true);
    assert.deepEqual(p.recap,{killer:a.name,weapon:(await import('../sunmarket.js')).gear[a.slots[a.slot]].name,
        received:150,dealt:35,health:a.hp});
    assert.equal(a.stats.damage,150);
    assert.equal(a.stats.headshots,1);
    assert.equal(p.rank,5);
    g.step(2,idle);
    shot(g,p,a,200,true);
    assert.equal(p.rank,1);
    assert.equal(a.rank,1);
    shot(g,p,b);
    g.hurt(p,c,5);
    assert.equal(p.stats.hits,3);
    assert.equal(p.stats.shots,3);
    shot(g,p,c);
    assert.equal(p.stats.streak,3);
    assert.equal(p.stats.longest,3);
    assert.equal(p.stats.damage,450);
    assert.equal(kd(p.stats),'3.00');
    assert.equal(percent(p.stats.headshots,p.stats.kills),'33%');
    const feedback=()=>g.events.filter(e=>e.type==='award').map(e=>e.text).join(' ');
    for(const title of ['Revenge','Headshot','In the lead','Double kill','Triple kill','3 kill streak'])assert.ok(feedback().includes(title));
    g.step(2,idle);g.step(3.1,idle);
    shot(g,p,d,20);
    shot(g,a,d);
    assert.equal(p.stats.assists,1);
    shot(g,a,b);
    assert.match(feedback(),/Lead lost/);
    assert.equal(g.leading(),false);
    assert.equal(p.rank,1);
    g.finish('Time limit');
    assert.ok(g.result.draw);
});

test('fewer deaths wins equal-kill rankings, with a draw for equal team scores',async()=>{
    const {Deathmatch}=await rules;
    const g=new Deathmatch({bots:2},passive);
    const [p,a,b]=ready(g);
    shot(g,p,a);
    g.step(5,idle);
    shot(g,a,b);
    g.finish('Time limit');
    assert.equal(p.rank,1);
    assert.equal(a.rank,2);
    assert.equal(g.result.winner,'You');
    const t=new Deathmatch({bots:1,mode:'team'},passive);
    t.finish('Time limit');
    assert.ok(t.result.draw);
});

test('both sides get two seconds down, three seconds safe, and lose protection on offense',async()=>{
    const {Deathmatch}=await rules;
    const g=new Deathmatch({bots:1},passive);
    const [p,b]=g.units;
    shot(g,p,b);
    assert.equal(b.hp,100);
    assert.equal(b.shield,50);
    assert.ok(!g.protected(p));
    shot(g,b,p);
    assert.ok(!g.protected(b));
    assert.ok(g.view.free);
    g.step(1.99,idle);
    assert.equal(g.respawn(p),false);
    assert.equal(p.hp,0);
    g.step(.01,idle);
    assert.equal(g.view,p);
    assert.equal(p.hp,100);
    g.step(2.99,idle);
    shot(g,b,p);
    assert.equal(p.hp,100);
    g.step(.01,idle);
    assert.ok(!g.protected(p));
    shot(g,p,b);
    g.step(1.99,idle);
    assert.equal(b.hp,0);
    g.step(.01,idle);
    shot(g,p,b);
    assert.equal(b.hp,100);
    g.botAttack(b,p,{chance:0,delay:1});
    assert.ok(!g.protected(b));
    const solo=new Deathmatch({bots:0});
    solo.fire(false);
    assert.ok(!solo.protected(solo.me));
    assert.equal(solo.me.stats.shots,1);
    assert.equal(solo.me.stats.hits,0);
    const utility=new Deathmatch({bots:0});
    utility.use();
    assert.ok(!utility.protected(utility.me));
    assert.equal(utility.ping,6);
});

test('manual respawn, saved loadouts, inventory order, replenishment and map-only exclusion',async()=>{
    const {Deathmatch,standard}=await rules;
    const {gear,charms,Match}=await import('../sunmarket.js');
    const g=new Deathmatch({bots:1,autoRespawn:false},passive);
    const [p,b]=ready(g);
    g.swapSlots();
    const kit={primary:11,secondary:1,charm:2,random:false};
    assert.equal(g.select({...kit,primary:2}),false);
    assert.equal(g.select({...kit,primary:15}),false);
    gear.push({...gear[4],id:16,source:'map'});
    charms.push({name:'Map item',id:3,source:'map'});
    try{
        assert.equal(g.select({...kit,primary:16}),false);
        assert.equal(g.select({...kit,charm:3}),false);
        const classic=new Match();
        assert.equal(classic.buy('charm',3),false);
        assert.equal(classic.buy('gear',16),false);
        assert.ok(classic.buy('charm',2));
        assert.equal(classic.cash,1100);
        assert.ok(!standard(0).some(w=>w.id===16));
        for(let life=0;life<30;life++){
            shot(g,b,p);
            const prev=p.spawn;
            assert.ok(g.select({...kit,random:life>=3}));
            g.step(6,idle);
            assert.ok(g.view.free);
            assert.equal(p.hp,0);
            assert.ok(g.respawn(p));
            assert.notEqual(p.spawn,prev);
            assert.equal(p.slot,1);
            if(life<3)assert.deepEqual(p.slots,[1,11,15]);
            assert.equal(p.shield,50);
            assert.equal(p.charm,2);
            assert.ok(p.slots.every(id=>gear[id].source==='standard'));
            assert.deepEqual(p.ammo,p.slots.map(id=>gear[id].cap));
            assert.deepEqual(p.reserve,p.ammo.map(n=>n*4));
            g.fire(false);
            p.ammo.fill(0);
        }
    }finally{gear.pop();charms.pop();}
});

test('spawn candidates have clearance, open sight ahead and separation from active players',async()=>{
    const {SpawnPoints}=await import('../spawn-points.js');
    const {map,cell,ledgeAt,ground,ceiling}=await import('../districts.js');
    const {dist}=await import('../sunmarket.js');
    const {Deathmatch}=await rules;
    for(const {x,y,face} of new SpawnPoints().points){
        assert.equal(ground(x,y),0);
        assert.ok(!ceiling[cell(x,y)]);
        for(const i of [-.2,0,.2])for(const j of [-.2,0,.2]){
            assert.ok(!map[cell(x+i,y+j)]);
            assert.ok(!ledgeAt(x+i,y+j));
        }
        for(let d=.3;d<2.8;d+=.3)assert.equal(map[cell(x+d*Math.cos(face),y+d*Math.sin(face))],0);
    }
    for(const mode of ['ffa','team']){
        const g=new Deathmatch({mode,bots:15});
        for(const p of g.units)for(const b of g.units)if(p!==b)assert.ok(dist(p,b)>1.19);
    }
    const a={x:30.5,y:46.5},b={x:30.5,y:47.5};
    const spawn=new SpawnPoints([a,b]);
    spawn.record(a,1,true);
    const player={spawn:a};
    assert.equal(spawn.choose(player,[],1,false),b);
    assert.equal(spawn.choose({},[{...a,hp:100,face:0}],1,false),null);
});

test('full 5-minute matches with real bots, bounded history and consistent statistics',async()=>{
    const {Deathmatch}=await rules;
    for(const mode of ['ffa','team']){
        const g=new Deathmatch({mode,minutes:5,bots:15});
        const start=performance.now();
        for(let i=0;i<18001&&!g.result;i++){
            g.step(1/60,idle);
            g.events.length=0;
        }
        const total=k=>g.units.reduce((n,p)=>n+p.stats[k],0);
        console.log(mode,Math.round(performance.now()-start),'ms simulation',total('kills'),'eliminations');
        assert.equal(g.result.why,'Time limit');
        assert.ok(total('kills')>0);
        assert.equal(total('deaths'),total('kills'));
        if(mode==='team')assert.equal(g.teams[0]+g.teams[1],total('kills'));
        for(const p of g.units){
            assert.ok(p.stats.hits<=p.stats.shots);
            assert.ok(p.attackers.size<g.units.length);
        }
        assert.ok(g.spawns.heat.length<=96);
    }
});

test('per-life effects and match extension cleanup across repeated matches',async()=>{
    const {Deathmatch}=await rules;
    let active=0;
    for(let round=0;round<25;round++){
        const g=new Deathmatch({bots:1},{...passive,systems:[{start(){active++;},dispose(){active--;}}]});
        const [p,b]=ready(g);
        assert.equal(g.claimedItems.size,0);
        g.claimedItems.add('unique');
        p.effects.set('test',1);
        shot(g,b,p);
        g.step(2,idle);
        assert.equal(p.effects.size,0);
        assert.equal(g.claimedItems.size,1);
        g.dispose();
        assert.equal(active,0);
        assert.equal(g.events.length,0);
    }
});

test('browser plays both modes, changes gear while dead, rebinds scores, restarts and releases old matches',async t=>{
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:850,height:520}});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
    page.setDefaultTimeout(20000);
    await page.route('**/*',r=>{
        const file=new URL(r.request().url()).pathname.slice(1);
        if(!/^[a-z-]+\.(html|js|css|svg|webp|bin)$/.test(file))return r.abort();
        const path=join(__dirname,'..',file);
        if(file!=='solstice.js')return r.fulfill({path});
        // Drive the actual page. Only the test harness can move the game clock or inject a kill.
        return r.fulfill({contentType:'text/javascript',body:readFileSync(path,'utf8')+`
            Object.defineProperty(window,'sim',{get:()=>game});
            window.startConfig=launch;
            window.endTest=()=>{game.finish('Time limit');ending=1;};
            window.kill=(a,b)=>{
                game.units[b].safeUntil=0;
                game.attack(game.units[a]);
                game.hurt(game.units[a],game.units[b],160,true);
            };`});
    });
    await page.goto('https://localhost/solstice.html');
    await page.waitForSelector('#deploy');
    assert.equal(await page.getAttribute('[data-mode=ffa]','aria-pressed'),'true');
    assert.equal(await page.inputValue('#minutes'),'10');
    assert.equal(await page.inputValue('#limit'),'0');
    await page.click('#lobbyKeys');
    await page.click('[data-action=scoreboard]');
    await page.keyboard.press('k');
    await page.click('#done');
    await page.selectOption('#botCount','1');
    await page.selectOption('#minutes','0');
    await page.selectOption('#limit','custom');
    await page.fill('#customLimit','2');
    await page.selectOption('#botSkill','Custom');
    await page.locator('#mix input').first().fill('0');
    assert.equal(await page.evaluate(()=>document.querySelector('#setup').checkValidity()),false);
    await page.locator('#mix input').first().fill('20');
    await page.uncheck('#autoRespawn');
    await page.click('#editKit');
    await page.click('#rack label:has-text("Eclipse")');
    await page.click('#saveKit');
    await page.click('#deploy');
    await page.waitForSelector('#safe');
    assert.equal(await page.innerText('#clock'),'∞');
    assert.match(await page.innerText('#ammo'),/Eclipse/);
    assert.ok(await page.isHidden('#supply'));
    await page.keyboard.press('Tab');
    await page.click('#exchange');
    await page.keyboard.press('Tab');
    await page.waitForSelector('#manager',{state:'hidden'});
    await page.evaluate(()=>{sim.controller=()=>{};kill(1,0);});
    await page.waitForSelector('#deathCard');
    assert.ok(await page.evaluate(()=>sim.view.free));
    assert.match(await page.innerText('#trade'),/150 taken/);
    await page.keyboard.press('b');
    await page.waitForSelector('#armory');
    await page.click('#rack label:has-text("Atlas")');
    await page.click('#saveKit');
    await page.evaluate(()=>sim.step(2,{x:0,y:0,turn:0,tilt:0}));
    await page.keyboard.press('e');
    await page.waitForFunction(()=>sim.me.hp===100);
    assert.deepEqual(await page.evaluate(()=>sim.me.slots),[2,14,15]);
    await page.keyboard.press('k');
    await page.waitForSelector('#liveBoard');
    await page.evaluate(()=>kill(0,1));
    await page.waitForFunction(()=>document.querySelector('#rankings .local td:nth-child(3)')?.textContent==='1');
    assert.deepEqual(await page.locator('#rankings .local td').allTextContents(),['1','1','1','0','1.00','1','150']);
    await page.keyboard.press('k');
    await page.evaluate(()=>{sim.step(2,{x:0,y:0,turn:0,tilt:0});kill(0,1);});
    await page.waitForSelector('#results');
    assert.equal(await page.innerText('#winner'),'Victory');
    assert.match(await page.innerText('#recap'),/100%/);
    await page.click('#again');
    await page.waitForSelector('#score');
    assert.equal(await page.evaluate(()=>sim.me.stats.kills),0);
    assert.equal(await page.evaluate(()=>sim.me.slots[sim.me.slot]),14);
    await page.evaluate(()=>endTest());
    await page.waitForSelector('#results');
    await page.click('#modes');
    await page.click('[data-mode=team]');
    await page.selectOption('#botCount','3');
    await page.selectOption('#minutes','custom');
    await page.fill('#customMinutes','8.5');
    await page.check('#autoRestart');
    await page.click('#deploy');
    await page.waitForSelector('#score');
    assert.equal(await page.evaluate(()=>sim.duration),510);
    await page.evaluate(()=>{sim.controller=()=>{};kill(2,1);});
    await page.waitForFunction(()=>document.querySelector('#ours').textContent==='Sun 1');
    await page.evaluate(()=>kill(0,3));
    await page.waitForSelector('#results');
    assert.equal(await page.innerText('#winner'),'Sun wins');
    assert.equal(await page.locator('#finalBoard tbody tr').count(),4);
    await page.waitForSelector('#restart');
    await page.waitForSelector('#score');
    assert.equal(await page.evaluate(()=>sim.teams[0]),0);
    await page.evaluate(()=>endTest());
    await page.click('#restart');
    assert.ok(await page.isHidden('#restart'));
    await page.click('#settings');
    await page.waitForSelector('#setup');
    assert.equal(await page.inputValue('#customMinutes'),'8.5');
    // Use real launches and disposal and check reachability after a separate JS job and GC.
    const session=await page.context().newCDPSession(page);
    await page.evaluate(()=>{
        window.oldMatches=[];
        for(let i=0;i<24;i++){
            startConfig({mode:i%2?'ffa':'team',bots:3});
            oldMatches.push(new WeakRef(sim));
            endTest();
        }
    });
    await page.waitForSelector('#results');
    await session.send('HeapProfiler.collectGarbage');
    assert.equal(await page.evaluate(()=>oldMatches.filter(ref=>ref.deref()).length),1);
    await page.click('#settings');
    await session.send('HeapProfiler.collectGarbage');
    assert.equal(await page.evaluate(()=>oldMatches.filter(ref=>ref.deref()).length),0);
    assert.deepEqual(errors,[]);
});

test('actual hitscan through the shared weapon path awards a headshot and ends at the cap',async()=>{
    const {Deathmatch}=await rules;
    for(const mode of ['ffa','team']){
        const g=new Deathmatch({mode,bots:1,limit:1,loadout:{primary:11}});
        const [p,b]=g.units;
        Object.assign(p,{x:30.5,y:48.5,face:-Math.PI/2,pitch:.025});
        Object.assign(b,{x:30.5,y:46.5,safeUntil:0});
        g.fire(false);
        assert.ok(g.result.won);
        assert.equal(p.stats.headshots,1);
        assert.equal(p.stats.damage,150);
        assert.equal(p.stats.shots,1);
        assert.equal(p.stats.hits,1);
        assert.equal(p.ammo[p.slot],3);
        assert.equal(b.recap.weapon,'Eclipse');
        assert.equal(g.events.find(e=>e.type==='ko').head,true);
        g.step(3,idle);
        assert.equal(b.hp,0);
    }
});
