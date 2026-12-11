const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

async function listen(t, handler) {
    const server = createServer(handler);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    return 'http://127.0.0.1:' + server.address().port;
}

test('the owner can publish search metadata independently of the visible layout', async t => {
    const home = await import('../api/home.mjs');
    const layout = await import('../api/layout.mjs');
    const password = 'a'.repeat(32);
    const storage = {
        tiles: [
            { id: 1, title: 'Public tile', content: '</script><p>Tile text', w: 1, h: 1, color: 'text-zinc-400' },
            { id: 2, title: 'Private tile', content: 'Private tile text', w: 1, h: 1, color: 'text-zinc-400', hidden: true },
        ],
        backgrounds: [],
        appearance: { title: '', subtitle: '', backgroundDimming: 0, tileOpacity: 100, mooseCursor: false },
        revision: 'b'.repeat(64),
    };
    let saved = structuredClone(storage);
    let storageUnavailable = false;
    process.env.LAYOUT_ADMIN_PASSWORD = password;
    process.env.UPSTASH_REDIS_REST_TOKEN = 'local-test-token';
    process.env.UPSTASH_REDIS_REST_URL = await listen(t, async (req, res) => {
        if (storageUnavailable) return res.writeHead(503).end();
        const [command, ...args] = JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString());
        let result;
        if (command === 'GET') {
            result = JSON.stringify(saved);
        } else {
            assert.equal(command, 'EVAL');
            const [, keyCount, , expected, revision, next] = args;
            assert.equal(keyCount, 1);
            if (revision === saved.revision) result = 1;
            else if (expected !== saved.revision) result = 0;
            else {
                saved = JSON.parse(next);
                result = 1;
            }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result }));
    });

    let publicLayoutRequests = 0;
    const origin = await listen(t, async (req, res) => {
        const path = new URL(req.url, 'http://localhost').pathname;
        if (path === '/api/visitors') return res.writeHead(204).end();
        if (path === '/' || path === '/api/layout') {
            const handler = path === '/' ? home : layout;
            if (path === '/api/layout' && req.method === 'GET') publicLayoutRequests++;
            const body = ['POST', 'PUT'].includes(req.method) ? Buffer.concat(await Array.fromAsync(req)) : undefined;
            const request = new Request('http://localhost' + req.url, { method: req.method, headers: req.headers, body });
            const result = await handler[req.method](request);
            return res.writeHead(result.status, Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
        }
        const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : null;
        if (!type || !/^\/[a-z-]+\.(css|js)$/.test(path)) return res.writeHead(404).end();
        const data = await readFile(join(__dirname, '..', path.slice(1))).catch(() => null);
        if (!data) return res.writeHead(404).end();
        res.writeHead(200, { 'Content-Type': type }).end(data);
    });

    const publicPage = await fetch(origin);
    assert.equal(publicPage.status, 200);
    assert.equal(publicPage.headers.get('cache-control'), 'no-store');
    const initialHtml = await publicPage.text();
    assert.match(initialHtml, /<title>Cyrus L Coulter<\/title>/);
    assert.doesNotMatch(initialHtml, /Private tile text|<\/script><p>Tile text/);
    assert.match(initialHtml, /<link rel="canonical" href="https:\/\/www\.cyruslcoulter\.com\/">/);

    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
        args: ['--no-sandbox'],
    });
    t.after(() => browser.close());
    const owner = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    await owner.goto(origin);
    await owner.getByRole('heading', { name: 'Public tile' }).waitFor();
    assert.equal(publicLayoutRequests, 0);
    assert.equal(await owner.locator('#pageHeader').isVisible(), false);
    const searchButton = owner.getByRole('button', { name: 'Search Appearance' });
    assert.equal(await searchButton.isVisible(), false);
    assert.equal(await owner.locator('#editBtn').evaluate(button => !!button.closest('[data-nosnippet]')), true);
    assert.equal(await owner.locator('#ownerDialog').evaluate(dialog => !!dialog.closest('[data-nosnippet]')), true);

    const unauthorized = await fetch(origin + '/api/layout', { method: 'PUT', body: JSON.stringify(storage) });
    assert.equal(unauthorized.status, 401);
    const unlock = async () => {
        await owner.getByRole('button', { name: 'Edit Layout' }).click();
        await owner.getByLabel('Publishing password').fill(password);
        await owner.getByRole('button', { name: 'Unlock' }).click();
        await searchButton.waitFor();
    };
    await unlock();
    await searchButton.click();
    const panel = owner.getByRole('dialog', { name: 'Search Appearance' });
    const titleField = panel.getByLabel('Search title');
    const descriptionField = panel.getByLabel('Search description');
    assert.equal(await titleField.inputValue(), 'Cyrus L Coulter');
    await titleField.fill('Canceled');
    await panel.getByRole('button', { name: 'Cancel' }).click();
    await searchButton.click();
    assert.equal(await titleField.inputValue(), 'Cyrus L Coulter');

    const title = 'Cyrus & Co. <projects>';
    const description = 'My PC build and "favorite" links. </script>';
    await titleField.fill(title);
    await descriptionField.fill(description);
    assert.equal(await panel.locator('[data-search-title]').textContent(), title);
    assert.equal(await panel.locator('[data-search-description]').textContent(), description);
    await panel.getByRole('button', { name: 'Apply' }).click();
    assert.equal(await owner.title(), 'Cyrus L Coulter');
    assert.deepEqual(saved, storage);
    await owner.getByRole('button', { name: 'Finish & Save' }).click();
    await owner.getByText('Layout published. Everyone will see it.').waitFor();
    assert.equal(await owner.title(), title);
    assert.equal(await owner.locator('#pageHeader').isVisible(), false);
    assert.deepEqual(saved.tiles, storage.tiles);
    assert.deepEqual(saved.searchAppearance, { title, description });

    const crawler = await browser.newPage({ javaScriptEnabled: false });
    await crawler.goto(origin);
    assert.equal(await crawler.title(), title);
    assert.equal(await crawler.locator('meta[name="description"]').getAttribute('content'), description);
    assert.doesNotMatch(await (await fetch(origin)).text(), /Private tile text/);

    await unlock();
    await searchButton.click();
    assert.equal(await titleField.inputValue(), title);
    await owner.keyboard.press('Escape');
    owner.once('dialog', dialog => dialog.accept());
    await owner.getByRole('button', { name: 'Revert' }).click();
    assert.equal(await owner.title(), title);

    const previous = saved;
    const { searchAppearance, ...legacy } = previous;
    const legacySave = await fetch(origin + '/api/layout', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${password}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(legacy),
    });
    assert.equal(legacySave.status, 200);
    assert.deepEqual((await legacySave.json()).searchAppearance, searchAppearance);

    // Large photo layouts retain the existing JSON fetch path on browser startup.
    saved = { ...saved, tiles: [{ ...saved.tiles[0], content: 'x'.repeat(17000) }] };
    await owner.reload();
    await owner.getByRole('heading', { name: 'Public tile' }).waitFor();
    assert.equal(publicLayoutRequests, 1);
    assert.equal(await owner.title(), title);

    storageUnavailable = true;
    const unavailable = await fetch(origin);
    assert.equal(unavailable.status, 503);
    assert.match(await unavailable.text(), /<title>Cyrus L Coulter<\/title>/);
});
