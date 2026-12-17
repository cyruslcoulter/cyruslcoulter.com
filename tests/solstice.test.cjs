const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { chromium } = require('playwright');
const rules = import('../sunmarket.js');

test('shop purchases, refunds, carryover and elimination', async () => {
    const { Match, gear } = await rules;
    const game = new Match();
    assert.equal(gear.length, 16);
    assert.equal(game.buy('gear', 11), false);
    assert.ok(game.buy('gear', 4));
    assert.equal(game.cash, 150);
    assert.ok(game.buy('gear', 4));
    assert.equal(game.cash, 1600);
    assert.ok(game.buy('gear', 3));
    assert.ok(game.buy('shield', 0));
    assert.equal(game.cash, 250);
    game.finish(0, 'Sunrise');
    game.prepare();
    assert.deepEqual(game.me.slots, [3, 0, 15]);
    assert.equal(game.me.shield, 50);
    game.hurt(game.units[5], game.me, 200);
    game.finish(1, 'Shrines defended');
    game.prepare();
    assert.deepEqual(game.me.slots, [null, 0, 15]);
    assert.equal(game.me.shield, 0);
});

test('either shrine can be lit, interrupted and extinguished', async () => {
    const { Match, sites } = await rules;
    for (const site of sites) {
        const game = new Match();
        const p = game.me;
        Object.assign(p, { x: site.x, y: site.y });
        game.interact(p, 1, true);
        game.interact(p, .1, false);
        assert.equal(p.charge, 0);
        game.interact(p, 3.1, true);
        assert.equal(game.lit, site);
        assert.equal(game.time, 45);
        const opponent = game.units[5];
        Object.assign(opponent, { x: site.x, y: site.y });
        game.interact(opponent, 5.1, true);
        assert.equal(game.result.won, false);
    }
});

test('sides switch after three rounds and the fourth win ends a match', async () => {
    const { Match } = await rules;
    const game = new Match();
    for (let round = 1; round <= 4; round++) {
        assert.equal(game.team, round === 4 ? 1 : 0);
        assert.equal(game.units.filter(p => p.team === 1).length, 5);
        game.finish(game.team, 'Test');
        assert.equal(game.result.done, round === 4);
        if (!game.result.done) game.prepare();
    }
});

test('arcade feature opens on the map and supports touch controls and pause', async t => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox'] });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(6000);
    await page.route('**/*', route => {
        const file = new URL(route.request().url()).pathname.slice(1);
        if (!/^[a-z-]+\.(html|js|css|svg|webp|bin)$/.test(file)) return route.abort();
        return route.fulfill({ path: join(__dirname, '..', file) });
    });
    await page.goto('https://localhost/arcade.html');
    await page.tap('.feature');
    await page.tap('[data-mode=classic]');
    await page.tap('#deploy');
    await page.waitForSelector('#buy');
    assert.ok(await page.isVisible('#view'));
    assert.ok(await page.isHidden('#store'));
    await page.tap('#buy');
    const silhouettes = new Set();
    for (const slot of [0, 2, 3, 4, 5, 1]) {
        await page.locator('#wheel button span').nth(slot).tap();
        assert.equal(await page.locator('#shop button svg').count(), slot === 5 ? 4 : 3);
        if (slot !== 5) {
            for (const shape of await page.locator('#shop svg:has(image)').evaluateAll(images => images.map(svg => svg.getAttribute('viewBox')))) {
                silhouettes.add(shape);
            }
        }
    }
    silhouettes.add(await page.locator('#belt span').filter({ hasText: 'Blade' }).locator('svg:has(image)').getAttribute('viewBox'));
    assert.equal(silhouettes.size, 16);
    await page.tap('button:has-text("Firefly")');
    assert.equal(await page.innerText('#cash'), '700');
    await page.tap('#close');
    assert.ok(await page.isHidden('#store'));
    await page.keyboard.press('b');
    await page.waitForSelector('#store');
    assert.equal(await page.innerText('#cash'), '700');
    await page.tap('#go');
    await page.waitForSelector('#pad');
    await page.tap('#swap');
    await page.waitForFunction(() => document.querySelector('#ammo').textContent.includes('Pistol'));
    await page.tap('#pause');
    await page.waitForSelector('#panel');
    await page.tap('#continue');
    await page.waitForSelector('#shoot');
    assert.deepEqual(errors, []);
});

