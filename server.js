import { readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import express from 'express';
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

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

function buildRequestUrl(req, overridePath) {
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(',')[0]?.trim() || req.protocol || 'http';
    const hostHeader = req.headers['x-forwarded-host'];
    const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)?.split(',')[0]?.trim() || req.headers.host || `localhost:${PORT}`;
    return new URL(overridePath ?? req.originalUrl, `${proto}://${host}`);
}

async function readRawBody(req, maxBytes = 4 * 1024 * 1024) {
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

    const method = req.method.toUpperCase();
    const init = { method, headers };
    if (method !== 'GET' && method !== 'HEAD') {
        const body = await readRawBody(req);
        if (body.length > 0) init.body = body;
    }
    return new Request(url, init);
}

async function sendWebResponse(res, webResponse, method) {
    res.status(webResponse.status);
    const setCookies = typeof webResponse.headers.getSetCookie === 'function'
        ? webResponse.headers.getSetCookie()
        : [];

    for (const [name, value] of webResponse.headers.entries()) {
        if (name.toLowerCase() === 'set-cookie') continue;
        res.setHeader(name, value);
    }
    if (setCookies.length > 0) {
        res.setHeader('Set-Cookie', setCookies);
    }

    if (method === 'HEAD' || webResponse.status === 204 || webResponse.status === 304) {
        res.end();
        return;
    }
    const buffer = Buffer.from(await webResponse.arrayBuffer());
    res.end(buffer);
}

async function invokeHandler(req, res, module, overridePath) {
    const method = req.method.toUpperCase();
    const handler = module[method];
    if (typeof handler !== 'function') {
        res.status(405).json({ error: 'Method not allowed.' });
        return;
    }
    try {
        const request = await toWebRequest(req, overridePath);
        const response = await handler(request);
        await sendWebResponse(res, response, method);
    } catch (error) {
        if (error?.status === 413) {
            res.status(413).json({ error: 'Request body is too large.' });
            return;
        }
        console.error('[server]', method, req.originalUrl, error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Internal server error.' });
        }
    }
}

app.all(/^\/(api\/(?:home|instagram|layout|messages|office|visitors))$/, (req, res) => {
    const mod = apiHandlers[req.path];
    return invokeHandler(req, res, mod);
});

app.get(['/', '/index.html'], (req, res) => {
    if (req.path === '/index.html') {
        res.redirect(308, '/');
        return;
    }
    return invokeHandler(req, res, homeApi);
});

app.head(['/', '/index.html'], (req, res) => {
    if (req.path === '/index.html') {
        res.redirect(308, '/');
        return;
    }
    return invokeHandler(req, res, homeApi);
});

app.use((req, res) => {
    const pathname = req.path;

    // Office entry & assets (owner-gated by api/office.mjs)
    if (pathname === '/office.html' || pathname === '/office' || pathname === '/office/') {
        return invokeHandler(req, res, officeApi, '/api/office?path=office.html');
    }
    const officeMatch = /^\/office\/(.*)$/.exec(pathname);
    if (officeMatch) {
        const target = `office/${officeMatch[1]}`;
        return invokeHandler(req, res, officeApi, `/api/office?path=${encodeURIComponent(target)}`);
    }

    // Arcade & Solstice entry routes
    const appMatch = /^\/(arcade|solstice)\/?$/.exec(pathname);
    if (appMatch) {
        return invokeHandler(req, res, officeApi, `/api/office?path=${encodeURIComponent(appMatch[1] + '.html')}`);
    }

    // Game & Solstice runtime assets (owner-gated by api/office.mjs)
    for (const pattern of officeGameRoutes) {
        const match = pattern.exec(pathname);
        if (match) {
            return invokeHandler(req, res, officeApi, `/api/office?path=${encodeURIComponent(match[1])}`);
        }
    }

    // Public root static files explicitly used by the dashboard & privacy page
    const bareName = pathname.startsWith('/') ? pathname.slice(1) : pathname;
    if ((req.method === 'GET' || req.method === 'HEAD') && publicFiles.has(bareName)) {
        const filePath = join(rootDir, bareName);
        const type = mimeTypes[extname(bareName)];
        if (type) res.setHeader('Content-Type', type);
        res.sendFile(filePath);
        return;
    }

    res.status(404).type('text/plain').send('Not found');
});

app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
});
