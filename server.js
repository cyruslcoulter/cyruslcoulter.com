import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import * as homeApi from './api/home.mjs';
import * as instagramApi from './api/instagram.mjs';
import * as layoutApi from './api/layout.mjs';
import * as messagesApi from './api/messages.mjs';
import * as officeApi from './api/office.mjs';
import * as visitorsApi from './api/visitors.mjs';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const rootDir = resolve(import.meta.dirname);

const publicFiles = new Set([
    'confetti.js',
    'dashboard.css',
    'dashboard.js',
    'editor.css',
    'editor.js',
    'cursors.js',
    'liquid-glass.js',
    'tile-contrast.js',
    'moose-cursor.png',
    'privacy.html',
    'visit.js',
    'visitor-analytics.css',
    'visitor-analytics.js',
    'visitor-messages.css',
    'visitor-messages.js',
]);

const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.wasm': 'application/wasm',
    '.ktx2': 'image/ktx2',
    '.glb': 'model/gltf-binary',
    '.bin': 'application/octet-stream',
    '.txt': 'text/plain; charset=utf-8',
};

// Reuse the exact route list from vercel.json so game/office files stay behind api/office.mjs.
const vercelConfig = JSON.parse(readFileSync(join(rootDir, 'vercel.json'), 'utf8'));
const officeGameRoutes = vercelConfig.routes
    .filter(route => typeof route.dest === 'string' && route.dest === '/api/office?path=$1')
    .map(route => new RegExp(`^${route.src}$`));

const apiHandlers = {
    '/api/home': homeApi,
    '/api/instagram': instagramApi,
    '/api/layout': layoutApi,
    '/api/messages': messagesApi,
    '/api/office': officeApi,
    '/api/visitors': visitorsApi,
};

function firstHeader(value) {
    const raw = Array.isArray(value) ? value[0] : value;
    return raw ? raw.split(',')[0].trim() : '';
}

function buildRequestUrl(req, overridePath) {
    const proto = firstHeader(req.headers['x-forwarded-proto']) || 'http';
    const host = firstHeader(req.headers['x-forwarded-host']) || firstHeader(req.headers.host) || `localhost:${PORT}`;
    return new URL(overridePath ?? req.url ?? '/', `${proto}://${host}`);
}

function readRawBody(req, maxBytes = 4 * 1024 * 1024) {
    return new Promise((resolveBody, rejectBody) => {
        const chunks = [];
        let total = 0;
        req.on('data', chunk => {
            total += chunk.length;
            if (total > maxBytes) {
                rejectBody(Object.assign(new Error('Payload too large'), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolveBody(Buffer.concat(chunks)));
        req.on('error', rejectBody);
    });
}

async function toWebRequest(req, overridePath) {
    const url = buildRequestUrl(req, overridePath);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
            for (const item of value) headers.append(name, item);
        } else {
            headers.set(name, value);
        }
    }

    const method = (req.method || 'GET').toUpperCase();
    const init = { method, headers };
    if (method !== 'GET' && method !== 'HEAD') {
        const body = await readRawBody(req);
        if (body.length > 0) init.body = body;
    }
    return new Request(url, init);
}

async function sendWebResponse(res, webResponse, method) {
    const setCookies = typeof webResponse.headers.getSetCookie === 'function'
        ? webResponse.headers.getSetCookie()
        : [];
    const headerEntries = {};
    for (const [name, value] of webResponse.headers.entries()) {
        if (name.toLowerCase() === 'set-cookie') continue;
        headerEntries[name] = value;
    }
    if (setCookies.length > 0) {
        headerEntries['set-cookie'] = setCookies;
    }

    res.writeHead(webResponse.status, headerEntries);
    if (method === 'HEAD' || webResponse.status === 204 || webResponse.status === 304) {
        res.end();
        return;
    }
    const buffer = Buffer.from(await webResponse.arrayBuffer());
    res.end(buffer);
}

function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body);
}

function sendText(res, status, text) {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(text);
}

async function invokeHandler(req, res, module, overridePath) {
    const method = (req.method || 'GET').toUpperCase();
    const handler = module[method];
    if (typeof handler !== 'function') {
        sendJson(res, 405, { error: 'Method not allowed.' });
        return;
    }
    try {
        const request = await toWebRequest(req, overridePath);
        const response = await handler(request);
        await sendWebResponse(res, response, method);
    } catch (error) {
        if (error?.status === 413) {
            sendJson(res, 413, { error: 'Request body is too large.' });
            return;
        }
        console.error('[server]', method, req.url, error);
        if (!res.headersSent) {
            sendJson(res, 500, { error: 'Internal server error.' });
        }
    }
}

const server = createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const parsedUrl = buildRequestUrl(req);
    const pathname = parsedUrl.pathname;

    // API endpoints
    if (Object.hasOwn(apiHandlers, pathname)) {
        await invokeHandler(req, res, apiHandlers[pathname]);
        return;
    }

    // Homepage & /index.html redirect
    if ((method === 'GET' || method === 'HEAD') && pathname === '/index.html') {
        res.writeHead(308, { location: '/' });
        res.end();
        return;
    }
    if ((method === 'GET' || method === 'HEAD') && pathname === '/') {
        await invokeHandler(req, res, homeApi);
        return;
    }

    // Office entry & assets (owner-gated by api/office.mjs)
    if (pathname === '/office.html' || pathname === '/office' || pathname === '/office/') {
        await invokeHandler(req, res, officeApi, '/api/office?path=office.html');
        return;
    }
    const officeMatch = /^\/office\/(.*)$/.exec(pathname);
    if (officeMatch) {
        const target = `office/${officeMatch[1]}`;
        await invokeHandler(req, res, officeApi, `/api/office?path=${encodeURIComponent(target)}`);
        return;
    }

    // Arcade & Solstice entry routes
    const appMatch = /^\/(arcade|solstice)\/?$/.exec(pathname);
    if (appMatch) {
        await invokeHandler(req, res, officeApi, `/api/office?path=${encodeURIComponent(appMatch[1] + '.html')}`);
        return;
    }

    // Game & Solstice runtime assets (owner-gated by api/office.mjs)
    for (const pattern of officeGameRoutes) {
        const match = pattern.exec(pathname);
        if (match) {
            await invokeHandler(req, res, officeApi, `/api/office?path=${encodeURIComponent(match[1])}`);
            return;
        }
    }

    // Public root static files explicitly used by the dashboard & privacy page
    const bareName = pathname.startsWith('/') ? pathname.slice(1) : pathname;
    if ((method === 'GET' || method === 'HEAD') && publicFiles.has(bareName)) {
        try {
            const filePath = join(rootDir, bareName);
            const data = await readFile(filePath);
            const type = mimeTypes[extname(bareName)] || 'application/octet-stream';
            res.writeHead(200, {
                'content-type': type,
                'content-length': data.byteLength,
                'cache-control': 'public, max-age=0',
            });
            res.end(method === 'HEAD' ? undefined : data);
        } catch {
            sendText(res, 404, 'Not found');
        }
        return;
    }

    sendText(res, 404, 'Not found');
});

server.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
});
