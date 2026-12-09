const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const root = join(__dirname, '..');
const types = { css: 'text/css', html: 'text/html', js: 'text/javascript' };
const fallbackTint = '0 9 138';
const redWallpaper = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#b43018"/></svg>';
const saved = {
    tiles: [{
        id: 1, title: 'Saved tile', content: 'Published text', w: 2, h: 1, color: 'text-blue-400',
        textStyle: { titleColor: '#1a1a1a' }, image: { dataUrl: '/tile-photo.svg', alt: 'Saved photo' },
    }],
    appearance: { title: '', subtitle: '', backgroundDimming: 0, tileOpacity: 100 },
    tileMaterial: {
        tileFinish: 'glass', tileColorSource: 'background', tileColor: '#00098a',
        glassOpacity: 44, glassBlur: 2, glassShine: 67, autoTextContrast: true,
    },
    backgrounds: [{ assetId: 'test-asset', alt: '' }],
};

test('first visible tiles use the saved material and decoded wallpaper', async t => {
    const server = createServer(async (req, res) => {
        const path = new URL(req.url, 'http://localhost').pathname;
        const file = path === '/' ? 'index.html' : path.slice(1);
        if (!/^[a-z-]+\.(css|js|html)$/.test(file)) return res.writeHead(404).end();
        const data = await readFile(join(root, file)).catch(() => null);
        if (!data) return res.writeHead(404).end();
        res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] }).end(data);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
        args: ['--no-sandbox'],
    });
    t.after(() => browser.close());

    for (const width of [1200, 390]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const failures = [];
        page.on('pageerror', error => failures.push(error));
        await page.route('**/api/visitors', route => route.fulfill({ status: 204 }));
        const layout = Promise.withResolvers();
        const wallpaper = Promise.withResolvers();
        const contrast = Promise.withResolvers();
        const photo = Promise.withResolvers();
        await page.route('**/tile-contrast.js?*', async route => { await contrast.promise; await route.continue(); });
        await page.route('**/api/layout', async route => { await layout.promise; await route.fulfill({ json: saved }); });
        await page.route('**/api/layout?background=*', async route => {
            await wallpaper.promise;
            await route.fulfill({ contentType: 'image/svg+xml', body: redWallpaper });
        });
        await page.route('**/tile-photo.svg', async route => {
            await photo.promise;
            await route.fulfill({ contentType: 'image/svg+xml', body: redWallpaper });
        });
        await page.addInitScript(() => {
            window.firstVisible = new Promise(resolve => {
                function examine() {
                    const tile = document.querySelector('#grid > .tile');
                    if (!tile || getComputedStyle(tile).visibility !== 'visible') {
                        requestAnimationFrame(examine);
                        return;
                    }
                    resolve({
                        tint: getComputedStyle(tile).getPropertyValue('--tile-tint').trim(),
                        background: getComputedStyle(document.body).backgroundImage,
                        title: window.document.title,
                        textColor: getComputedStyle(tile.querySelector('h2')).color,
                        photoWidth: tile.querySelector('img').naturalWidth,
                        finish: document.querySelector('#grid').dataset.tileFinish,
                    });
                }
                requestAnimationFrame(examine);
            });
        });
        await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'domcontentloaded' });
        const tile = page.locator('#grid > .tile');
        assert.equal(await tile.count(), 0);
        layout.resolve();
        await page.waitForFunction(() => document.getElementById('editBtn').disabled);
        assert.equal(await tile.count(), 0);
        contrast.resolve();
        await tile.waitFor({ state: 'attached' });
        assert.equal(await tile.isVisible(), false);
        assert.equal(await page.locator('#pageHeader').isVisible(), false);
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundImage), 'none');
        wallpaper.resolve();
        await page.waitForFunction(() => document.querySelector('#grid').style.getPropertyValue('--tile-tint').startsWith('85 '));
        assert.equal(await tile.isVisible(), false);
        photo.resolve();
        const first = await page.evaluate(() => window.firstVisible);
        assert.equal(first.finish, 'glass');
        assert.match(first.tint, /^85 \d+ \d+$/);
        assert.notEqual(first.tint, fallbackTint);
        assert.match(first.background, /background=test-asset/);
        assert.equal(first.textColor, 'rgb(255, 255, 255)');
        assert.equal(first.photoWidth, 80);
        assert.equal(first.title, 'Dashboard');
        assert.equal(await page.locator('#pageHeader').isVisible(), false);
        const screenshot = await page.screenshot({ clip: { x: width - 6, y: 60, width: 1, height: 1 } });
        const pixel = await page.evaluate(async bytes => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + bytes;
            await image.decode();
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            context.drawImage(image, 0, 0);
            return [...context.getImageData(0, 0, 1, 1).data];
        }, screenshot.toString('base64'));
        assert.ok(pixel.every((channel, index) => Math.abs(channel - [180, 48, 24, 255][index]) <= 3), String(pixel));

        await page.unroute('**/api/layout?background=*');
        await page.route('**/api/layout?background=*', route => route.fulfill({ status: 404 }));
        await page.reload();
        const fallback = await page.evaluate(() => window.firstVisible);
        assert.equal(fallback.tint, fallbackTint);
        assert.equal(fallback.background, 'none');
        assert.equal(await page.locator('#pageHeader').isVisible(), false);

        await page.unroute('**/api/layout');
        await page.route('**/api/layout', route => route.fulfill({ status: 503, json: { error: 'Test outage' } }));
        await page.reload();
        await page.getByText('The saved layout could not be loaded. Refresh to try again.').waitFor();
        await page.waitForFunction(() => !document.documentElement.hasAttribute('data-layout-loading'));
        assert.equal(await tile.count(), 0);
        assert.equal(await page.locator('#pageHeader').isVisible(), false);
        assert.deepEqual(failures, []);
        await page.close();
    }
});
