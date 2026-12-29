const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const model = import('../office/src/weather/model.js');

test('the whole weather distribution and all deterministic replays are stable', async () => {
    const { Weather, selectWeather, WEIGHTS } = await model;
    const counts = {};
    for (let i=0;i<100;i++) {
        const t = selectWeather((i+.5)/100);
        counts[t] = (counts[t]||0)+1;
    }
    assert.deepEqual(counts,{clear:30,partly:25,overcast:20,rain:12,storm:6,fog:5,snow:2});
    for (const type of Object.keys(WEIGHTS)) {
        const a=new Weather(187,type), b=new Weather(187,type);
        assert.deepEqual(a.state,b.state);
        for (let i=0;i<900;i++) {
            const {cloud,wind}=a.state;
            const s=a.step(1);
            assert.ok(Math.abs(s.cloud-cloud)<.009 && Math.abs(s.wind-wind)<.25);
            assert.ok(s.visibilityKm>0 && s.humidity<=1 && s.wind>=0 && s.cloud<=1);
            assert.ok(!s.flakes || (s.temperature<0 && !s.rain));
            assert.equal(s.flash,0);
            b.step(1);
        }
        assert.deepEqual(a.state,b.state);
    }
});

test('solar path, winter, midnight wrapping, fog layers and reversible surface response', async () => {
    const { Weather }=await model;
    const { CityEnvironment }=await import('../office/src/city/index.js');
    const sun=new CityEnvironment(null,{});
    assert.ok(sun.sunFor(6,0).x>.99 && sun.sunFor(18,0).x<-.99);
    assert.ok(sun.sunFor(12,18).y>sun.sunFor(12,-18).y);
    const w=new Weather(721,'fog',23.99);
    assert.ok(w.state.deck<0);
    w.adjust('rate',60);
    assert.ok(w.step(1).hours<.01);
    w.adjust('rate',0);
    const hour=w.state.hours;
    w.adjust('rain',1);
    const wet=w.step(15).wet;
    assert.ok(wet>0 && wet<1);
    w.adjust('rain',0);
    assert.ok(w.step(12).wet<wet && w.state.wet>0);
    w.adjust('flakes',1);
    assert.ok(w.step(100).snow>0 && w.state.snow<1);
    assert.equal(w.state.hours,hour);
    assert.ok(new Weather(620,'fog').state.fog>0);
});

test('storm uses slow isolated pulses and delayed thunder with a reduced-flash default',async()=>{
    const {Weather}=await model;
    for (const reduced of [true,false]) {
        const w=new Weather(174,'storm',21);
        const events=[];
        let max=0;
        for (let i=0;i<12000;i++) {
            const s=w.step(.025,reduced,e=>events.push(e));
            max=Math.max(max,s.flash);
        }
        assert.ok(events.length>=2);
        for (const [i,e] of events.entries()) {
            assert.ok(e.delay>4 && e.delay<22);
            if (i) assert.ok(e.at-events[i-1].at>=40);
        }
        assert.ok(reduced ? max===0 : max>.1 && max<=.12);
    }
});

test('footstep zones follow the architectural rug and glazing has its own water simulation',async()=>{
    const {onRug}=await import('../office/src/weather/audio.js');
    assert.ok(onRug(-.5,-.55));
    assert.ok(!onRug(-1.9,1.85));
    const {WindowWater}=await import('../office/src/weather/glass.js');
    const {Weather}=await model;
    const w=new Weather(620,'rain',11);
    const pass={target:{texture:null}}, glass=new WindowWater({add(){}});
    glass.update(w.state,0,'low',pass,true);
    assert.equal(new Set(glass.drops.map(d=>d.i)).size,12);
    assert.ok(pass.enabled);
    const drop=glass.drops.find(d=>d.r>.005 && d.y>.5), start=drop.y;
    for(let i=0;i<10;i++) glass.update(w.step(.05),.05,'low',pass);
    assert.ok(drop.y<start);
    glass.update(w.reset(6,'clear'),0,'low',pass,true);
    assert.equal(pass.enabled,false);
    glass.dispose();
});

test('shipped private routes precede the filesystem and cover the runtime allowlist',async()=>{
    const cfg=JSON.parse(readFileSync('vercel.json'));
    const routes=cfg.routes.slice(0,cfg.routes.findIndex(r=>r.handle==='filesystem'));
    const match=p=>routes.find(r=>new RegExp('^'+r.src+'$').test('/'+p));
    const bundled=cfg.functions['api/office.mjs'].includeFiles;
    assert.ok(bundled.length<=256);
    const publicFiles=['confetti','dashboard','design-nothing','editor','cursors','liquid-glass','tile-contrast','visit','visitor-analytics','visitor-messages'];
    const games=readdirSync('.').filter(f=>/\.(css|js|webp|bin|svg)$/.test(f) && !publicFiles.includes(f.split('.')[0]) && f!=='server.js');
    const files=['arcade.html','solstice.html','office.html','office/office.css',...games];
    const patterns=bundled.slice(1,-1).split(',');
    for(const file of files) assert.ok(patterns.some(p=>require('node:path').matchesGlob(file,p)),file);
    for (const file of [...files,'arcade','solstice','office/build/office.js','office/assets/textures/city.webp']) {
        assert.ok(match(file)?.dest.startsWith('/api/office?path='),file);
    }
    for (const publicFile of ['confetti.js','dashboard.js','dashboard.css','design-nothing.css','fonts/nothing/doto.woff2','editor.js','privacy.html','visitor-messages.js','visit.js']) {
        assert.equal(match(publicFile),undefined,publicFile);
    }
    // Server-side and tooling files are refused outright, without their contents.
    for (const file of ['server.js','package.json','bun.lock','vercel.json','.env','lib/owner-storage.mjs','tests/office.test.cjs']) {
        const r=match(file); assert.ok(r&&r.status===404&&r.dest&&!r.dest.startsWith('/api'),file);
    }
    const { GET,sign }=await import('../api/office.mjs');
    const password=process.env.LAYOUT_ADMIN_PASSWORD='x'.repeat(40);
    const cookie='office_session='+sign(password,Math.ceil(Date.now()/1000)+120);
    // The office is public; only the games need the owner session.
    for (const file of files.filter(p=>!p.includes('*'))) {
        const path='https://localhost/api/office?path='+file;
        const isOffice=file==='office.html'||file.startsWith('office/');
        assert.equal((await GET(new Request(path))).status,isOffice?200:403,file);
        const r=await GET(new Request(path,{headers:{cookie}}));
        assert.equal(r.status,200,file);
    }
});

test('landmark crowns follow the lighting calendar', async () => {
    const { crownColors } = await import('../office/src/city/index.js');
    const white = 0xf4f6ff;
    assert.deepEqual(crownColors(new Date(2026, 11, 20)), [0xff2a1e, 0x23d14a, 0xffffff]);   // December: red, green
    assert.deepEqual(crownColors(new Date(2026, 11, 31)), [0xffd27a, 0xffffff, 0xffd27a]);   // New Year's Eve: gold
    assert.deepEqual(crownColors(new Date(2027, 6, 4)), [0xff2a2a, 0xffffff, 0x2a52ff]);     // July 4th
    assert.equal(crownColors(new Date(2026, 10, 26))[0], 0xff8a1a);                          // Thanksgiving 2026
    assert.deepEqual(crownColors(new Date(2027, 4, 12)), [white, white, white]);             // an ordinary day
});
