const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const root = join(__dirname, '..');
const types = { css: 'text/css', html: 'text/html', js: 'text/javascript' };
const manualTint = '0 9 138';
const redWallpaper = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#b43018"/></svg>';
const saved = {
    tiles: [{
        id: 1, title: 'Saved tile', content: 'Published text', w: 2, h: 1, color: 'text-blue-400',
        position: { column: 2, row: 1 },
        textStyle: { titleColor: '#1a1a1a' }, image: { dataUrl: '/tile-photo.svg', alt: 'Saved photo' },
    }, {
        id: 2, title: 'Tall tile', content: '', w: 3, h: 6, color: 'text-zinc-400',
        position: { column: 1, row: 2 },
    }, {
        id: 3, title: 'Below the fold', content: '', w: 1, h: 1, color: 'text-zinc-400',
        position: { column: 1, row: 8 },
        image: { dataUrl: '/offscreen.svg', alt: '' },
    }, {
        id: 4, title: 'Hidden tile', content: '', w: 1, h: 1, color: 'text-zinc-400', hidden: true,
    }],
    appearance: { title: '', subtitle: '', backgroundDimming: 0, tileOpacity: 100 },
    tileMaterial: {
        tileFinish: 'glass', tileColorSource: 'background', tileColor: '#00098a',
        glassOpacity: 44, glassBlur: 2, glassShine: 67, autoTextContrast: true,
    },
    backgrounds: [{ assetId: 'test-asset', alt: '' }],
};