test('inventory swaps preserve equipment, ammunition, refunds and slot order', async () => {
    const { Match } = await rules;
    const game = new Match(), p = game.me;
    game.buy('gear', 3);
    p.ammo[0] = 13;
    p.reserve[0] = 62;
    game.swapSlots();
    assert.deepEqual(p.slots, [0, 3, 15]);
    assert.equal(p.slot, 1);
    assert.equal(p.ammo[1], 13);
    assert.equal(p.reserve[1], 62);
    assert.equal(game.cash, 700);
    game.buy('gear', 3);
    assert.deepEqual(p.slots, [0, null, 15]);
    assert.equal(game.cash, 1600);
    game.buy('gear', 4);
    assert.deepEqual(p.slots, [0, 4, 15]);
    game.hurt(game.units[5], p, 200);
    game.prepare();
    assert.deepEqual(game.me.slots, [0, null, 15]);
});

test('free flight crosses buildings, switches players and resets next round', async () => {
    const { Match, map, W } = await rules;
    const game = new Match(), p = game.me;
    game.follow();
    assert.equal(game.view, p);
    game.hurt(game.units[5], p, 200);
    assert.equal(game.view.free, true);
    const cam = game.view;
    cam.face = Math.PI;
    for (let i = 0; i < 48; i++) game.fly(1/60, { y: 1, lift: 1 });
    assert.ok(map[Math.floor(cam.y) * W + Math.floor(cam.x)]);
    assert.ok(cam.eye > 2);
    assert.equal(p.x, 30.5);
    game.follow();
    const first = game.view;
    game.follow();
    assert.notEqual(game.view, first);
    assert.ok(game.view.hp);
    game.hurt(p, game.view, 200);
    game.step(.01, {});
    assert.ok(game.view.free);
    game.prepare();
    assert.equal(game.view, game.me);
});

test('bots vary actions, advance their gait and complete simulated rounds', async () => {
    const { Match } = await rules;
    const input = {x:0,y:0,turn:0,tilt:0};
    const actions = new Set();
    for(let i=0;i<8;i++){
        const game = new Match();
        const first = game.units[1].phase;
        for(let j=0;j<9800&&!game.result;j++){
            game.step(1/60,input);
            for(const b of game.units.slice(1))actions.add(b.action);
        }
        assert.notEqual(game.units[1].phase, first);
        assert.ok(game.result);
    }
    assert.ok(actions.size >= 3);
});

