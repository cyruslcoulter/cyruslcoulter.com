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
        game.interact(p, 1.8, true);
        assert.equal(game.lit, site);
        assert.equal(game.time, 23);
        const opponent = game.units[5];
        Object.assign(opponent, { x: site.x, y: site.y });
        game.interact(opponent, 3.1, true);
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
        if (!/^[a-z-]+\.(html|js|css|svg|webp)$/.test(file)) return route.abort();
        return route.fulfill({ path: join(__dirname, '..', file) });
    });
    await page.goto('https://localhost/arcade.html');
    await page.tap('.feature');
    await page.waitForSelector('#buy');
    assert.ok(await page.isVisible('#view'));
    assert.ok(await page.isHidden('#store'));
    await page.tap('#buy');
    const silhouettes = new Set();
    for (const slot of [0, 2, 3, 4, 5, 1]) {
        await page.locator('#wheel button span').nth(slot).tap();
        assert.equal(await page.locator('#shop button svg').count(), slot === 5 ? 4 : 3);
        if (slot !== 5) {
            for (const shape of await page.locator('#shop path').evaluateAll(paths => paths.map(path => path.getAttribute('d')))) {
                silhouettes.add(shape);
            }
        }
    }
    silhouettes.add(await page.locator('#belt span').filter({ hasText: 'Blade' }).locator('path').getAttribute('d'));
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
    for (let i = 0; i < 90; i++) game.fly(1/60, { y: 1, lift: 1 });
    assert.ok(map[Math.floor(cam.y) * W + Math.floor(cam.x)]);
    assert.ok(cam.eye > 3);
    assert.equal(p.x, 17.5);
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
        for(let j=0;j<6400&&!game.result;j++){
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
        if (!/^[a-z-]+\.(html|js|css|svg|webp)$/.test(file)) return route.abort();
        return route.fulfill({ path: join(__dirname, '..', file) });
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto('https://localhost/solstice.html');
    await page.click('#binding');
    await page.click('[data-action="inventory"]');
    await page.keyboard.press('w');
    assert.match(await page.innerText('#keyNote'), /assigned/);
    await page.keyboard.press('k');
    await page.reload();
    await page.waitForSelector('#items');
    await page.keyboard.press('k');
    await page.waitForSelector('#loadout');
    await page.click('#exchange');
    assert.match(await page.locator('#pockets button').first().innerText(), /Pistol/);
    await page.click('#done');
    const other = await ctx.newPage();
    await other.goto('https://localhost/solstice.html');
    await other.click('#binding');
    assert.equal(await other.innerText('[data-action="inventory"] kbd'), 'I');
    await other.close();
    await page.click('#binding');
    await page.click('#defaults');
    assert.equal(await page.innerText('[data-action="inventory"] kbd'), 'I');
    assert.equal(await page.evaluate(() => localStorage.length), 0);
});
