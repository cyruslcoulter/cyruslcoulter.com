const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {Match,gear,eye}=require('../sunmarket.js');
const {Deathmatch}=require('../deathmatch.js');
const {decodeArsenal,droppedGun}=require('../world-weapons.js');
const {Mesh,architecture}=require('../market-art.js');
const {loadProps}=require('../market-props.js');
const {preferences}=require('../armory-settings.js');
const {effects}=require('../armory-effects.js');
const {surfaceGrid}=require('../impact-surfaces.js');
const {cues}=require('../sound-cues.js');
const bytes=name=>Uint8Array.from(readFileSync(join(__dirname,'..',name))).buffer;
const idle={x:0,y:0,turn:0,tilt:0};
const step=(game,seconds)=>{
    for(let i=0;i<Math.ceil(seconds*60);i++)game.step(1/60,idle);
};
function scenario(id){
    const game=new Deathmatch({bots:0,minutes:0}),p=game.me,g=gear[id],s=g.slot;
    p.slots[s]=id;game.equip();p.slot=s;
    const audio=[];
    game.effects=effects(game,()=>({x:p.x,y:p.y+1,z:.8,nx:0,ny:-1,nz:0,d:1,kind:'metal'}),
        ()=>({play:(_,key)=>audio.push(key),stop(){}}));
    return {game,p,g,s,audio,fx:game.effects};
}
test('baked LODs, ground placement and map-only variant use finite world coordinates',()=>{
    const meshes=decodeArsenal(bytes('armory.bin'));
    assert.equal(meshes.length,16);
    const m=new Mesh(48);
    for(const g of gear){
        const drop={born:0,height:.61,id:g.id,face:1.2,x:30.5,y:47,z:0,uid:5};
        function lowest(time){
            m.n=0;droppedGun(m,drop,time);
            assert.ok(m.data.subarray(0,m.n).every(Number.isFinite));
            let low=Infinity;
            for(let i=2;i<m.n;i+=8)low=Math.min(low,m.data[i]);
            return low;
        }
        if(g.cap){
            // A detached sight must never be the last remnant of a pruned barrel.
            const {max,muzzle,data}=meshes[g.id];
            assert.ok(Math.abs(max-muzzle[0])<.002);
            let nearest=Infinity;
            for(let i=0;i<data.length;i+=6)nearest=Math.min(nearest,Math.hypot(
                data[i]-muzzle[0],data[i+1]-muzzle[1],data[i+2]-muzzle[2]));
            assert.ok(nearest<.05,g.name);
            assert.ok(lowest(0)>.35);
            const z=lowest(1);
            assert.ok(z>0&&z<.035);
            drop.rare=true;lowest(1);
            assert.equal(m.data[3],25);
        }else{lowest(1);assert.equal(m.n,0);}
    }
});
test('all weapons inspect, fire and interrupt, reload only at completion and play valid cues',()=>{
    for(const gun of gear){
        const {game,p,g,s,fx,audio}=scenario(gun.id);
        game.inspect();assert.equal(p.inspectAt,0);
        game.fire(false);assert.equal(p.inspectAt,null);
        assert.equal(p.shotNumber,1);
        assert.equal(fx.bursts.length,+!!g.cap);
        assert.equal(fx.rays.length,Math.min(g.rays,preferences.particles+1)*!!g.cap);
        assert.equal(fx.marks.length,g.cap?g.rays:0);
        assert.equal(fx.brass.length,+!!g.cap);
        if(g.cap){
            assert.equal(p.ammo[s],g.cap-1);
            step(game,g.delay+.03);
            game.inspect();assert.ok(p.inspectAt!==null);
            game.reload();assert.equal(p.inspectAt,null);
            assert.equal(p.emptyLoad,false);
            step(game,g.load*.8);
            assert.equal(p.ammo[s],g.cap-1);
            step(game,g.load*.25);
            assert.equal(p.ammo[s],g.cap);
            p.ammo[s]=0;game.fire(false);assert.ok(p.emptyLoad);
            step(game,g.load+.03);
            assert.equal(p.ammo[s],g.cap);
            assert.ok(audio.includes(g.sample));
        }
        assert.ok(audio.every(key=>cues[key]),audio.join(','));
        game.dispose();
        for(const group of [fx.marks,fx.brass,fx.rays,fx.bursts,fx.chips])assert.equal(group.length,0);
    }
});
test('switch cancels reload and foley, sprint cancels inspection, visual options never block shots',()=>{
    const {game,p,s,fx,audio}=scenario(4);
    game.inspect();game.step(.016,{...idle,sprint:true,y:1});assert.equal(p.inspectAt,null);
    game.step(.016,idle);game.inspect();game.switch(1);assert.equal(p.inspectAt,null);
    game.switch(s);step(game,.5);
    p.ammo[s]=3;game.reload();game.switch(1);step(game,2);
    assert.ok(!audio.includes('ak_magin'));
    assert.equal(p.ammo[s],3);
    const before={...preferences};
    try{
        Object.assign(preferences,{decals:0,shells:0,tracers:0,intensity:0});
        game.fire(false);assert.equal(p.shotNumber,1);
        assert.equal(fx.marks.length+fx.brass.length+fx.rays.length,0);
    }finally{Object.assign(preferences,before);}
});
test('triangle probes land on ground, ceiling, water, walls and crates with facing normals',async()=>{
    const saved=global.fetch;
    const m=new Mesh(2600000,true);
    try{
        global.fetch=async()=>({ok:true,arrayBuffer:()=>bytes('market-props.bin')});
        architecture(m,await loadProps());
    }finally{global.fetch=saved;}
    const trace=surfaceGrid(m);
    const floor=trace(30.5,47,.8,0,0,-1);
    assert.ok(Math.abs(floor.z)<.001&&floor.nz>.99);
    const roof=trace(9.5,36,.8,0,0,1);
    assert.ok(Math.abs(roof.z-2.12)<.001&&roof.nz<-.99);
    const pool=trace(9.9,19,1,0,0,-1);
    assert.equal(pool.kind,'water');
    const crate=trace(32.5,39,.68,0,-1,0);
    assert.equal(crate.kind,'wood');assert.ok(crate.y>37.8&&crate.ny>.8);
    const wall=trace(30.5,47,.78,1,0,0);
    assert.ok(wall&&wall.nx<0);
    const {game,p}=scenario(5);
    Object.assign(p,{x:30.5,y:47,pitch:-.4,face:0});
    game.effects=effects(game,trace,()=>null);
    game.fire(false);
    const [mark]=game.effects.marks,[line]=game.effects.rays;
    assert.ok(mark.nz>.99&&Math.abs(mark.z)<.001);
    assert.ok(Math.hypot(mark.x-line.x,mark.y-line.y,mark.z-line.z)<.001);
    assert.ok(mark.d>eye(p));
});
test('pooled effects stay bounded during sustained fire and expire between rounds',()=>{
    const g=new Match();g.buy('gear',4);
    g.controller=()=>{};
    const fx=g.effects=effects(g,()=>({x:30,y:43,z:.5,nx:0,ny:1,nz:0,kind:'wood',d:3}),()=>null);
    for(let i=0;i<360;i++){
        g.me.wait=0;g.me.ammo[0]=10;g.fire(false);g.step(1/60,idle);
    }
    assert.ok(fx.marks.length<=96&&fx.brass.length<=56&&fx.rays.length<=48&&fx.chips.length<=192);
    step(g,1.8);
    assert.ok(fx.brass.some(o=>o.rest));
    g.prepare();
    assert.equal(fx.marks.length+fx.brass.length+fx.rays.length+fx.chips.length,0);
});
test('mobile notice loads no engine, desktop selects the right assets and persists graphics separately from keys',async t=>{
    const {chromium}=require('playwright');
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
    t.after(()=>browser.close());
    const requests=[],errors=[];
    async function pageFor(config){
        const page=await browser.newPage(config);
        page.setDefaultTimeout(35000);
        page.on('pageerror',e=>errors.push(e.message));
        page.on('console',m=>{if(m.type()==='error'||m.text().includes('Weapon view unavailable'))errors.push(m.text());});
        await page.route('**/*',r=>{
            const name=new URL(r.request().url()).pathname.slice(1);
            if(!/^[a-z-]+\.(html|js|css|svg|webp|bin)$/.test(name))return r.abort();
            requests.push(name);
            const path=join(__dirname,'..',name);
            if(name!=='solstice.js')return r.fulfill({path});
            return r.fulfill({contentType:'text/javascript',body:readFileSync(path,'utf8')+
                '\nwindow.testRig=()=>draw?.rig?.ready; window.testMatch=()=>game;window.soundReady=()=>mixer.ready;'});
        });
        await page.goto('https://localhost/solstice.html');
        return page;
    }
    const mobile=await pageFor({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile',isMobile:true,hasTouch:true});
    assert.match(await mobile.innerText('#loading'),/desktop/);
    assert.ok(!requests.some(x=>/\.(js|bin|webp)$/.test(x)));
    await mobile.close();
    const page=await pageFor({viewport:{width:980,height:630}});
    await page.waitForSelector('#deploy');
    assert.ok(!requests.some(x=>x.startsWith('rig-')&&x.endsWith('.bin')));
    await page.click('#visuals');
    assert.ok(await page.isChecked('#pref-reduced'));
    await page.selectOption('#pref-decals','3');
    await page.selectOption('#pref-model','0');
    await page.locator('#graphics button').last().click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('solstice.armory.v1'))?.decals===3);
    await page.click('#lobbyKeys');
    await page.click('[data-action=inspect]');
    await page.keyboard.press('j');
    await page.click('#done');
    await page.click('#lobbySound');
    await page.evaluate(()=>soundReady());
    await page.selectOption('#botCount','0');
    await page.click('#deploy');
    await page.waitForFunction(()=>testRig());
    assert.ok(requests.includes('rig-kestrel.bin'));
    assert.ok(!requests.includes('rig-eclipse.bin'));
    assert.ok(requests.includes('weapon-audio.bin'));
    await page.keyboard.press('j');
    await page.waitForFunction(()=>testMatch().me.inspectAt!==null);
    await page.keyboard.down('Enter');
    await page.waitForFunction(()=>testMatch().me.shotNumber>0);
    await page.keyboard.up('Enter');
    assert.equal(await page.evaluate(()=>testMatch().me.inspectAt),null);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#panel');
    // Explicitly load the rest of the roster only after checking the network
    // request order for an ordinary first spawn.
    const parts=await page.evaluate(async()=>{
        const {assemble}=await import('./weapon-rigs.js');
        const result=[];
        for(let id=0;id<16;id++){
            const {trigger,handle,pump,gun}=await assemble(id);
            let triangles=0;
            gun.traverseVisible(o=>{
                if(o.isMesh)triangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3;
            });
            result.push({triangles,trigger:!!trigger,handle:!!handle,pump:!!pump});
        }
        return result;
    });
    for(const [i,part] of parts.entries()){
        assert.ok(Number.isInteger(part.triangles)&&part.triangles>100,gear[i].name);
        if(![6,7,8,9,15].includes(i))assert.ok(part.trigger,gear[i].name);
        if([0,1,2,10,11].includes(i))assert.ok(part.handle,gear[i].name);
        if([6,7].includes(i))assert.ok(part.pump,gear[i].name);
    }
    assert.deepEqual(errors,[]);
});
