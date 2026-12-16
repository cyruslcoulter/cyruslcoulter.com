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
    silhouettes.add(await page.locator('#belt span').filter({ hasText: 'Gale' }).locator('path').getAttribute('d'));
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
    await page.waitForFunction(() => document.querySelector('#ammo').textContent.includes('Finch'));
    await page.tap('#pause');
    await page.waitForSelector('#panel');
    await page.tap('#continue');
    await page.waitForSelector('#shoot');
    assert.deepEqual(errors, []);
});
