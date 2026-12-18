const assert = require('node:assert/strict');
const { join, normalize } = require('node:path');
const { test } = require('node:test');
const { chromium, devices } = require('playwright');

const origin = 'https://localhost';
const root = join(__dirname, '..');

async function open(t, options = {}) {
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
        args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, ...options });
    const page = await context.newPage();
    const failures = [];
    const requests = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/api/layout') return route.fulfill({ json: {} });
        if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, body: '' });
        const file = normalize(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
        if (file.startsWith('..') || !/\.(js|css|html|png|webp|glb|json)$/.test(file)) return route.abort();
        await route.fulfill({ path: join(root, file) });
    });
    return { page, failures, requests };
}

test('phones get a notice and never load the engine or assets', async (t) => {
    const mobile = await open(t, devices['iPhone 13']);
    await mobile.page.goto(origin + '/office.html');
    await mobile.page.getByText('designed for desktop').waitFor();
    assert.equal(mobile.requests.some((p) => p.startsWith('/office/build') || p.startsWith('/office/assets')), false);
});

test('the server gate refuses every office file without the owner session', async () => {
    process.env.LAYOUT_ADMIN_PASSWORD = 'p'.repeat(40);
    const gate = await import('../api/office.mjs');
    const get = (path, cookie) => gate.GET(new Request('https://x/api/office?path=' + path, { headers: cookie ? { cookie } : {} }));
    for (const path of ['arcade.html','solstice.html','solstice.js','market-renderer.js','weapon-audio.bin','office.html', 'office/build/office.js', 'office/assets/models/desk_set.glb', 'office/assets/textures/textures.json']) {
        assert.equal((await get(path)).status, 403, path);
        assert.equal((await get(path, 'office_session=9999999999.forged')).status, 403, path);
    }
    assert.match(await (await get('office.html')).text(), /private while it is in development/);
    const wrong = await gate.POST(new Request('https://x/api/office', { method: 'POST', headers: { Authorization: 'Bearer ' + 'q'.repeat(40) } }));
    assert.equal(wrong.status, 401);
    const ok = await gate.POST(new Request('https://x/api/office', { method: 'POST', headers: { Authorization: 'Bearer ' + 'p'.repeat(40) } }));
    assert.equal(ok.status, 204);
    const cookie = ok.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    const session = cookie.split(';')[0];
    for (const page of ['office.html','solstice.html','arcade.html','solstice.js','weapon-audio.bin']) {
        const r = await get(page,session);
        assert.equal(r.status,200,page);
        assert.match(r.headers.get('cache-control'), /private, no-store/);
    }
    assert.equal((await get('office/build/office.js', session)).headers.get('content-type'), 'text/javascript; charset=utf-8');
    // Sources, tools and anything outside the shipped files stay private even with a session.
    for (const path of ['office/src/main.js', 'office/tools/model_props.py', 'office/../lib/owner-storage.mjs', 'api/office.mjs']) {
        assert.equal((await get(path, session)).status, 404, path);
    }
    const expired = gate.sign('p'.repeat(40), 1000);
    assert.equal((await get('office.html', 'office_session=' + expired)).status, 403);
});

test('the homepage never requests office resources', async (t) => {
    const { page, requests } = await open(t, { viewport: { width: 1440, height: 900 } });
    await page.goto(origin + '/');
    await page.waitForSelector('#editBtn:enabled');
    await page.waitForTimeout(500);
    assert.equal(requests.some((p) => p.startsWith('/office')), false);
});

