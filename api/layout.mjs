import { createHash } from 'node:crypto';
import { normalizeInstagramPost } from './instagram.mjs';
import { authorized, ownerPassword, redis } from '../lib/owner-storage.mjs';
import { defaultSearchAppearance, normalizeSearchAppearance } from '../lib/search-appearance.mjs';

const maxLayoutBytes = 2 * 1024 * 1024;
const maxImageDataLength = 96 * 1024;
const maxBackgroundDataLength = 192 * 1024;
const maxBackgroundBytes = 3 * 1024 * 1024;
const stagingSeconds = 86400;
const assetIdPattern = /^[a-f0-9]{64}$/;
const defaultAppearance = {
    title: 'Cyrus L Coulter',
    subtitle: 'Personal Dashboard',
    tileOpacity: 100,
    backgroundDimming: 72,
};
const allowedColors = new Set([
    'text-emerald-400', 'text-blue-400', 'text-orange-400', 'text-zinc-400',
]);
const compareAndSave = `
    local current = redis.call('GET', KEYS[1])
    local previous = current and cjson.decode(current) or {}
    local revision = previous.revision or ''
    if revision == ARGV[2] then return 1 end
    if revision ~= ARGV[1] then return 0 end

    local kept = {}
    for i = 2, #KEYS do
        if redis.call('EXISTS', KEYS[i]) == 0 then return -1 end
        kept[KEYS[i]] = true
    end
    for i = 2, #KEYS do
        redis.call('PERSIST', KEYS[i])
    end
    redis.call('SET', KEYS[1], ARGV[3])
    for _, image in ipairs(previous.backgrounds or {}) do
        if image.assetId then
            local key = ARGV[4] .. image.assetId
            if not kept[key] then redis.call('EXPIRE', key, tonumber(ARGV[5])) end
        end
    end
    return 1
`;
const readPublishedAsset = `
    if redis.call('TTL', KEYS[1]) ~= -1 then return false end
    return redis.call('GET', KEYS[1])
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
    const password = ownerPassword();
    if (!password) {
        return reply({ error: 'Publishing is unavailable. Check the server settings.' }, 503);
    }

    if (!authorized(request, password)) {
        return reply({ error: 'The publishing password was not accepted.' }, 401);
    }
}

function redisKey() {
    return `dashboard:layout:v1:${process.env.VERCEL_ENV || 'development'}`;
}

function backgroundPrefix() {
    return `${redisKey()}:background:`;
}

function backgroundKey(id) {
    return backgroundPrefix() + id;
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

function normalizeBackgrounds(backgrounds) {
    if (!Array.isArray(backgrounds) || backgrounds.length > 4) return null;
    const normalized = [];
    for (const image of backgrounds) {
        if (
            image && typeof image.assetId === 'string' && assetIdPattern.test(image.assetId) &&
            typeof image.alt === 'string' && image.alt.length <= 160
        ) {
            normalized.push({ assetId: image.assetId, alt: image.alt });
        } else if (isLayoutImage(image, maxBackgroundDataLength)) {
            normalized.push({ dataUrl: image.dataUrl, alt: image.alt });
        } else {
            return null;
        }
    }
    return normalized;
}

const cursorPattern = /^(?:original|(?:trail|shades|beats|alpine|royal|pixel)-(?:timber|ice|moss|dusk|berry|slate)|camera|pad|planet|coffee|race|cube|peak|pine|lunar|record|bolt|gem)$/;

function normalizeAppearance(appearance) {
    if (!appearance || typeof appearance !== 'object') return null;
    const { title, subtitle, tileOpacity, backgroundDimming, mooseCursor, cursorStyle, showHeaderFields } = appearance;
    const { design, designMode, designBackground } = appearance;
    if (
        (design !== undefined && !['classic', 'nothing'].includes(design)) ||
        (designMode !== undefined && !['dark', 'light'].includes(designMode)) ||
        (designBackground !== undefined && !['dots', 'wallpaper'].includes(designBackground))
    ) return null;
    if (
        typeof title !== 'string' || title.length > 100 ||
        typeof subtitle !== 'string' || subtitle.length > 160 ||
        (showHeaderFields !== undefined && typeof showHeaderFields !== 'boolean') ||
        (mooseCursor !== undefined && typeof mooseCursor !== 'boolean') ||
        (cursorStyle !== undefined && (typeof cursorStyle !== 'string' || !cursorPattern.test(cursorStyle))) ||
        ![tileOpacity, backgroundDimming].every(value => Number.isInteger(value) && value >= 0 && value <= 100)
    ) return null;
    const normalized = { title, subtitle, tileOpacity, backgroundDimming };
    if (mooseCursor !== undefined) normalized.mooseCursor = mooseCursor;
    if (cursorStyle !== undefined) normalized.cursorStyle = cursorStyle;
    if (showHeaderFields !== undefined) normalized.showHeaderFields = showHeaderFields;
    for (const [name, value] of Object.entries({ design, designMode, designBackground })) {
        if (value !== undefined) normalized[name] = value;
    }
    return normalized;
}

function normalizeTileMaterial(appearance) {
    const { tileFinish, tileColorSource, tileColor, glassOpacity, glassBlur, glassShine, autoTextContrast } = appearance;
    const { glassRefraction, glassMotion } = appearance;
    if ([tileFinish, tileColorSource, tileColor, glassOpacity, glassBlur, glassShine, autoTextContrast, glassRefraction, glassMotion].every(value => value === undefined)) {
        return undefined;
    }
    if (
        !['solid', 'glass'].includes(tileFinish) ||
        !['manual', 'background'].includes(tileColorSource) ||
        (autoTextContrast !== undefined && typeof autoTextContrast !== 'boolean') ||
        typeof tileColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(tileColor) ||
        ![glassOpacity, glassShine].every(value => Number.isInteger(value) && value >= 0 && value <= 100) ||
        !Number.isInteger(glassBlur) || glassBlur < 0 || glassBlur > 32
    ) return null;
    const material = { tileFinish, tileColorSource, tileColor: tileColor.toLowerCase(), glassOpacity, glassBlur, glassShine };
    if (autoTextContrast !== undefined) material.autoTextContrast = autoTextContrast;
    for (const [name, value] of Object.entries({ glassRefraction, glassMotion })) {
        if (value === undefined) continue;
        if (!Number.isInteger(value) || value < 0 || value > 100) return null;
        material[name] = value;
    }
    return material;
}

const tileFontOptions = new Set(['inter', 'dm-sans', 'playfair-display', 'ibm-plex-mono']);

function normalizeTileTextStyle(style) {
    if (!style || typeof style !== 'object' || Array.isArray(style)) return null;

    const normalized = {};
    for (const key of ['titleFont', 'bodyFont']) {
        if (style[key] === undefined) continue;
        if (!tileFontOptions.has(style[key])) return null;
        normalized[key] = style[key];
    }
    for (const key of ['titleColor', 'bodyColor', 'linkColor']) {
        if (style[key] === undefined) continue;
        if (typeof style[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(style[key])) return null;
        normalized[key] = style[key].toLowerCase();
    }
    for (const key of ['titleSize', 'bodySize']) {
        const size = style[key];
        if (size === undefined) continue;
        if (!Number.isInteger(size) || size < 10 || size > 48) return null;
        normalized[key] = size;
    }
    return normalized;
}

function normalizeTiles(tiles) {
    if (!Array.isArray(tiles)) return null;
    const ids = new Set();
    const normalized = [];
    for (const tile of tiles) {
        if (!tile || typeof tile !== 'object') return null;
        const { id, title, content, w, h, color, image, gallery, position, hidden } = tile;
        if (
            !Number.isSafeInteger(id) || id < 1 || ids.has(id) ||
            typeof title !== 'string' || typeof content !== 'string' ||
            (hidden !== undefined && typeof hidden !== 'boolean') ||
            !Number.isSafeInteger(w) || w < 1 || !Number.isSafeInteger(h) || h < 1 ||
            !allowedColors.has(color) || (image !== undefined && !isLayoutImage(image, maxImageDataLength))
        ) return null;

        ids.add(id);
        const entry = { id, title, content, w, h, color };
        if (tile.mobile !== undefined) {
            const { order, width, rows } = tile.mobile ?? {};
            if (!Number.isSafeInteger(order) || order < 0 || ![1, 2].includes(width) ||
                !Number.isInteger(rows) || rows < 1 || rows > 10000) return null;
            entry.mobile = { order, width, rows };
        }
        if (hidden) entry.hidden = true;
        if (tile.instagram !== undefined) {
            if (!tile.instagram || typeof tile.instagram !== 'object' || Array.isArray(tile.instagram)) return null;
            const post = tile.instagram.post;
            if (post === undefined) entry.instagram = {};
            else {
                const url = normalizeInstagramPost(post);
                if (!url) return null;
                entry.instagram = { post: url };
            }
        }
        if (position !== undefined) {
            const { column, row } = position ?? {};
            if (![column, row].every(value => Number.isInteger(value) && value >= 1 && value <= 10000)) {
                return null;
            }
            entry.position = { column, row };
            if (position.columns !== undefined) {
                const { columns } = position;
                if (!Number.isInteger(columns) || columns < 9 || columns > 10000 ||
                    columns % 2 === 0 || column + Math.min(w, columns) - 1 > columns) return null;
                entry.position.columns = columns;
            }
        }
        if (tile.textStyle !== undefined) {
            const textStyle = normalizeTileTextStyle(tile.textStyle);
            if (!textStyle) return null;
            if (Object.keys(textStyle).length) entry.textStyle = textStyle;
        }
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

async function serveBackground(id) {
    if (!assetIdPattern.test(id)) return reply({ error: 'Image not found.' }, 404);

    const stored = await redis(['EVAL', readPublishedAsset, 1, backgroundKey(id)]);
    if (!stored) return reply({ error: 'Image not found.' }, 404);
    const divider = stored.indexOf(',');
    return new Response(Buffer.from(stored.slice(divider + 1), 'base64'), {
        headers: {
            'Content-Type': stored.slice(0, divider),
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

async function stageBackground(request) {
    const mime = request.headers.get('Content-Type');
    if (mime !== 'image/webp' && mime !== 'image/jpeg') {
        return reply({ error: 'Choose a supported background image.' }, 400);
    }

    const bytes = Buffer.from(await request.arrayBuffer());
    if (bytes.length > maxBackgroundBytes) {
        return reply({ error: 'The background image exceeds 3 MB after compression.' }, 413);
    }
    const valid = mime === 'image/webp'
        ? bytes.length > 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        : bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (!valid) return reply({ error: 'The background image could not be read.' }, 400);

    const assetId = hash(bytes).toString('hex');
    await redis(['SET', backgroundKey(assetId), `${mime},${bytes.toString('base64')}`, 'EX', stagingSeconds, 'NX']);
    return reply({ assetId });
}

export async function loadLayout(owner = false) {
    const saved = await redis(['GET', redisKey()]);
    const layout = saved === null ? { tiles: null, backgrounds: [], revision: null } : JSON.parse(saved);
    if (!owner && layout.tiles) layout.tiles = layout.tiles.filter(tile => !tile.hidden);
    return layout;
}

async function readLayout(owner = false) {
    try {
        return reply(await loadLayout(owner));
    } catch {
        return reply({ error: 'The shared layout is temporarily unavailable.' }, 503);
    }
}

export async function GET(request) {
    const asset = request && new URL(request.url).searchParams.get('background');
    if (asset === null || asset === undefined) return readLayout();
    try {
        return await serveBackground(asset);
    } catch {
        return reply({ error: 'The shared layout is temporarily unavailable.' }, 503);
    }
}

export async function POST(request) {
    const denied = verifyOwner(request);
    if (denied) return denied;
    if (new URL(request.url).searchParams.get('upload') !== 'background') return readLayout(true);

    try {
        return await stageBackground(request);
    } catch {
        return reply({ error: 'The background could not be uploaded. Try Finish & Save again.' }, 503);
    }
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

    const submittedBackgrounds = edit.backgrounds === undefined ? undefined : normalizeBackgrounds(edit.backgrounds);
    const submittedAppearance = edit.appearance === undefined ? undefined : normalizeAppearance(edit.appearance);
    if (submittedBackgrounds === null || submittedAppearance === null) {
        return reply({ error: 'The background or appearance settings could not be saved.' }, 400);
    }
    const submittedMaterial = submittedAppearance && normalizeTileMaterial(edit.appearance);
    if (submittedMaterial === null) return reply({ error: 'The tile finish settings could not be saved.' }, 400);

    const submittedSearch = edit.searchAppearance === undefined ? undefined : normalizeSearchAppearance(edit.searchAppearance);
    if (submittedSearch === null) return reply({ error: 'The search title or description could not be saved.' }, 400);

    try {
        const missingSettings = [
            submittedBackgrounds, submittedAppearance?.mooseCursor, submittedAppearance?.cursorStyle, submittedMaterial?.autoTextContrast,
            submittedMaterial?.glassRefraction, submittedMaterial?.glassMotion, submittedSearch,
            submittedAppearance?.showHeaderFields,
        ].includes(undefined);
        const record = missingSettings && expected !== null ? await redis(['GET', redisKey()]) : null;
        const previous = record === null ? {} : JSON.parse(record);
        const backgrounds = submittedBackgrounds ?? previous.backgrounds ?? [];
        const appearance = { ...defaultAppearance, ...previous.appearance, ...submittedAppearance };
        const tileMaterial = submittedMaterial
            ? { ...previous.tileMaterial, ...submittedMaterial }
            : previous.tileMaterial;
        const keys = [redisKey(), ...new Set(backgrounds.filter(image => image.assetId).map(image => backgroundKey(image.assetId)))];

        const searchAppearance = submittedSearch ?? previous.searchAppearance ?? defaultSearchAppearance;
        const revisionFields = [expected, tiles, backgrounds, appearance, searchAppearance];
        if (tileMaterial) revisionFields.push(tileMaterial);
        const revision = hash(JSON.stringify(revisionFields)).toString('hex');
        const next = { tiles, backgrounds, appearance, searchAppearance, revision };
        if (tileMaterial) next.tileMaterial = tileMaterial;
        const saved = await redis([
            'EVAL', compareAndSave, keys.length, ...keys,
            expected ?? '', revision, JSON.stringify(next), backgroundPrefix(), stagingSeconds,
        ]);
        if (saved === -1) {
            return reply({ error: 'A background upload expired. Open Background and add the image again.' }, 409);
        }
        return saved === 1
            ? reply(next)
            : reply({ error: 'The shared layout changed while you were editing. Your draft is still here. Revert and reopen the editor to load the newer layout.' }, 409);
    } catch {
        return reply({ error: 'The server could not confirm the save. Your draft is still here. Try Finish & Save again.' }, 503);
    }
}
