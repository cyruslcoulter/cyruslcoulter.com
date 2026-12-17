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
        if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, body: '' });
        const file = normalize(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
        if (file.startsWith('..') || !/\.(js|css|html|png|webp|glb|json)$/.test(file)) return route.abort();
        await route.fulfill({ path: join(root, file) });
    });
    return { page, failures, requests };
}

test('the office stays closed without the editor marker and on phones, without loading the engine', async (t) => {
    const { page, requests } = await open(t);
    await page.goto(origin + '/office.html');
    await page.getByText('Open the office from Edit Layout').waitFor();
    const mobile = await open(t, devices['iPhone 13']);
    await mobile.page.goto(origin + '/');
    await mobile.page.evaluate(() => localStorage.setItem('office-access-until', String(Date.now() + 60e3)));
    await mobile.page.goto(origin + '/office.html');
    await mobile.page.getByText('designed for desktop').waitFor();
    for (const list of [requests, mobile.requests]) {
        assert.equal(list.some((p) => p.startsWith('/office/build') || p.startsWith('/office/assets')), false);
    }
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
    await page.goto(origin + '/');
    await page.evaluate(() => localStorage.setItem('office-access-until', String(Date.now() + 60e3)));
    await page.goto(origin + '/office.html?quality=low');
    await page.waitForFunction(() => window.__office && document.querySelector('.o-menu:not([hidden])'), null, { timeout: 480000 });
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
    assert.deepEqual(failures, []);
});
