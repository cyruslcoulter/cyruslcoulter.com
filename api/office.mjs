import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { authorized, ownerPassword } from '../lib/owner-storage.mjs';

// Access handler for the office (public) and games (owner-only while in development).
// Every URL is routed here (see vercel.json) ahead of the static files so office
// sources/tools/docs stay private and game files stay behind the owner session cookie.

const root = new URL('../', import.meta.url);
const sessionSeconds = 12 * 3600;
const cookieName = 'office_session';
const types = {
    wasm:'application/wasm',ktx2:'image/ktx2',
    svg: 'image/svg+xml', bin: 'application/octet-stream',
    html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
    json: 'application/json; charset=utf-8', webp: 'image/webp', glb: 'model/gltf-binary', txt: 'text/plain; charset=utf-8',
};
// Only shipped runtime files are served; sources, tools and docs stay private.
const servable = /^(office\.html|office\/office\.css|office\/build\/[\w.-]+|office\/assets\/(textures|models)\/[\w.-]+)$/;

const games = new Set(
    [
        'arcade-art.js',
        'arcade.css',
        'arcade.js',
        'armory-audio.js',
        'armory-effects.js',
        'armory-render.js',
        'armory-settings.js',
        'armory.bin',
        'armory.js',
        'armory.webp',
        'arms-basecolor.webp',
        'arms-normal.webp',
        'bazaar.webp',
        'bot-combat.js',
        'bot-goals.js',
        'bot-navigation.js',
        'bot-senses.js',
        'bots.js',
        'couriers.webp',
        'deathmatch.css',
        'deathmatch.js',
        'districts.js',
        'facades.webp',
        'fresco.js',
        'ground-gear.js',
        'impact-surfaces.js',
        'limestone-normal.webp',
        'limestone.webp',
        'market-art.js',
        'market-light.js',
        'market-physics.js',
        'market-props.bin',
        'market-props.js',
        'market-renderer.js',
        'match-ui.js',
        'metal-color.webp',
        'metal-normalgl.webp',
        'metal-roughness.webp',
        'models.js',
        'panorama.webp',
        'patina-normal.webp',
        'patina.webp',
        'paving.webp',
        'powder.webp',
        'relics.webp',
        'rig-bloom.bin',
        'rig-cicada.bin',
        'rig-eclipse.bin',
        'rig-engine.js',
        'rig-finch.bin',
        'rig-firefly.bin',
        'rig-gale.bin',
        'rig-kestrel.bin',
        'rig-loader.bin',
        'rig-needle.bin',
        'rig-ox.bin',
        'rig-sights.bin',
        'rig-sundial.bin',
        'rig-vesper.bin',
        'sett-normal.webp',
        'sett.webp',
        'solstice-controls.js',
        'solstice.css',
        'solstice.js',
        'solstice.svg',
        'sound-cues.js',
        'spawn-points.js',
        'squads.js',
        'sunmarket.js',
        'sunset.webp',
        'timber-normal.webp',
        'timber.webp',
        'tinyqueue.js',
        'weapon-audio.bin',
        'weapon-rigs.js',
        'weapons.js',
        'world-weapons.js',
        'arcade.html',
        'solstice.html'
    ]
);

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

function gatePage(status, game = false) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Office</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0c0d;color:#ecebe8;font:15px/1.5 Inter,system-ui,sans-serif}
p{margin:0 0 1.2rem;color:#c9c6c0}a{color:#0c0c0d;background:#ecebe8;padding:.7rem 1.25rem;text-decoration:none;font-size:.82rem}</style></head>
<body><main><p>The ${game ? 'arcade' : 'office'} is private while it is in development.</p>
<p>If you were just using it, your owner session has ended. Unlock Edit Layout on the site to open it again.</p><a href="/">Back to site</a></main></body></html>`;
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
    if (path.includes('..') || (!servable.test(path) && !games.has(path))) return new Response(null, { status: 404 });
    const isPublicOffice = servable.test(path);
    if (!isPublicOffice && !validSession(request, ownerPassword())) {
        return path.endsWith('.html') || path === 'office/' ? gatePage(403, games.has(path))
            : new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }
    let body;
    try {
        body = await readFile(new URL(path, root));
    } catch {
        return new Response(null, { status: 404 });
    }
    const ext = path.split('.').pop();
    const cacheControl = !isPublicOffice
        ? 'private, no-store'
        : (path === 'office.html' || path === 'office/build/office.js' ? 'public, no-cache' : 'public, max-age=3600');
    const headers = {
        'Content-Type': types[ext] || 'application/octet-stream',
        'Cache-Control': cacheControl,
        'X-Content-Type-Options': 'nosniff',
    };
    if (!isPublicOffice) headers['X-Robots-Tag'] = 'noindex';
    return new Response(body, { headers });
}

export async function HEAD(request) {
    const { status, headers } = await GET(request);
    return new Response(null, { status, headers });
}