test('desktop office loads, keeps the walker inside the room and clear of furniture', { timeout: 600000 }, async (t) => {
    const { page, failures } = await open(t);
    await page.goto(origin + '/office.html?quality=low&seed=721&weather=clear&time=day');
    await page.waitForFunction(() => window.__office && document.querySelector('.o-menu:not([hidden])'), null, { timeout: 480000 });
    assert.equal(await page.evaluate(()=>__office.environment.audio.ctx === undefined),true);
    const settings = await page.evaluate(async () => {
        const o=__office, env=o.environment, audio=env.audio;
        const input=(selector,value,kind='input')=>{
            const el=document.querySelector(selector);
            el.value=value;
            el.dispatchEvent(new Event(kind,{bubbles:true}));
        };
        const out={reduced:document.querySelector('[data-reduced]').checked};
        input('[data-weather]','rain','change');
        input('[data-field=rain]','.75');
        input('[data-volume]','.38');
        out.rain=env.state.rain;
        out.water=env.water.mesh.visible && env.office.cityCopy.enabled;
        out.volume=audio.volume;
        // This evaluation runs with user activation.
        audio.start();
        const ctx=audio.ctx;
        const analyser=ctx.createAnalyser();
        audio.master.connect(analyser);
        audio.update(o.camera,env.state,o.city.aircraft.planes,true);
        audio.step(o.camera.position);
        audio.thunder({distance:2300,delay:6.8,x:.72,z:-.69});
        out.thunder=audio.pending.size;
        await new Promise(resolve=>setTimeout(resolve,500));
        const samples=new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        out.signal=samples.some(v=>Math.abs(v)>.000001);
        audio.pause();
        input('[data-weather]','clear','change');
        out.cancelled=audio.pending.size;
        // Keep this test on the original daylight exposure for the city assertions.
        o.setTime('day');
        window.testAudio=ctx;
        return out;
    });
    assert.deepEqual(settings,{reduced:true,rain:.75,water:true,volume:.38,thunder:4,signal:true,cancelled:0});
    const result = await page.evaluate(() => {
        const { controls: c, arch, camera, displays } = window.__office;
        const { bounds, boxes, circles } = arch.colliders;
        const r = 0.27;
        let worst = 0;
        const check = () => {
            const p = c.position;
            worst = Math.max(worst, r - Math.min(p.x - bounds.minX, bounds.maxX - p.x, p.z - bounds.minZ, bounds.maxZ - p.z));
            for (const b of boxes) {
                const cx = Math.max(b.minX, Math.min(p.x, b.maxX)), cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
                worst = Math.max(worst, r - Math.hypot(p.x - cx, p.z - cz));
            }
            for (const k of circles) worst = Math.max(worst, r + k.r - Math.hypot(p.x - k.x, p.z - k.z));
        };
        c.enabled = true;
        const spawn = [c.position.x, c.position.z];
        let seed = 11;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
        for (let i = 0; i < 5000; i++) {
            if (i % 40 === 0) { c.yaw = rnd() * Math.PI * 2; c.keys = new Set([keys[(rnd() * 4) | 0]]); }
            c.update(rnd() < 0.02 ? 0.25 : 1 / (30 + rnd() * 210));
            check();
        }
        // Walking speed on open floor.
        c.position.set(0.5, 0, 1.2); c.velocity.set(0, 0, 0); c.yaw = Math.PI / 2; c.keys = new Set(['KeyW']);
        for (let i = 0; i < 60; i++) c.update(1 / 60);
        const x0 = c.position.x;
        for (let i = 0; i < 60; i++) c.update(1 / 60);
        const speed = Math.abs(c.position.x - x0);
        c.keys = new Set();
        c.enabled = false;
        return { worst, speed, spawn, eye: camera.position.y, displays: [...displays.displays.keys()] };
    });
    assert.ok(result.worst < 1e-3, 'penetration ' + result.worst);
    assert.ok(Math.abs(result.speed - 1.35) < 0.02, 'speed ' + result.speed);
    assert.ok(Math.abs(result.eye - 1.64) < 0.01);
    assert.deepEqual(result.displays.sort(), ['monitor-left', 'monitor-right', 'wall']);
    // Spawn is just inside the entrance, facing into the room.
    assert.ok(result.spawn[1] > 1.5 && result.spawn[0] < -1.5);
    // The metropolis is built, and leaving the office releases its GPU geometry.
    const city = await page.evaluate(() => {
        const o = window.__office;
        const stats = { ...o.city.stats, night: o.city.uniforms.uNight.value };
        o.setTime('night');
        stats.nightAfter = o.city.uniforms.uNight.value;
        o.dispose();
        return { stats, released: window.__officeReleased };
    });
    assert.ok(city.stats.buildings > 20000, 'buildings ' + city.stats.buildings);
    assert.ok(city.stats.vehicles > 5000);
    assert.equal(city.stats.night, 0);
    assert.equal(city.stats.nightAfter, 1);
    assert.equal(city.released.geometries, 0);
    await page.waitForFunction(()=>window.testAudio.state==='closed',null,{polling:100});
    assert.deepEqual(failures, []);
});
