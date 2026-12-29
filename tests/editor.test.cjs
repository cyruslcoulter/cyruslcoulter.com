const assert = require('node:assert/strict');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = 'https://localhost';
const password = 'x'.repeat(32);

function sampleReport() {
    const daily = [3, 1, 9, 6, 7, 2, 4].map((views, i) => ({
        date: '2026-11-0' + (i + 1), views, unique: 1, returning: 0, bots: 0,
        events: { link: 1, 'tile:1': 1 },
    }));
    const groups = {
        sources: [['example.com', 25], ['Direct / unknown', 7]], devices: [['Phone', 32]],
        locations: [['Dallas, TX, US', 32]], systems: [['iOS', 32]], browsers: [['Safari', 32]],
        pages: [['/', 32]], campaign: [['newsletter', 32]],
    };
    return {
        visits: [{ time: '2026-11-07T12:00:00Z', ip: '192.0.2.2', campaign: 'newsletter' }],
        summary: { daily, hours: Array(24).fill(1), groups, returningViews: 0, uniqueIPs: 7, countries: 1, browsers: 4 },
        total: 32, offset: 0, pageSize: 50, snapshot: 'test',
    };
}

async function fixture(t, width) {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox'] });
    t.after(() => browser.close());
    const page = await browser.newPage({
        viewport: { width, height: 810 }, isMobile: width < 768, hasTouch: width < 768,
        permissions: ['clipboard-read', 'clipboard-write'],
        reducedMotion: width < 768 ? 'reduce' : 'no-preference',
    });
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    t.after(() => assert.deepEqual(failures, []));
    page.setDefaultTimeout(5000);
    const layout = {
        tiles: [
            { id: 1, title: 'Connect', content: '[Site](<https://example.com/>)', w: 1, h: 1, color: 'text-zinc-400' },
            { id: 2, title: 'Photos', content: '', w: 2, h: 7, color: 'text-zinc-400' },
        ],
        appearance: { title: '', subtitle: '', tileOpacity: 100, backgroundDimming: 0, mooseCursor: false },
        revision: null,
    };
    const traffic = [];
    const officeSessions = [];
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/api/visitors') {
            if (request.method() === 'POST') {
                traffic.push(request.postDataJSON());
                return route.fulfill({ status: 204 });
            }
            assert.equal(request.headers().authorization, 'Bearer ' + password);
            return route.fulfill({ json: sampleReport() });
        }
        if (url.pathname === '/api/office') {
            officeSessions.push(request.headers().authorization);
            return route.fulfill({ status: 204 });
        }
        if (url.pathname === '/api/layout') {
            if (request.method() === 'PUT') Object.assign(layout, request.postDataJSON());
            return route.fulfill({ json: layout });
        }
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (!/^[a-z-]+\.(js|css|html|png)$/.test(file)) return route.abort();
        await route.fulfill({ path: join(__dirname, '..', file) });
    });
    await page.goto(origin + '/?utm_campaign=Newsletter&extra=private&utm_medium=name%40mail.test');
    await page.waitForSelector('#editBtn:enabled');
    return { page, traffic, layout, officeSessions };
}