test('saved tile geometry appears while the first visible artwork loads', async t => {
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
        const mobile = width === 390;
        const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: mobile, hasTouch: mobile });
        if (mobile) await page.clock.install();
        const failures = [];
        page.on('pageerror', error => failures.push(error));
        await page.route('**/api/visitors', route => route.fulfill({ status: 204 }));
        const layout = Promise.withResolvers();
        const wallpaper = Promise.withResolvers();
        const contrast = Promise.withResolvers();
        const photo = Promise.withResolvers();
        const script = Promise.withResolvers();
        const wallpaperStarted = Promise.withResolvers();
        let wallpaperRequests = 0;
        await page.route('**/dashboard.js?*', async route => { await script.promise; await route.continue(); });
        await page.route('**/tile-contrast.js?*', async route => { await contrast.promise; await route.continue(); });
        await page.route('**/api/layout', async route => { await layout.promise; await route.fulfill({ json: saved }); });
        await page.route('**/api/layout?background=*', async route => {
            wallpaperRequests++;
            wallpaperStarted.resolve();
            await wallpaper.promise;
            await route.fulfill({ contentType: 'image/svg+xml', body: redWallpaper });
        });
        await page.route('**/offscreen.svg', () => {});
        await page.route('**/tile-photo.svg', async route => {
            await photo.promise;
            await route.fulfill({ contentType: 'image/svg+xml', body: redWallpaper });
        });
        await page.addInitScript(() => {
            window.firstVisible = new Promise(resolve => {
                function examine() {
                    const tile = document.querySelector('#grid > .tile');
                    if (!tile || getComputedStyle(tile.querySelector('h2')).visibility !== 'visible') {
                        requestAnimationFrame(examine);
                        return;
                    }
                    const wallpaper = document.querySelector('#wallpaper > img');
                    resolve({
                        tint: getComputedStyle(tile).getPropertyValue('--tile-tint').trim(),
                        background: wallpaper?.currentSrc ?? null,
                        wallpaperVisible: wallpaper && getComputedStyle(wallpaper).visibility === 'visible',
                        title: window.document.title,
                        textColor: getComputedStyle(tile.querySelector('h2')).color,
                        photoWidth: tile.querySelector('img').naturalWidth,
                        finish: document.querySelector('#grid').dataset.tileFinish,
                    });
                }
                requestAnimationFrame(examine);
            });
        });
        await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'commit' });
        const tiles = page.locator('#grid > .tile');
        const tile = tiles.first();
        layout.resolve();
        await wallpaperStarted.promise; // Wallpaper starts before the main script can run.
        assert.equal(await tiles.count(), 0);
        script.resolve();
        await tile.waitFor({ state: 'visible' });
        assert.equal(await tiles.count(), 3);
        assert.equal(await tile.locator('h2').isVisible(), false);
        const geometry = () => tiles.evaluateAll(cards => cards.map(card => card.getBoundingClientRect().toJSON()));
        const skeleton = await geometry();
        contrast.resolve();
        assert.equal(await page.locator('#pageHeader').isVisible(), false);
        assert.equal(await page.locator('#wallpaper').isVisible(), false);
        if (mobile) {
            // A slow wallpaper used to time out, permanently revealing the blue fallback.
            photo.resolve();
            await page.clock.fastForward(6200);
            assert.equal(await tile.locator('h2').isVisible(), false, 'a pending wallpaper must keep the skeleton visible');
            assert.equal(await tile.evaluate(card => getComputedStyle(card).backgroundColor), 'rgb(22, 22, 22)');
        }
        wallpaper.resolve();
        if (!mobile) {
            await page.locator('#wallpaper img').waitFor({ state: 'attached' });
            assert.equal(await page.locator('#wallpaper').isVisible(), false);
            assert.equal(await tile.locator('h2').isVisible(), false);
            assert.equal(await tile.evaluate(card => getComputedStyle(card).backgroundColor), 'rgb(22, 22, 22)');
        }
        photo.resolve();
        const first = await page.evaluate(() => window.firstVisible);
        assert.deepEqual(await geometry(), skeleton);
        assert.equal(await tiles.last().locator('img').evaluate(image => image.loading), 'lazy');
        assert.equal(await page.locator('#grid').getAttribute('aria-busy'), null);
        assert.equal(first.finish, 'glass');
        assert.match(first.tint, /^85 \d+ \d+$/);
        assert.notEqual(first.tint, manualTint);
        assert.match(first.background, /background=test-asset/);
        assert.equal(first.wallpaperVisible, true);
        assert.equal(first.textColor, 'rgb(255, 255, 255)');
        assert.equal(first.photoWidth, 80);
        assert.equal(first.title, 'Cyrus L Coulter');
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
        assert.equal(wallpaperRequests, 1, 'display reuses the wallpaper requested at startup');

        if (mobile) {
            const latePhoto = Promise.withResolvers();
            await page.unroute('**/tile-photo.svg');
            await page.route('**/tile-photo.svg', async route => {
                await latePhoto.promise;
                await route.fulfill({ contentType: 'image/svg+xml', body: redWallpaper });
            });
            await page.reload({ waitUntil: 'domcontentloaded' });
            await page.locator('#wallpaper img').waitFor({ state: 'visible' });
            assert.equal(await tile.locator('h2').isVisible(), false);
            latePhoto.resolve();
            await tile.locator('h2').waitFor({ state: 'visible' });
        }

        await page.unroute('**/api/layout?background=*');
        await page.route('**/api/layout?background=*', route => route.fulfill({ status: 404 }));
        await page.reload({ waitUntil: 'domcontentloaded' });
        const fallback = await page.evaluate(() => window.firstVisible);
        assert.equal(fallback.tint, '22 22 22');
        assert.equal(fallback.background, null);
        await page.getByText('The background could not be loaded. Refresh to retry.').waitFor();
        assert.equal(await page.locator('#pageHeader').isVisible(), false);

        await page.unroute('**/api/layout');
        await page.route('**/api/layout', route => route.fulfill({ status: 503, json: { error: 'Test outage' } }));
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.getByText('The saved layout could not be loaded. Refresh to try again.').waitFor();
        await page.waitForFunction(() => !document.documentElement.hasAttribute('data-layout-loading'));
        assert.equal(await tiles.count(), 0);
        assert.equal(await page.locator('#pageHeader').isVisible(), false);
        assert.deepEqual(failures, []);
        await page.close();
    }
});
