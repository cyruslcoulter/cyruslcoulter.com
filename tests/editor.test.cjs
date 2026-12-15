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
    return { page, traffic, layout };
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