for (const width of [390, 1200]) {
    test('tile editor, palettes and report controls at ' + width + 'px', async t => {
        const { page, layout, traffic } = await fixture(t, width);
        const click = selector => page.locator(selector).first().click();
        const panel = page.locator('dialog[open]');
        const edit = async action => {
            await click('.tile-options-button');
            await click('[data-action=' + action + ']');
        };
        const fits = async () => assert.ok(await panel.evaluate(d => d.scrollWidth <= d.clientWidth + 1));

        assert.equal(traffic[0].campaign, 'Newsletter');
        assert.equal('medium' in traffic[0], false);
        assert.equal(JSON.stringify(traffic).includes('private'), false);
        await click('#editBtn');
        await page.fill('#ownerPassword', password);
        await click('#unlockBtn');
        await edit('style');
        await fits();
        if (width < 768) assert.equal(await panel.evaluate(d => getComputedStyle(d).animationName), 'none');
        const title = page.getByLabel('Title color HEX');
        await title.fill('bad input');
        await click('dialog[open] [type=submit]');
        assert.equal(await title.evaluate(input => input.validity.valid), false);
        await title.fill('0Af');
        await page.getByRole('button', { name: 'Copy title color' }).click();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '#00AAFF');
        const body = page.getByLabel('Body color HEX');
        await body.focus();
        await body.press('ControlOrMeta+v');
        assert.equal(await body.inputValue(), '#00AAFF');
        await body.fill('rgb(136, 85, 255)');
        await page.getByLabel('Link color HEX').fill('#feee11');
        await click('dialog[open] [type=submit]');
        await edit('style');
        assert.equal(await title.inputValue(), '#00AAFF');
        assert.equal(await page.locator('[data-preview] a').count(), 1);
        await page.getByLabel('Reset title color').click();
        assert.equal(await title.inputValue(), '#A1A1AA');
        await click('dialog[open] [data-cancel]');
        await edit('text');
        await panel.locator('[name=heading]').fill('My links');
        await click('dialog[open] [type=submit]');
        for (const action of ['link', 'photos', 'instagram']) {
            await edit(action);
            await fits();
            await page.keyboard.press('Escape');
        }
        await edit('visibility');
        await page.waitForSelector('[data-tile-hidden]');
        await edit('visibility');

        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        await page.getByLabel('Tile color swatches').click();
        await page.getByLabel('Use #00AAFF').click();
        assert.equal(await page.getByLabel('Tile color HEX').inputValue(), '#00AAFF');
        await page.getByLabel('Tile color HEX').fill('#172132');
        await page.getByLabel('Automatic text contrast').uncheck();
        await fits();
        await click('dialog[open] [type=submit]');
        await click('#visitorLogBtn');
        await page.waitForSelector('.report-line');
        await fits();
        await page.selectOption('[data-report]', 'sources');
        await page.waitForSelector('.analytics-track');
        await click('[data-view=ring]');
        await page.waitForSelector('.report-ring');
        await fits();
        await page.selectOption('[data-report]', 'tiles');
        await click('[data-view=table]');
        assert.equal(await page.locator('[data-chart] td').first().textContent(), 'My links');
        assert.equal(await page.locator('[data-chart] td').last().textContent(), '7');
        const download = page.waitForEvent('download');
        await click('[data-export]');
        assert.match((await download).suggestedFilename(), /^traffic-tiles-.*\.csv$/);
        await page.check('[data-extended]');
        assert.equal(await page.getByText('newsletter', { exact: true }).isVisible(), true);
        await page.selectOption('[data-report]', 'hours');
        await click('[data-view=line]');
        await fits();
        await click('[data-lock]');
        await panel.waitFor({ state: 'hidden' });
        assert.equal(await page.locator('[data-visits] tr').count(), 0);
        await click('#editBtn');
        await page.getByRole('button', { name: 'Edit Layout' }).waitFor();
        assert.deepEqual(layout.tiles[0].textStyle, { titleColor: '#00aaff', bodyColor: '#8855ff', linkColor: '#feee11' });
        assert.equal(layout.appearance.tileColor, '#172132');
        assert.equal(layout.appearance.autoTextContrast, false);
        assert.equal(traffic.length, 1);
    });
}

test('interaction counts exclude typed data and respect privacy signals', async t => {
    const { page, traffic } = await fixture(t, 390);
    await page.clock.install();
    await page.reload();
    await page.waitForSelector('#editBtn:enabled');
    await page.clock.fastForward(16000);
    await page.click('#messageLauncher');
    await page.fill('#messageDialog textarea', 'Private text');
    await page.keyboard.press('Escape');
    await page.click('#messageLauncher');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => window.scrollY > 0);
    await page.waitForTimeout(100);
    const counts = traffic.flatMap(row => row.events || []);
    assert.equal(counts.filter(event => event === 'message').length, 1);
    for (const event of ['visible15', 'scroll50', 'scroll90']) assert.ok(counts.includes(event), event);
    assert.equal(JSON.stringify(traffic).includes('Private text'), false);
    await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
    await page.reload();
    await page.waitForSelector('#editBtn:enabled');
    const latest = traffic.at(-1);
    assert.equal(latest.privacy, true);
    assert.equal('campaign' in latest, false);
    await page.click('#messageLauncher');
    await page.clock.fastForward(65000);
    await page.waitForTimeout(100);
    assert.equal(traffic.at(-1), latest);
});