test('rebind, handle conflicts, reload one tab, check another tab, reset', async t => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox'] });
    t.after(() => browser.close());
    const ctx = await browser.newContext();
    await ctx.route('**/*', route => {
        const file = new URL(route.request().url()).pathname.slice(1);
        if (!/^[a-z-]+\.(html|js|css|svg|webp|bin)$/.test(file)) return route.abort();
        return route.fulfill({ path: join(__dirname, '..', file) });
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto('https://localhost/solstice.html');
    await page.click('#lobbyKeys');
    await page.click('[data-action="inventory"]');
    await page.keyboard.press('w');
    assert.match(await page.innerText('#keyNote'), /assigned/);
    await page.keyboard.press('k');
    await page.reload();
    await page.click('[data-mode=classic]');
    await page.click('#deploy');
    await page.waitForSelector('#items');
    await page.keyboard.press('k');
    await page.waitForSelector('#loadout');
    await page.click('#exchange');
    assert.match(await page.locator('#pockets button').first().innerText(), /Pistol/);
    await page.click('#done');
    const other = await ctx.newPage();
    await other.goto('https://localhost/solstice.html');
    await other.click('#lobbyKeys');
    assert.equal(await other.innerText('[data-action="inventory"] kbd'), 'Tab');
    await other.close();
    await page.click('#binding');
    await page.click('#defaults');
    assert.equal(await page.innerText('[data-action="inventory"] kbd'), 'Tab');
    assert.equal(await page.evaluate(() => localStorage.length), 0);
});

test('buy duration and round timing follow the side changes', async () => {
    const {buySeconds, Match} = await rules;
    assert.deepEqual([1,2,3,4,5,6,7].map(buySeconds),[45,30,30,45,30,30,30]);
    const game=new Match('Hard');
    assert.equal(game.time,115);
    game.prepare();
    assert.equal(game.level,'Hard');
});

test('walk, sprint, crouch, jump and land, with no jumping again while held',async()=>{
    const {Match,eye}=await rules;
    const walk=flags=>{
        const g=new Match();
        const input={x:0,y:1,turn:0,tilt:0,...flags};
        for(let i=0;i<30;i++)g.input(1/60,input);
        return 48.5-g.me.y;
    };
    assert.ok(walk({sprint:true})>walk({}));
    assert.ok(walk({crouch:true,sprint:true})<walk({}));
    const g=new Match(),start=eye(g.me);
    const input={x:0,y:0,turn:0,tilt:0,jump:true};
    for(let i=0;i<18;i++)g.input(1/60,input);
    assert.ok(eye(g.me)>start+.4);
    for(let i=0;i<80;i++)g.input(1/60,input);
    assert.equal(eye(g.me),start);
    for(let i=0;i<18;i++)g.input(1/60,{...input,jump:false,crouch:true});
    assert.ok(eye(g.me)<start-.28);
});

test('both upper galleries have two usable staircases and the indoor shortcuts connect',async()=>{
    const {move,visible}=await rules;
    const {groundAt,galleries,halls,ceiling,cell,adjacent,map,W}=await import('../districts.js');
    const queue=[cell(30,48)],seen=new Set(queue);
    for(const k of queue)for(const j of [k+W,k-W,k+1,k-1]){
        if(!seen.has(j)&&adjacent(k,j)){queue.push(j);seen.add(j);}
    }
    assert.equal(seen.size,map.filter(x=>!x).length);
    for(const {x,y} of galleries){
        const p={x:x+2.5,y:y+14.5};
        for(let i=0;i<100;i++)move(p,0,-.1);
        assert.ok(groundAt(p)>1.59);
        assert.ok(visible(p,{x:x-1,y:y+4.5},2.3));
        const start=p.x;
        for(let i=0;i<30;i++)move(p,-.1,0);
        assert.ok(p.x>=x+1);
        p.x=start;
        for(let i=0;i<100;i++)move(p,0,-.1);
        assert.equal(groundAt(p),0);
        assert.ok(p.y<y-5);
    }
    for(const {x,y} of halls){
        const p={x:x+3.5,y:y+8.5};
        for(let i=0;i<45;i++)move(p,0,-.1);
        assert.ok(ceiling[cell(p.x,p.y)]>2);
        for(let i=0;i<45;i++)move(p,0,-.1);
        assert.ok(p.y<y);
    }
});

test('eliminated characters stay grounded and lose collision until the round resets',async()=>{
    const {Match}=await rules;
    const {Mesh}=await import('../market-art.js');
    const {operator}=await import('../squads.js');
    const game=new Match(),b=game.units[5];
    const mesh=new Mesh(100000);
    const height=t=>{
        mesh.n=0;
        operator(mesh,b,t);
        let high=-Infinity;
        for(let i=2;i<mesh.n;i+=8)high=Math.max(high,mesh.data[i]);
        return high;
    };
    game.hurt(game.me,b,200);
    assert.equal(b.fallAt,0);
    assert.equal(b.hp,0);
    assert.ok(height(0)>.96);
    assert.ok(height(.4)<height(0));
    assert.ok(height(1)<.4);
    assert.equal(height(1),height(15));
    game.prepare();
    assert.equal(game.units[5].fallAt,null);
});

test('keyboard, countdown, difficulty, automatic free flight and Alt descent in a browser',async t=>{
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:900,height:540}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.route('**/*', async route=>{
        const file=new URL(route.request().url()).pathname.slice(1);
        if(!/^[a-z-]+\.(html|js|css|svg|webp|bin)$/.test(file))return route.abort();
        const path=join(__dirname,'..',file);
        if(file!=='solstice.js')return route.fulfill({path});
        const code=require('node:fs').readFileSync(path,'utf8');
        return route.fulfill({contentType:'text/javascript',body:code+
            '\nObject.defineProperty(window,"sim",{get:()=>game});window.skipTime=()=>{previousBuyTime-=46000;};'});
    });
    await page.goto('https://localhost/solstice.html');
    await page.click('[data-mode=classic]');
    await page.click('#deploy');
    await page.selectOption('#level','Expert');
    assert.equal(await page.evaluate(()=>sim.level),'Expert');
    await page.keyboard.press('Tab');
    await page.waitForSelector('#loadout');
    await page.keyboard.press('Tab');
    await page.waitForSelector('#manager',{state:'hidden'});
    await page.keyboard.press('b');
    await page.waitForSelector('#shop');
    await page.evaluate(()=>skipTime());
    await page.waitForSelector('#supply',{state:'hidden'});
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('w');
    await page.waitForFunction(()=>sim.me.sprinting&&sim.me.y<48.3);
    await page.keyboard.up('w');
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.down('AltLeft');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>sim.me.duck>.8&&sim.me.x<30.4);
    await page.keyboard.up('a');
    await page.keyboard.up('AltLeft');
    await page.keyboard.press('Space');
    await page.waitForFunction(()=>sim.me.jump>.15);
    await page.keyboard.press('Tab');
    await page.waitForSelector('#loadout');
    await page.keyboard.press('Tab');
    await page.waitForSelector('#manager',{state:'hidden'});
    await page.keyboard.press('Escape');
    await page.waitForSelector('#panel');
    await page.click('#continue');
    await page.evaluate(()=>sim.hurt(sim.units[5],sim.me,200));
    await page.waitForSelector('#spectator');
    await page.waitForFunction(()=>sim.view.free&&sim.view.glide===0);
    const start=await page.evaluate(()=>sim.view.eye);
    const idle=await page.evaluate(()=>[sim.view.x,sim.view.y,sim.view.pitch]);
    await page.keyboard.down('ShiftLeft');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await page.keyboard.up('ShiftLeft');
    assert.equal(await page.evaluate(()=>sim.view.eye),start);
    await page.keyboard.down('AltLeft');
    await page.waitForFunction(z=>sim.view.eye<z-.2,start);
    assert.deepEqual(await page.evaluate(()=>[sim.view.x,sim.view.y,sim.view.pitch]),idle);
    await page.keyboard.up('AltLeft');
    await page.keyboard.down('Space');
    await page.waitForFunction(z=>sim.view.eye>z+.2,start);
    await page.keyboard.up('Space');
    assert.deepEqual(errors,[]);
});

