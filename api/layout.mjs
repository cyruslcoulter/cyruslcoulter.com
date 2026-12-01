import { createHash, timingSafeEqual } from 'node:crypto';

const maxLayoutBytes = 2 * 1024 * 1024;
const maxImageDataLength = 96 * 1024;
const maxBackgroundDataLength = 192 * 1024;
const allowedColors = new Set([
    'text-emerald-400', 'text-blue-400', 'text-orange-400', 'text-zinc-400',
]);
const compareAndSave = `
    local current = redis.call('GET', KEYS[1])
    local revision = current and cjson.decode(current).revision or ''
    if revision == ARGV[2] then return 1 end
    if revision ~= ARGV[1] then return 0 end
    redis.call('SET', KEYS[1], ARGV[3])
    return 1
`;

function reply(data, status = 200) {
    return Response.json(data, {
        status,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
}

function hash(value) {
    return createHash('sha256').update(value).digest();
}

function verifyOwner(request) {
    const password = process.env.LAYOUT_ADMIN_PASSWORD;
    if (!password || !/^[\x21-\x7e]{32,256}$/.test(password)) {
        return reply({ error: 'Publishing is unavailable. Check the server settings.' }, 503);
    }

    const authorization = request.headers.get('Authorization') || '';
    if (!timingSafeEqual(hash(authorization), hash(`Bearer ${password}`))) {
        return reply({ error: 'The publishing password was not accepted.' }, 401);
    }
}

function redisKey() {
    return `dashboard:layout:v1:${process.env.VERCEL_ENV || 'development'}`;
}

async function redis(command) {
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
    if (!url || !token) throw new Error('Redis is not configured');

    const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
        cache: 'no-store',
    });
    const data = await response.json();
    if (!response.ok || data.error || !Object.hasOwn(data, 'result')) {
        throw new Error('Redis request failed');
    }
    return data.result;
}

function isLayoutImage(image, maxLength) {
    if (
        !image || typeof image.dataUrl !== 'string' || image.dataUrl.length > maxLength ||
        typeof image.alt !== 'string' || image.alt.length > 160
    ) return false;

    const match = /^data:image\/(webp|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image.dataUrl);
    if (!match || match[2].length % 4 !== 0) return false;

    const bytes = Buffer.from(match[2], 'base64');
    return match[1] === 'webp'
        ? bytes.length > 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        : bytes.length > 24 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
}

function normalizeImages(images, maxCount, maxLength) {
    if (
        !Array.isArray(images) || images.length > maxCount ||
        !images.every(image => isLayoutImage(image, maxLength))
    ) return null;

    return images.map(({ dataUrl, alt }) => ({ dataUrl, alt }));
}

function normalizeTiles(tiles) {
    if (!Array.isArray(tiles)) return null;
    const ids = new Set();
    const normalized = [];
    for (const tile of tiles) {
        if (!tile || typeof tile !== 'object') return null;
        const { id, title, content, w, h, color, image, gallery } = tile;
        if (
            !Number.isSafeInteger(id) || id < 1 || ids.has(id) ||
            typeof title !== 'string' || typeof content !== 'string' ||
            !Number.isSafeInteger(w) || w < 1 || !Number.isSafeInteger(h) || h < 1 ||
            !allowedColors.has(color) || (image !== undefined && !isLayoutImage(image, maxImageDataLength))
        ) return null;

        ids.add(id);
        const entry = { id, title, content, w, h, color };
        if (image) entry.image = { dataUrl: image.dataUrl, alt: image.alt };
        if (gallery !== undefined) {
            if (!gallery || !['manual', 'auto'].includes(gallery.mode)) return null;
            const photos = normalizeImages(gallery.photos, 8, maxImageDataLength);
            if (!photos?.length) return null;
            entry.gallery = { mode: gallery.mode, photos };
            delete entry.image;
        }
        normalized.push(entry);
    }
    return normalized;
}

export async function GET() {
    try {
        const saved = await redis(['GET', redisKey()]);
        return reply(saved === null ? { tiles: null, backgrounds: [], revision: null } : JSON.parse(saved));
    } catch {
        return reply({ error: 'The shared layout is temporarily unavailable.' }, 503);
    }
}

export async function POST(request) {
    return verifyOwner(request) || await GET();
}

export async function PUT(request) {
    const denied = verifyOwner(request);
    if (denied) return denied;

    let edit;
    try {
        const body = await request.text();
        if (Buffer.byteLength(body) > maxLayoutBytes) {
            return reply({ error: 'The layout is too large. Remove an image or shorten the tile text.' }, 413);
        }
        edit = JSON.parse(body);
    } catch {
        return reply({ error: 'The layout could not be read.' }, 400);
    }

    const tiles = normalizeTiles(edit?.tiles);
    const expected = edit?.revision;
    if (!tiles || !(expected === null || (typeof expected === 'string' && /^[a-f0-9]{64}$/.test(expected)))) {
        return reply({ error: 'The layout contains an invalid tile or revision.' }, 400);
    }

    const submittedBackgrounds = edit.backgrounds === undefined
        ? undefined
        : normalizeImages(edit.backgrounds, 4, maxBackgroundDataLength);
    if (submittedBackgrounds === null) {
        return reply({ error: 'The background contains an invalid image.' }, 400);
    }

    try {
        let backgrounds = submittedBackgrounds;
        if (backgrounds === undefined) {
            // Keep backgrounds when an older editor submits only tiles.
            const previous = expected === null ? null : await redis(['GET', redisKey()]);
            backgrounds = previous === null ? [] : JSON.parse(previous).backgrounds ?? [];
        }

        // Include the previous revision so retries cannot overwrite a newer edit.
        const revision = hash(JSON.stringify([expected, tiles, backgrounds])).toString('hex');
        const next = { tiles, backgrounds, revision };
        const saved = await redis(['EVAL', compareAndSave, 1, redisKey(), expected ?? '', revision, JSON.stringify(next)]);
        return saved === 1
            ? reply(next)
            : reply({ error: 'The shared layout changed while you were editing. Your draft is still here. Revert and reopen the editor to load the newer layout.' }, 409);
    } catch {
        return reply({ error: 'The server could not confirm the save. Your draft is still here. Try Finish & Save again.' }, 503);
    }
}