for (const width of [390, 1200]) {
    test('glass optics, press and appearance controls at ' + width + 'px', async t => {
        const { page, layout } = await fixture(t, width);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="810">
            <linearGradient id="g" x2="1" y2=".6"><stop stop-color="#5e224c"/>
                <stop offset=".55" stop-color="#e38639"/><stop offset="1" stop-color="#699cab"/></linearGradient>
            <rect width="100%" height="100%" fill="url(#g)"/>
            <path stroke="#fcd7ad" stroke-width="16" d="M0 10 Q420 340 1200 40" fill="none"/>
            <path stroke="#743c7b" stroke-width="60" d="M0 75 Q360 450 1200 180" fill="none"/>
        </svg>`;
        layout.backgrounds = [{ dataUrl: 'data:image/svg+xml,' + encodeURIComponent(svg), alt: '' }];
        if (width < 768) layout.tiles[0].mobile = { width: 2, rows: 1, order: 0 };
        layout.tileMaterial = {
            tileFinish: 'glass', tileColor: '#161616', tileColorSource: 'manual',
            glassOpacity: 24, glassBlur: 10, glassShine: 75, autoTextContrast: true,
        };
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.reload();
        const tile = page.locator('#grid > .tile').first();
        const lens = tile.locator('.glass-lens');
        await lens.waitFor();
        const pixels = () => lens.evaluate(el => {
            const ctx = el.getContext('2d');
            return [2, el.height / 2].map(y => [...ctx.getImageData(el.width / 2, y, 1, 1).data]);
        });
        const [edge, center] = await pixels();
        assert.ok(edge[3] > 0);
        assert.equal(center[3], 0);
        const rect = await tile.boundingBox();
        const x = rect.x + rect.width - 28, y = rect.y + 20;
        if (width < 768) await page.touchscreen.tap(x, y);
        else {
            await page.mouse.move(x, y);
            await page.mouse.down();
        }
        await page.waitForFunction(() => parseFloat(document.querySelector('.tile').style.getPropertyValue('--glass-round')) > 0);
        if (width >= 768) {
            await page.mouse.up();
            await page.mouse.move(1, 1);
        }
        await page.waitForSelector('#grid [data-flex]', { state: 'detached' });
        assert.ok(await tile.evaluate(el => el.scrollHeight === el.clientHeight && el.scrollWidth === el.clientWidth));
        const link = tile.locator('a');
        await link.evaluate(a => a.addEventListener('click', event => {
            event.preventDefault();
            a.dataset.clicked = 'yes';
        }, { once: true }));
        if (width < 768) await link.tap();
        else await link.click();
        assert.equal(await link.getAttribute('data-clicked'), 'yes');
        await page.mouse.move(1, 1);
        await page.waitForSelector('#grid [data-flex]', { state: 'detached' });
        await page.evaluate(() => window.scrollBy(0, 40));
        await page.waitForFunction(before => {
            const el = document.querySelector('.tile .glass-lens');
            return el && el.getContext('2d').getImageData(el.width / 2, 2, 1, 1).data[0] !== before;
        }, edge[0]);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await tile.hover();
        assert.equal(await tile.getAttribute('data-flex'), null);
        await page.emulateMedia({ contrast: 'more' });
        await lens.waitFor({ state: 'detached' });
        assert.equal(await tile.evaluate(el => getComputedStyle(el).backdropFilter), 'none');
        await page.emulateMedia({ contrast: 'no-preference', reducedMotion: 'no-preference' });
        await lens.waitFor();
        await page.click('#editBtn');
        await page.fill('#ownerPassword', password);
        await page.click('#unlockBtn');
        const appearance = page.getByRole('button', { name: 'Appearance', exact: true });
        await appearance.click();
        await page.locator('#glassPreview .glass-lens').waitFor();
        await page.click('[data-preset=clear]');
        assert.equal(await page.inputValue('#glassRefraction'), '85');
        const sample = page.locator('.glass-sample');
        await sample.focus();
        await page.keyboard.down('Space');
        await page.waitForSelector('.glass-sample[data-flex]');
        await page.keyboard.up('Space');
        await page.keyboard.press('Escape');
        await appearance.click();
        assert.equal(await page.inputValue('#glassRefraction'), '65');
        await page.click('[data-preset=frosted]');
        assert.equal(await page.inputValue('#glassBlur'), '28');
        await page.fill('#glassMotion', '0');
        await page.fill('#glassRefraction', '72');
        await page.click('dialog[open] button[type=submit]');
        await page.click('#editBtn');
        await page.getByRole('button', { name: 'Edit Layout' }).waitFor();
        assert.equal(layout.appearance.glassMotion, 0);
        assert.equal(layout.appearance.glassRefraction, 72);
        await tile.hover();
        assert.equal(await tile.getAttribute('data-glass-hover'), null);
    });
}

test('cursor gallery previews all 49 choices, cancels, publishes and turns off', async t => {
    const { page, layout } = await fixture(t, 1200);
    const root = page.locator('html');
    const open = async () => {
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    };
    await page.click('#editBtn');
    await page.fill('#ownerPassword', password);
    await page.click('#unlockBtn');
    await open();
    await page.waitForSelector('[data-choice=original]');
    const designs = page.locator('[data-designs] img');
    const images = new Set();
    for (const swatch of await page.locator('[data-coats] button').all()) {
        await swatch.click();
        const sources = await designs.evaluateAll(imgs => Promise.all(imgs.map(async img => {
            await img.decode();
            if (img.naturalWidth !== 32 || img.naturalHeight !== 32) throw Error('Wrong cursor dimensions');
            return img.src;
        })));
        for (const source of sources) images.add(source);
    }
    assert.equal(images.size, 49);
    await page.click('[data-choice=camera]');
    assert.match(await root.evaluate(el => getComputedStyle(el).cursor), /data:image\/svg\+xml/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('html[data-moose-cursor]', { state: 'detached' });
    await open();
    await page.click('[data-choice=ice]');
    await page.click('[data-choice=pixel]');
    await page.click('dialog[open] button[type=submit]');
    await page.click('#editBtn');
    await page.getByRole('button', { name: 'Edit Layout' }).waitFor();
    assert.equal(layout.appearance.cursorStyle, 'pixel-ice');
    assert.equal(layout.appearance.mooseCursor, true);
    await page.reload();
    await page.waitForFunction(() => getComputedStyle(document.documentElement).cursor.includes('data:image/svg+xml'));
    assert.equal(await page.locator('footer a').evaluate(el => getComputedStyle(el).cursor), 'pointer');
    await page.click('#editBtn');
    await page.fill('#ownerPassword', password);
    await page.click('#unlockBtn');
    await open();
    await page.waitForSelector('[data-choice=pixel][aria-pressed=true]');
    await page.uncheck('[name=mooseCursor]');
    await page.click('dialog[open] button[type=submit]');
    await page.click('#editBtn');
    await page.getByRole('button', { name: 'Edit Layout' }).waitFor();
    assert.equal(layout.appearance.mooseCursor, false);
    assert.equal(layout.appearance.cursorStyle, 'pixel-ice');
    assert.equal(await root.getAttribute('data-moose-cursor'), null);
});

test('Privacy retains its original solid underlined text and cursor controls work on phones', async t => {
    const { page } = await fixture(t, 390);
    const link = page.locator('footer a');
    assert.equal(await link.getAttribute('href'), '/privacy.html');
    assert.equal(await link.innerText(), 'Privacy');
    assert.deepEqual(await link.evaluate(el => {
        const css = getComputedStyle(el);
        return [css.fontSize, css.color, css.webkitTextFillColor, css.textDecorationLine];
    }), ['12px', 'rgb(161, 161, 170)', 'rgb(161, 161, 170)', 'underline']);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const rect = await link.boundingBox();
    assert.ok(rect.y + rect.height <= (await page.locator('#editBtn').boundingBox()).y);
    await page.click('#editBtn');
    await page.fill('#ownerPassword', password);
    await page.click('#unlockBtn');
    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await page.tap('[data-choice=planet]');
    assert.equal(await page.inputValue('[name=cursorStyle]'), 'planet');
    assert.ok(await page.locator('dialog[open]').evaluate(el => el.scrollWidth <= el.clientWidth));
});

test('drag tiles into both desktop margins and preserve the phone layout', async t => {
    const { page, layout } = await fixture(t, 1920);
    layout.tiles[0].mobile = { order: 1, width: 1, rows: 1 };
    layout.tiles[1].mobile = { order: 0, width: 2, rows: 2 };
    await page.reload();
    await page.waitForSelector('#editBtn:enabled');
    const center = page.locator('[data-tile-id="1"]');
    const before = await center.boundingBox();
    await page.click('#editBtn');
    await page.fill('#ownerPassword', password);
    await page.click('#unlockBtn');
    await page.waitForSelector('.tile-move');
    const grid = await page.locator('#grid').boundingBox();
    assert.ok(grid.x < 60 && grid.width > 1800);
    assert.ok(Math.abs((await center.boundingBox()).x - before.x) < 20);
    const step = (grid.width + 16) / 11;

    async function drag(handle, dx) {
        const box = await handle.boundingBox();
        await page.mouse.move(box.x + 5, box.y + 5);
        await page.mouse.down();
        await page.mouse.move(box.x + 5 + dx, box.y + 5, { steps: 5 });
        await page.mouse.up();
    }
    async function addAt(column) {
        await page.click('#addBtn');
        await page.getByRole('button', { name: 'Add tile', exact: true }).click();
        const card = page.locator('.tile').last();
        const id = await card.getAttribute('data-tile-id');
        const x = grid.x + (column - 1) * step;
        await drag(card.locator('.tile-move'), x - (await card.boundingBox()).x);
        const placed = page.locator(`[data-tile-id="${id}"]`);
        assert.ok(Math.abs((await placed.boundingBox()).x - x) < 1);
        return placed;
    }
    const left = await addAt(1);
    await drag(left.locator('.resizer'), step);
    assert.ok(Math.abs((await left.boundingBox()).width - (2 * step - 16)) < 1);
    const right = await addAt(11);
    await drag(right.locator('.tile-move'), -8 * step); // occupied
    const check = async () => {
        assert.ok(Math.abs((await left.boundingBox()).x - grid.x) < 1);
        assert.ok(Math.abs((await right.boundingBox()).x - grid.x - 10 * step) < 1);
    };
    await check();
    await page.click('#editBtn');
    await page.getByRole('button', { name: 'Edit Layout' }).waitFor();
    await page.reload();
    await page.waitForSelector('#editBtn:enabled');
    await check();
    for (const width of [1440, 1024, 390]) {
        await page.setViewportSize({ width, height: 810 });
        await page.waitForFunction(() => document.querySelector('#grid').clientWidth < innerWidth);
        // CSS can resize the grid before ResizeObserver switches to the phone layout.
        if (width === 390) await page.waitForSelector('#grid[data-mobile-layout]');
        const boxes = await page.locator('#grid > .tile').evaluateAll(cards =>
            cards.map(card => card.getBoundingClientRect().toJSON()));
        for (const [i, a] of boxes.entries()) {
            assert.ok(a.left >= 0 && a.right <= width);
            for (const b of boxes.slice(i + 1)) {
                assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
            }
        }
    }
    assert.equal(await page.locator('#grid > .tile').first().getAttribute('data-tile-id'), '2');
    assert.equal((await page.locator('[data-tile-id="2"]').boundingBox()).height, 316);
    await page.setViewportSize({ width: 1920, height: 810 });
    await page.waitForSelector('#grid:not([data-mobile-layout])');
    await check();
});

test('header fields can be hidden and restored without losing the title or subtitle', async t => {
    const { page, layout } = await fixture(t, 1200);
    layout.appearance.title = 'My page';
    layout.appearance.subtitle = 'My subtitle';
    await page.reload();
    const edit = async () => {
        await page.click('#editBtn');
        await page.fill('#ownerPassword', password);
        await page.click('#unlockBtn');
    };
    const apply = async show => {
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        await page.getByRole('button', { name: 'Page', exact: true }).click();
        await page.getByRole('checkbox', { name: 'Show title and subtitle fields above tiles' }).setChecked(show);
        await page.getByRole('button', { name: 'Apply appearance', exact: true }).click();
    };
    const fields = page.locator('#pageHeader fieldset');
    await edit();
    await fields.waitFor();
    await apply(false);
    await fields.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#pageHeader h1').innerText(), 'My page');
    await page.click('#editBtn');
    await page.getByRole('button', { name: 'Edit Layout' }).waitFor();
    assert.equal(layout.appearance.showHeaderFields, false);
    await page.reload();
    await edit();
    await page.getByRole('button', { name: 'Finish & Save' }).waitFor();
    assert.equal(await fields.isVisible(), false);
    await apply(true);
    await fields.waitFor();
    assert.equal(await page.getByLabel('Page title', { exact: true }).inputValue(), 'My page');
    assert.equal(await page.getByLabel('Page subtitle', { exact: true }).inputValue(), 'My subtitle');
});

for (const width of [390, 1200]) {
    test('Office is open to everyone on desktop; Games wait for the editor at ' + width + 'px', async t => {
        const { page, officeSessions } = await fixture(t, width);
        assert.equal(await page.locator('#gamesLink').isVisible(), false);
        // The office is desktop only: a pill beside Confetti for every visitor, none on phones.
        assert.equal(await page.locator('#officeLink').isVisible(), width >= 1024);
        if (width >= 1024) {
            const office = await page.locator('#officeLink').boundingBox();
            const confetti = await page.locator('#confettiBtn').boundingBox();
            assert.ok(office.x + office.width <= confetti.x && confetti.x - (office.x + office.width) < 16, 'Office sits just left of Confetti');
            assert.ok(Math.abs(office.y - confetti.y) < 1, 'on the same row');
        }
        await page.click('#editBtn');
        await page.fill('#ownerPassword', password);
        await page.click('#unlockBtn');
        await page.getByRole('button', { name: 'Finish & Save' }).waitFor();
        assert.equal(await page.locator('#gamesLink').isVisible(), true);
        assert.equal(await page.getAttribute('#gamesLink', 'href'), '/arcade.html');
        // While editing, the edit toolbar takes the bottom row: Office steps aside like Confetti.
        assert.equal(await page.locator('#officeLink').isVisible(), false);
        assert.equal(await page.locator('#confettiBtn').isVisible(), false);
        for (let i = 0; i < 50 && !officeSessions.length; i++) await page.waitForTimeout(20);
        assert.equal(officeSessions.length, 1, 'unlocking requests the office session');
        assert.equal(officeSessions[0], 'Bearer ' + password);
    });
}

test('the arcade offers nine playable games on mobile', async t => {
    const { page } = await fixture(t, 390);
    await page.goto(origin + '/arcade.html');
    await page.waitForSelector('.game');
    const links = await page.locator('.game').evaluateAll(cards => cards.map(card => card.hash));
    assert.equal(new Set(links).size, 9);
    for (const hash of links) {
        await page.tap('.game[href="' + hash + '"]');
        await page.tap('#start');
        await page.tap('#pause');
        assert.equal(await page.innerText('#start'), 'Resume');
        await page.tap('#start');
        await page.waitForSelector('#pause');
        await page.tap('#back');
        await page.waitForSelector('.game');
    }
    await page.tap('#back');
    await page.waitForSelector('#messageLauncher');
});

test('Design picker is editor-only, previews, cancels and publishes the Nothing design', async t => {
    const { page, layout } = await fixture(t, 1200);
    const design = () => page.evaluate(() => ({ ...document.documentElement.dataset }));
    const designButton = page.getByRole('button', { name: 'Design', exact: true });
    // Visitors never see the picker.
    assert.equal(await designButton.isVisible(), false);
    assert.equal((await design()).design, undefined);

    await page.click('#editBtn');
    await page.fill('#ownerPassword', password);
    await page.click('#unlockBtn');
    await designButton.click();
    const dialog = page.locator('#designDialog');
    // Choosing previews straight away; Cancel puts Classic back.
    await dialog.getByText('Nothing', { exact: true }).click();
    assert.equal((await design()).design, 'nothing');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForFunction(() => !document.documentElement.dataset.design);

    await designButton.click();
    await dialog.getByText('Nothing', { exact: true }).click();
    await dialog.getByText('Light', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Apply design' }).click();
    assert.deepEqual(
        await page.evaluate(() => [document.documentElement.dataset.design, document.documentElement.dataset.designMode]),
        ['nothing', 'light'],
    );
    // Applying other appearance settings keeps the design.
    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    await page.getByRole('button', { name: 'Page', exact: true }).click();
    await page.getByRole('button', { name: 'Apply appearance', exact: true }).click();
    assert.equal((await design()).design, 'nothing');

    await page.click('#editBtn');
    await page.getByRole('button', { name: 'Edit Layout' }).waitFor();
    assert.equal(await designButton.isVisible(), false);
    assert.equal(layout.appearance.design, 'nothing');
    assert.equal(layout.appearance.designMode, 'light');
    assert.equal(layout.appearance.designBackground, 'dots');

    await page.reload();
    await page.waitForSelector('#editBtn:enabled');
    assert.equal((await design()).design, 'nothing');
    const tile = await page.locator('#grid > .tile').first().evaluate(card => getComputedStyle(card).backgroundColor);
    assert.equal(tile, 'rgb(255, 255, 255)');
    assert.equal(await page.locator('#wallpaper').isVisible(), false);
});