test('stationary free flight descends independently of pitch or sprint',async()=>{
    const {Match}=await rules;
    const game=new Match();
    game.hurt(game.units[5],game.me,200);
    const view=game.view;
    const {x,y,eye,pitch}=view;
    game.fly(.1,{lift:-1});
    assert.ok(view.eye<eye-.29);
    assert.equal(view.glide,0);
    const low=view.eye;
    game.fly(.1,{sprint:true});
    assert.deepEqual([view.x,view.y,view.eye,view.pitch],[x,y,low,pitch]);
    game.fly(.1,{lift:1});
    assert.ok(Math.abs(view.eye-eye)<.0001);
});

test('walking blocks at cover, jumping lands on it, stepping off falls and tall walls still block',async()=>{
    const {Match,feet}=await rules;
    for(const hz of [30,60,120]){
        const g=new Match(),p=g.me;
        Object.assign(p,{x:26.5,y:49.65,face:-Math.PI/2});
        const walk=(y,n,jump=false)=>{
            for(let i=0;i<Math.round(n*hz);i++)g.input(1/hz,{x:0,y,turn:0,tilt:0,jump:jump&&i===0});
        };
        walk(1,.5);
        assert.ok(p.y>=49.17&&p.y<49.175+2.14/hz);
        walk(1,.6,true);walk(0,.65);
        assert.ok(p.y>48&&p.y<49);
        assert.ok(Math.abs(feet(p)-1.04)<.001&&p.jump===0);
        walk(1,.47);
        assert.ok(p.y<47.82&&p.jump>0&&p.vertical<0);
        walk(1,.57);
        assert.equal(feet(p),0);
        walk(1,1.2,true);
        assert.ok(p.y>=46.17);
    }
});

test('indoor crates, furniture, fountain rim and upper gallery sills support landings',async()=>{
    const {Match,feet}=await rules;
    for(const [x,y,face,frames,expected] of [
        [7.5,35.5,-Math.PI/2,38,1.03],[18.5,25,Math.PI,30,1.94],
        [9,20.79,-Math.PI/2,30,.645],[25.41,47.7,-Math.PI/2,42,.59],
        [8.1,38.4,Math.PI/2,42,.442]
    ]){
        const g=new Match();
        Object.assign(g.me,{x,y,face});
        for(let i=0;i<90;i++)g.input(1/60,{x:0,y:i<frames?1:0,turn:0,tilt:0,jump:i===0});
        assert.ok(Math.abs(feet(g.me)-expected)<.001,`${x},${y} landed at ${feet(g.me)}`);
        assert.equal(g.me.jump,0);
    }
});
