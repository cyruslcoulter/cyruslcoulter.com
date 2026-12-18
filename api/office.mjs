import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { authorized, ownerPassword } from '../lib/owner-storage.mjs';

// Owner-only gate for the interactive office (in development). Every office URL is
// routed here (see vercel.json) ahead of the static files, so neither the page nor
// its engine, models or textures can be fetched without a session cookie. The cookie
// is issued only to a request carrying the layout publishing password.

const root = new URL('../', import.meta.url);
const sessionSeconds = 12 * 3600;
const cookieName = 'office_session';
const types = {
    html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
    json: 'application/json; charset=utf-8', webp: 'image/webp', glb: 'model/gltf-binary', txt: 'text/plain; charset=utf-8',
};
// Only shipped runtime files are served; sources, tools and docs stay private.
const servable = /^(office\.html|office\/office\.css|office\/build\/[\w.-]+|office\/assets\/(textures|models)\/[\w.-]+)$/;

function key(password) {
    return createHash('sha256').update('office-session:' + password).digest();
}

export function sign(password, expires) {
    return expires + '.' + createHmac('sha256', key(password)).update(String(expires)).digest('base64url');
}

export function validSession(request, password, now = Date.now()) {
    if (!password) return false;
    const cookie = request.headers.get('cookie') || '';
    const match = cookie.match(/(?:^|;\s*)office_session=([\w.-]+)/);
    if (!match) return false;
    const [expires] = match[1].split('.');
    if (!/^\d+$/.test(expires) || Number(expires) * 1000 < now) return false;
    const expected = Buffer.from(sign(password, expires));
    const given = Buffer.from(match[1]);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

function gatePage(status) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Office</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0c0d;color:#ecebe8;font:15px/1.5 Inter,system-ui,sans-serif}
p{margin:0 0 1.2rem;color:#c9c6c0}a{color:#0c0c0d;background:#ecebe8;padding:.7rem 1.25rem;text-decoration:none;font-size:.82rem}</style></head>
<body><main><p>The office is private while it is in development.</p><a href="/">Back to site</a></main></body></html>`;
    return new Response(html, { status, headers: { 'Content-Type': types.html, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/** POST with the publishing password issues the session cookie. */
export async function POST(request) {
    const password = ownerPassword();
    if (!password || !authorized(request, password)) {
        return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }
    const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
    return new Response(null, {
        status: 204,
        headers: {
            'Cache-Control': 'no-store',
            'Set-Cookie': `${cookieName}=${sign(password, expires)}; Path=/; Max-Age=${sessionSeconds}; HttpOnly; Secure; SameSite=Strict`,
        },
    });
}

export async function GET(request) {
    const url = new URL(request.url);
    const path = (url.searchParams.get('path') || 'office.html').replace(/^\/+/, '');
    if (!validSession(request, ownerPassword())) return path === 'office.html' || path === 'office/' ? gatePage(403) : new Response(null, { status: 403 });
    if (path.includes('..') || !servable.test(path)) return new Response(null, { status: 404 });
    let body;
    try {
        body = await readFile(new URL(path, root));
    } catch {
        return new Response(null, { status: 404 });
    }
    const ext = path.split('.').pop();
    return new Response(body, {
        headers: {
            'Content-Type': types[ext] || 'application/octet-stream',
            // Private: browsers may cache, shared caches and CDNs may not.
            'Cache-Control': ext === 'html' ? 'private, no-cache' : 'private, max-age=3600',
            'X-Robots-Tag': 'noindex',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

export async function HEAD(request) {
    const { status, headers } = await GET(request);
    return new Response(null, { status, headers });
}
