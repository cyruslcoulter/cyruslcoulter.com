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
    const { layout, ...contextOptions } = options;
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, ...contextOptions });
    const page = await context.newPage();
    const failures = [];
    const requests = [];
    const writes = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/api/layout' && route.request().method() !== 'GET') { writes.push(url.pathname); return route.fulfill({ status: 405 }); }
        if (url.pathname === '/api/layout' && url.searchParams.has('background')) return route.fulfill({ path: join(root, 'sunset.webp'), contentType: 'image/webp' });
        if (url.pathname === '/api/layout') return route.fulfill({ json: options.layout || {} });
        if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, body: '' });
        const file = normalize(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
        if (file.startsWith('..') || !/\.(js|css|html|png|webp|glb|json|ktx2|wasm)$/.test(file)) return route.abort();
        await route.fulfill({ path: join(root, file) });
    });
    return { page, failures, requests, writes, context };
}

test('phones get a notice and never load the engine or assets', async (t) => {
    const mobile = await open(t, devices['iPhone 13']);
    await mobile.page.goto(origin + '/office.html');
    await mobile.page.getByText('designed for desktop').waitFor();
    assert.equal(mobile.requests.some((p) => p.startsWith('/office/build') || p.startsWith('/office/assets')), false);
});

test('the office is public, the games stay behind the owner session', async () => {
    process.env.LAYOUT_ADMIN_PASSWORD = 'p'.repeat(40);
    const gate = await import('../api/office.mjs');
    const get = (path, cookie) => gate.GET(new Request('https://x/api/office?path=' + path, { headers: cookie ? { cookie } : {} }));
    const wing=['office/build/basis_transcoder.js','office/build/basis_transcoder.wasm',
        ...['desk','pc','fig'].map(k=>'office/assets/models/studio_'+k+'.glb'),
        ...['coat','stipple','tray'].map(k=>'office/assets/textures/studio_'+k+'.ktx2')];
    const office=[...wing,'office.html','office/build/office.js','office/assets/models/desk_set.glb','office/assets/textures/textures.json'];
    const games=['arcade.html','solstice.html','solstice.js','market-renderer.js','weapon-audio.bin'];
    // The office (page, engine, models, textures) is open to everyone.
    for (const path of office) {
        const r = await get(path);
        assert.equal(r.status, 200, path);
        assert.doesNotMatch(r.headers.get('cache-control'), /private/, path);
    }
    // Games are refused without a valid session, forged or expired.
    for (const path of games) {
        assert.equal((await get(path)).status, 403, path);
        assert.equal((await get(path, 'office_session=9999999999.forged')).status, 403, path);
    }
    assert.match(await (await get('arcade.html')).text(), /private while it is in development/);
    const wrong = await gate.POST(new Request('https://x/api/office', { method: 'POST', headers: { Authorization: 'Bearer ' + 'q'.repeat(40) } }));
    assert.equal(wrong.status, 401);
    const ok = await gate.POST(new Request('https://x/api/office', { method: 'POST', headers: { Authorization: 'Bearer ' + 'p'.repeat(40) } }));
    assert.equal(ok.status, 204);
    const cookie = ok.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    const session = cookie.split(';')[0];
    for (const page of games) {
        const r = await get(page,session);
        assert.equal(r.status,200,page);
        assert.match(r.headers.get('cache-control'), /private, no-store/);
    }
    assert.equal((await get('office/build/office.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
    // Sources, tools and anything outside the shipped files stay private even with a session.
    for (const path of ['office/src/main.js', 'office/tools/model_props.py', 'office/../lib/owner-storage.mjs', 'api/office.mjs', 'office/docs/texture-quality.md']) {
        assert.equal((await get(path)).status, 404, path);
        assert.equal((await get(path, session)).status, 404, path);
    }
    const expired = gate.sign('p'.repeat(40), 1000);
    assert.equal((await get('arcade.html', 'office_session=' + expired)).status, 403);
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
    await page.waitForFunction(()=>window.__office,null,{timeout:420000});
    await page.evaluate(()=>__office.state.qaFrozen=true);
    await page.waitForFunction(() => window.__office?.hiddenRoom.ready && document.querySelector('.o-menu:not([hidden])'), null, { timeout: 480000 });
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
    assert.deepEqual(result.displays.sort(), ['monitor-1','monitor-2','monitor-3','monitor-4','monitor-left', 'monitor-right', 'vestibule', 'wall','wall-2']);
    // Spawn is just inside the entrance, facing into the room.
    assert.ok(result.spawn[1] > 1.5 && result.spawn[0] < -1.5);
    const suite=await page.evaluate(()=>{
        const {hiddenRoom:s,controls,interactions,camera,scene,screenMode}=__office;
        const aim=(x,z,point)=>{
            controls.position.set(x,0,z);
            controls.resolve();
            s.update(0,controls.position);
            camera.position.set(controls.position.x,1.64,controls.position.z);
            camera.lookAt(point);
            camera.updateMatrixWorld(true);
            scene.updateMatrixWorld(true);
            interactions.update(1,true);
            return interactions.current?.id;
        };
        const positions={'hall-office':[-3.15,.44],'hall-studio':[-4.03,.6],'studio-hall':[-5.15,1.29]};
        const switches=[];
        for(const door of [s.first,s.second])for(const button of door.buttons){
            for(let step=0;step<2;step++){
                const target=aim(...positions[button.id],button.group.position);
                interactions.activate();
                s.update(3,controls.position);
                switches.push([target,door.phase]);
            }
        }
        const primary=s.panels[2];
        const id=aim(-7.95,3.13,primary.mesh.position);
        interactions.activate();
        screenMode.update(1);
        const active=[id,screenMode.ready,primary.app];
        const apps=['website','displays','lighting','environment','audio','system'];
        const rendered=apps.map(name=>{
            s.computer.launch(name);
            s.computer.update(0,true);
            return s.computer.screen.regions.length>7;
        });
        screenMode.exit(false);
        screenMode.update(1);
        const exit=!primary.app&&!screenMode.using;
        // Office 2's wall display browses the live website like Office 1's.
        const tvId=aim(-7.3,1.85,s.wall.display.mesh.getWorldPosition(new s.wall.display.mesh.position.constructor()));
        const tvPrompt=document.querySelector('.o-prompt span').textContent;
        interactions.activate();
        screenMode.update(1);
        const tv=[tvId,tvPrompt,s.wall.mode,!!document.querySelector('.o-web'),screenMode.using];
        screenMode.exit(false);screenMode.update(1);
        // Hexagon light panels: E switches, scroll dims, Q opens the colour and scene card.
        const hx=s.hex; hx.set({on:true,brightness:.5,scene:'sunset'});
        const hexId=aim(-7.0,3.3,hx.objects[4].getWorldPosition(new hx.objects[4].position.constructor()));
        interactions.activate(); const offAfterE=!hx.state.on;
        interactions.activate();
        interactions.wheel(-100); const brighter=Math.round(hx.state.brightness*100);
        interactions.alternate(); screenMode.update(1);
        const card=document.querySelector('.o-hex');
        card?.querySelector('[data-scene=ocean]')?.click();
        const hex=[hexId,offAfterE,hx.state.on,brighter,!!card,hx.state.scene,screenMode.using];
        screenMode.exit(false);screenMode.update(1);
        hex.push(!document.querySelector('.o-hex'));
        return {switches,active,rendered,exit,tv,hex};
    });
    // One door between the offices: only the hall station for the office door remains.
    assert.deepEqual(suite.switches,['hall-office'].flatMap(id=>[[id,'open'],[id,'closed']]));
    assert.deepEqual(suite.active,['computer-2',true,'computer']);
    assert.ok(suite.rendered.every(Boolean)&&suite.exit);
    assert.deepEqual(suite.tv,['wall-display-2','Browse website','website',true,true]);
    assert.deepEqual(suite.hex,['hex-panels',true,true,55,true,'ocean',true,true]);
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

test('phase 4: interactions, concealed door, workstation, wallpaper sync and return from games', { timeout: 600000 }, async (t) => {
    const layout = { appearance: { title: 'QA Title', backgroundDimming: 40 }, backgrounds: [{ assetId: 'bg1' }],
        tiles: [{ id: 'a', title: 'About', content: 'Hello', w: 2, h: 1 }, { id: 'h', title: 'Hidden', content: 'x', w: 1, h: 1, hidden: true }] };
    const { page, failures, writes, requests } = await open(t, { layout });
    await page.goto(origin + '/office.html?quality=low&seed=99&weather=clear&time=day');
    await page.waitForFunction(()=>window.__office,null,{timeout:420000});
    await page.evaluate(()=>__office.state.qaFrozen=true);
    await page.waitForFunction(() => window.__office?.hiddenRoom.ready && document.querySelector('.o-menu:not([hidden])'), null, { timeout: 480000 });
    const r = await page.evaluate(async () => {
        const o = __office, out = {};
        const look = (x, z, yaw, pitch) => {
            o.controls.position.set(x, 0, z); o.controls.yaw = yaw; o.controls.pitch = pitch; o.controls.apply(0);
            o.camera.updateMatrixWorld(); o.interactions.accum = 1; o.interactions.update(1, true);
            return o.interactions.current ? document.querySelector('.o-prompt span').textContent : null;
        };
        const run = (n, dt = 0.5) => { for (let i = 0; i < n; i++) o.renderNow(dt); };
        // Wallpaper comes from the published layout (one download, shared by every screen).
        out.wallpaper = [o.displays.wallpaper.source, o.displays.wallpaper.gain.toFixed(2), o.displays.get('wall').app];
        out.views = new Set([...o.displays.displays.values()].filter((d) => !d.app).map((d) => d.texture.source.uuid)).size;
        // Concealed door: no prompt before discovery, opens on a press, prompts afterwards.
        out.doorBefore = look(-2.15, 0.6, Math.PI / 2, -0.05);
        o.interactions.activate();
        run(8);
        out.panelDoesNothing = o.hiddenRoom.isOpen;
        // The black button on the desk's front-left corner opens it.
        out.button = look(-2.45, -0.25, 0.266, -1.0);
        out.buttonHit = o.interactions.current?.id;
        o.interactions.activate();
        run(8);
        out.door = o.hiddenRoom.phase;
        out.plugRemoved = !o.arch.colliders.boxes.includes(o.hiddenRoom.plug);
        // Entrance door is decorative: no prompt.
        out.entrance = look(-1.9, 1.7, Math.PI, 0);
        // Wall display power.
        out.wallPrompt = [look(0.75, 0.6, Math.PI, 0), document.querySelector('.o-prompt span.o-alt').textContent];
        o.interactions.alternate(); run(2);
        out.wallOff = [o.displays.get('wall').power, o.displays.get('wall').material.emissiveIntensity, look(0.75, 0.6, Math.PI, 0)];
        o.interactions.activate(); run(2);
        // E on the wall display: the live homepage, placed over the panel.
        look(0.75, 0.6, Math.PI, 0);
        o.interactions.activate(); run(4);
        const box = document.querySelector('.o-web'), frame = box?.querySelector('iframe');
        for (let i = 0; i < 150 && !box?.classList.contains('o-show'); i++) await new Promise((resolve) => setTimeout(resolve, 100));
        const panel = o.screenMode.rect();
        out.web = { mode: o.wallHost.mode, src: frame?.contentWindow.location.pathname, shown: box?.classList.contains('o-show'),
            fills: panel.w > 0.75 * innerWidth || panel.h > 0.75 * innerHeight, grid: !!frame?.contentDocument.getElementById('grid') };
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
        run(4);
        out.webGone = [!!document.querySelector('.o-web'), o.screenMode.using];
        // The idle wall picture: the site's loading tiles at the real tiles' positions.
        for (let i = 0; i < 200 && !o.wallHost.apps.get('website').geometry; i++) await new Promise((resolve) => setTimeout(resolve, 100));
        const geo = o.wallHost.apps.get('website').geometry;
        out.skeleton = { tiles: geo?.tiles.length, width: geo?.width, frames: document.querySelectorAll('iframe').length };
        // Esc on the pause menu closes it again.
        o.ui.showMenu(false);
        await new Promise((resolve) => setTimeout(resolve, 400));
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
        out.pauseEsc = [document.querySelector('.o-menu').hidden, o.controls.enabled];
        // Walking works straight away (no click needed): W moves the player.
        const z0 = o.controls.position.z;
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }));
        for (let i = 0; i < 30; i++) o.controls.update(1 / 30);
        document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }));
        out.walked = Math.abs(o.controls.position.z - z0) > 0.05 || o.controls.velocity.length() > 0;
        // Cursor resting at the window edge keeps turning (no lock yet after Esc).
        const yaw0 = o.controls.yaw;
        o.controls.cursorX = 0.005; o.controls.cursorY = 0.5;
        for (let i = 0; i < 10; i++) o.controls.update(0.05);
        out.edgeTurn = o.controls.yaw - yaw0 > 0.5;
        o.controls.cursorX = 0.5;
        // Hovering a desk screen redraws it only when the hovered control changes.
        const sc = o.computer.screen;
        sc.render();
        sc.pointerMove({ x: 5, y: 300 }); const a = sc.render();
        sc.pointerMove({ x: 9, y: 305 }); const b = sc.render();
        out.hoverRedraw = [a || b, sc.dirty];
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
        out.repause = [document.querySelector('.o-menu').hidden, o.controls.enabled];
        // Keypad: toggle and dim a zone.
        out.keypad = look(-1.19, 1.9, Math.PI, -0.72);
        o.interactions.activate(); run(3);
        out.spots = o.lighting.level('spots');
        // Workstation: screen mode, apps and smooth weather change.
        out.computerPrompt = look(-1.75, -0.2, 0, -0.5);
        // A real E keypress (not a direct call): the same event must not also step back out.
        o.controls.enabled = true;
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e' }));
        document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', key: 'e' }));
        o.controls.enabled = false;
        run(3);
        out.screenMode = [o.screenMode.using, o.screenMode.t];
        for (const app of ['website', 'lighting', 'displays', 'environment', 'audio', 'system']) { o.computer.launch(app); out.drew = o.computer.update(0, true); }
        o.os.weather.setType('rain'); run(2, 0.5);
        out.blending = !!o.environment.blend;
        run(12, 0.5);
        out.weather = [o.environment.state.type, !!o.environment.blend, o.environment.state.rain > 0.1];
        o.os.lighting.setTint(1); run(10, 0.5);
        out.tint = o.environment.tint > 0.9;
        o.wallHost.run('website'); out.wallMode = o.wallHost.mode;
        o.screenMode.exit(false); run(4);
        out.back = [o.screenMode.using, o.camera.fov];
        // Leaving for a game saves the room for this tab only.
        return { ...out, snapshot: o.snapshot() };
    });
    assert.deepEqual(r.wallpaper, ['/api/layout?background=bg1', '0.66', null]);
    assert.equal(r.views, 1);
    assert.equal(r.doorBefore, null);
    assert.equal(r.panelDoesNothing, false);
    assert.deepEqual([r.button, r.buttonHit], ['Press', 'desk-button']);
    assert.equal(r.door, 'open');
    assert.equal(r.plugRemoved, true);
    assert.equal(r.entrance, null);
    assert.deepEqual(r.wallPrompt, ['Browse website', 'Turn off']);
    assert.equal(r.wallOff[0], 0);
    assert.ok(r.wallOff[1] < 0.01);
    assert.equal(r.wallOff[2], 'Turn on display');
    assert.deepEqual(r.web, { mode: 'website', src: '/', shown: true, fills: true, grid: true });
    assert.deepEqual(r.webGone, [false, false]);
    // Layout fixture: About + Hidden; only the visible tile is on the public page.
    assert.deepEqual(r.skeleton, { tiles: 1, width: 1600, frames: 0 });
    assert.deepEqual(r.pauseEsc, [true, true]);
    assert.equal(r.walked, true);
    assert.equal(r.edgeTurn, true);
    assert.deepEqual(r.hoverRedraw, [false, false]);
    assert.deepEqual(r.repause, [false, false]);
    assert.match(r.keypad, /^Turn off spotlights/);
    assert.equal(r.spots, 0);
    assert.equal(r.computerPrompt, 'Use computer');
    assert.deepEqual(r.screenMode, [true, 1]);
    assert.equal(r.blending, true);
    assert.deepEqual(r.weather, ['rain', false, true]);
    assert.equal(r.tint, true);
    assert.equal(r.wallMode, 'website');
    assert.deepEqual(r.back, [false, 62]);
    assert.equal(r.snapshot.door, true);
    assert.equal(r.snapshot.weather.type, 'rain');
    assert.equal(r.snapshot.lights.spots, 0);
    // Return from a game restores the room (and only then).
    await page.evaluate((s) => { sessionStorage.setItem('office-session-state', JSON.stringify({ ...s, savedAt: Date.now() })); sessionStorage.setItem('office-return', '1'); }, r.snapshot);
    await page.goto(origin + '/office.html?quality=low&return');
    await page.waitForFunction(() => window.__office && document.querySelector('.o-menu:not([hidden])'), null, { timeout: 480000 });
    const back = await page.evaluate(() => ({ type: __office.environment.state.type, door: __office.hiddenRoom.phase, spots: __office.lighting.level('spots'),
        wall: __office.wallHost.mode, url: location.search, flag: sessionStorage.getItem('office-return'), title: document.querySelector('[data-title]').textContent }));
    assert.deepEqual(back, { type: 'rain', door: 'open', spots: 0, wall: 'website', url: '?quality=low', flag: null, title: 'Paused' });
    // The office only ever reads the site's layout.
    assert.deepEqual(writes, []);
    assert.ok(requests.filter((p) => p === '/api/layout').length >= 2);
    assert.deepEqual(failures, []);
});

test('the arcade leads back to the office only when it was opened from there', async (t) => {
    const { page } = await open(t);
    await page.goto(origin + '/arcade.html');
    assert.equal(await page.locator('#destination').textContent(), 'Back to site');
    await page.evaluate(() => sessionStorage.setItem('office-return', '1'));
    await page.reload();
    assert.equal(await page.locator('#destination').textContent(), 'Back to office');
    assert.equal(await page.locator('#back').getAttribute('href'), '/office.html?return');
});
