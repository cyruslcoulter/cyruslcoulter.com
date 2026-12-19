import { createHash, timingSafeEqual } from 'node:crypto';

export function ownerPassword() {
    const password = process.env.LAYOUT_ADMIN_PASSWORD;
    return password && /^[\x21-\x7e]{32,256}$/.test(password) ? password : null;
}

export function authorized(request, password) {
    const digest = value => createHash('sha256').update(value).digest();
    return timingSafeEqual(
        digest(request.headers.get('Authorization') || ''),
        digest(`Bearer ${password}`),
    );
}

let warnedMemoryFallback = false;

const memStrings = new Map();
const memLists = new Map();
const memHashes = new Map();
const memZsets = new Map();
const memExpiries = new Map();

function purgeIfExpired(key) {
    const expiresAt = memExpiries.get(key);
    if (expiresAt !== undefined && expiresAt <= Date.now()) {
        memExpiries.delete(key);
        memStrings.delete(key);
        memLists.delete(key);
        memHashes.delete(key);
        memZsets.delete(key);
    }
}

function keyExists(key) {
    purgeIfExpired(key);
    return memStrings.has(key) || memLists.has(key) || memHashes.has(key) || memZsets.has(key);
}

function getHash(key) {
    purgeIfExpired(key);
    let h = memHashes.get(key);
    if (!h) {
        h = new Map();
        memHashes.set(key, h);
    }
    return h;
}

function getZset(key) {
    purgeIfExpired(key);
    let z = memZsets.get(key);
    if (!z) {
        z = new Map();
        memZsets.set(key, z);
    }
    return z;
}

function getList(key) {
    purgeIfExpired(key);
    let list = memLists.get(key);
    if (!list) {
        list = [];
        memLists.set(key, list);
    }
    return list;
}

function incrString(key) {
    purgeIfExpired(key);
    const next = (Number(memStrings.get(key)) || 0) + 1;
    memStrings.set(key, String(next));
    return next;
}

const LIVE_LAYOUT_URL = 'https://www.cyruslcoulter.com/api/layout';
const LAYOUT_KEY_PATTERN = /^dashboard:layout:v1:[\w-]+$/;
const BG_KEY_PATTERN = /^dashboard:layout:v1:[\w-]+:background:([a-f0-9]{64})$/;
const MAX_BG_BYTES = 3 * 1024 * 1024;
const seededKeys = new Set();
const failedSeedUntil = new Map();
const pendingSeeds = new Map();

function canAttemptSeed(key) {
    if (seededKeys.has(key)) return false;
    const retryAfter = failedSeedUntil.get(key) || 0;
    return Date.now() >= retryAfter;
}

async function seedLiveBackground(key, assetId) {
    if (memStrings.has(key) || !canAttemptSeed(key)) return;
    if (pendingSeeds.has(key)) return pendingSeeds.get(key);
    const task = (async () => {
        try {
            const url = new URL(LIVE_LAYOUT_URL);
            url.searchParams.set('background', assetId);
            const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
            const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
            if (!response.ok || (mime !== 'image/webp' && mime !== 'image/jpeg')) {
                failedSeedUntil.set(key, Date.now() + 30_000);
                return;
            }
            const bytes = Buffer.from(await response.arrayBuffer());
            if (!bytes.length || bytes.length > MAX_BG_BYTES) {
                failedSeedUntil.set(key, Date.now() + 30_000);
                return;
            }
            if (!seededKeys.has(key)) {
                memExpiries.delete(key);
                memStrings.set(key, `${mime},${bytes.toString('base64')}`);
                seededKeys.add(key);
            }
        } catch {
            failedSeedUntil.set(key, Date.now() + 30_000);
        } finally {
            pendingSeeds.delete(key);
        }
    })();
    pendingSeeds.set(key, task);
    return task;
}

async function seedLiveLayout(key) {
    if (memStrings.has(key) || !canAttemptSeed(key)) return;
    if (pendingSeeds.has(key)) return pendingSeeds.get(key);
    const task = (async () => {
        try {
            const response = await fetch(LIVE_LAYOUT_URL, { signal: AbortSignal.timeout(10000) });
            if (!response.ok) {
                failedSeedUntil.set(key, Date.now() + 30_000);
                return;
            }
            const text = await response.text();
            const parsed = JSON.parse(text);
            if (!parsed || typeof parsed !== 'object') {
                failedSeedUntil.set(key, Date.now() + 30_000);
                return;
            }
            if (!seededKeys.has(key)) {
                memStrings.set(key, text);
                seededKeys.add(key);
            }
            for (const bg of parsed.backgrounds || []) {
                if (bg && typeof bg.assetId === 'string' && /^[a-f0-9]{64}$/.test(bg.assetId)) {
                    void seedLiveBackground(`${key}:background:${bg.assetId}`, bg.assetId);
                }
            }
        } catch {
            failedSeedUntil.set(key, Date.now() + 30_000);
        } finally {
            pendingSeeds.delete(key);
        }
    })();
    pendingSeeds.set(key, task);
    return task;
}

async function mockEval(script, numKeys, rest) {
    const keys = rest.slice(0, numKeys);
    const args = rest.slice(numKeys);

    // api/layout.mjs: readPublishedAsset
    if (script.includes("redis.call('TTL', KEYS[1]) ~= -1")) {
        const key = keys[0];
        purgeIfExpired(key);
        if (!memStrings.has(key)) {
            const match = BG_KEY_PATTERN.exec(key);
            if (match) await seedLiveBackground(key, match[1]);
        }
        if (memExpiries.has(key) || !memStrings.has(key)) return null;
        return memStrings.get(key);
    }

    // api/layout.mjs: compareAndSave
    if (script.includes('if revision ~= ARGV[1] then return 0 end')) {
        const layoutKey = keys[0];
        purgeIfExpired(layoutKey);
        const current = memStrings.get(layoutKey);
        const previous = current ? JSON.parse(current) : {};
        const revision = previous.revision || '';
        const expected = args[0];
        const nextRevision = args[1];
        const nextJson = args[2];
        const bgPrefix = args[3];
        const stagingSecs = Number(args[4]);

        if (revision === nextRevision) return 1;
        if (revision !== expected) return 0;

        const kept = new Set();
        for (let i = 1; i < keys.length; i++) {
            if (!keyExists(keys[i])) {
                const match = BG_KEY_PATTERN.exec(keys[i]);
                if (match) await seedLiveBackground(keys[i], match[1]);
            }
            if (!keyExists(keys[i])) return -1;
            kept.add(keys[i]);
        }
        for (const k of kept) memExpiries.delete(k);
        memStrings.set(layoutKey, nextJson);
        seededKeys.add(layoutKey);
        for (const image of previous.backgrounds || []) {
            if (image.assetId) {
                const k = bgPrefix + image.assetId;
                if (!kept.has(k) && keyExists(k)) {
                    memExpiries.set(k, Date.now() + stagingSecs * 1000);
                }
            }
        }
        return 1;
    }

    // api/messages.mjs: saveMessage
    if (script.includes("redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1")) {
        const [recordsKey, allKey, unreadKey, rateKey] = keys;
        const [id, json, score, windowSecs, maxCap] = args;
        const records = getHash(recordsKey);
        if (records.has(id)) return 1;
        if (records.size >= Number(maxCap)) return -1;
        const amount = incrString(rateKey);
        if (amount === 1) memExpiries.set(rateKey, Date.now() + Number(windowSecs) * 1000);
        if (amount > 4) return 0;
        records.set(id, json);
        getZset(allKey).set(id, Number(score));
        getZset(unreadKey).set(id, Number(score));
        return 1;
    }

    // api/messages.mjs: readMessages
    if (script.includes("redis.call('ZREVRANGE', index, offset, offset + size - 1)")) {
        const [recordsKey, allKey, unreadKey] = keys;
        const [filter, rawOffset, rawSize] = args;
        const records = getHash(recordsKey);
        const all = getZset(allKey);
        const unread = getZset(unreadKey);
        const index = filter === 'unread' ? unread : all;
        const total = index.size;
        const unreadCount = unread.size;
        const size = Number(rawSize);
        const offset = Math.min(Number(rawOffset), Math.floor(Math.max(0, total - 1) / size) * size);
        const sortedIds = [...index.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
        const slice = sortedIds.slice(offset, offset + size);
        const result = [total, unreadCount, offset];
        for (const id of slice) {
            const msg = records.get(id);
            if (msg !== undefined) result.push([msg, unread.has(id) ? 1 : 0]);
        }
        return result;
    }

    // api/messages.mjs: updateMessage
    if (script.includes("if ARGV[2] == 'delete' then")) {
        const [recordsKey, allKey, unreadKey] = keys;
        const [id, action] = args;
        if (action === 'delete') {
            getHash(recordsKey).delete(id);
            getZset(allKey).delete(id);
            getZset(unreadKey).delete(id);
            return 1;
        }
        const all = getZset(allKey);
        if (!all.has(id)) return 0;
        const unread = getZset(unreadKey);
        if (action === 'read') unread.delete(id);
        else unread.set(id, all.get(id));
        return 1;
    }

    // api/visitors.mjs: appendVisit
    if (script.includes("redis.call('LPUSH', KEYS[1], ARGV[1])")) {
        const [dayKey, eventKey, rateKey] = keys;
        const [entry, expireAt] = args;
        if (keyExists(eventKey)) return 0;
        const requests = incrString(rateKey);
        if (requests === 1) memExpiries.set(rateKey, Date.now() + 60_000);
        if (requests > 120) return 0;
        memStrings.set(eventKey, '1');
        memExpiries.set(eventKey, Date.now() + 600_000);
        getList(dayKey).unshift(entry);
        memExpiries.set(dayKey, Number(expireAt) * 1000);
        return 1;
    }

    // api/visitors.mjs: countActivity
    if (script.includes("redis.call('HINCRBY', KEYS[1], ARGV[i], 1)")) {
        const [activityKey, rateKey] = keys;
        const [expireAt, ...fields] = args;
        const requests = incrString(rateKey);
        if (requests === 1) memExpiries.set(rateKey, Date.now() + 60_000);
        if (requests > 120) return 0;
        const h = getHash(activityKey);
        for (const field of fields) {
            if (h.size < 1024 || h.has(field)) {
                h.set(field, (Number(h.get(field)) || 0) + 1);
            }
        }
        memExpiries.set(activityKey, Number(expireAt) * 1000);
        return 1;
    }

    // api/visitors.mjs: summarizeVisits
    if (script.includes("redis.call('HGETALL', KEYS[index + #KEYS / 2])")) {
        const device = args[0] || '';
        const half = keys.length / 2;
        const lengths = [];
        const daily = [];
        const hours = new Array(24).fill(0);
        const activity = [];
        const addresses = new Set();
        const countries = new Set();
        const browsers = new Set();
        const groupMaps = Array.from({ length: 14 }, () => new Map());
        let returningViews = 0;

        for (let i = 0; i < half; i++) {
            const list = getList(keys[i]);
            lengths.push(list.length);
            let views = 0;
            let unique = 0;
            let returning = 0;
            let bots = 0;
            const seen = new Set();
            for (const entry of list) {
                let v;
                try { v = JSON.parse(entry); } catch { continue; }
                if (!v || typeof v !== 'object') continue;
                const dev = v.device || 'Unknown';
                if (device && device !== dev) continue;
                views++;
                if (v.ip && !seen.has(v.ip)) { seen.add(v.ip); unique++; }
                if (v.ip) addresses.add(v.ip);
                if (v.country) countries.add(v.country);
                if (v.browserKey) browsers.add(v.browserKey);
                if (v.returning) { returning++; returningViews++; }
                if (dev === 'Bot') bots++;
                const hour = Number(String(v.time || '').slice(11, 13));
                if (Number.isInteger(hour) && hour >= 0 && hour < 24) hours[hour]++;
                const loc = [v.city, v.region, v.country].filter(Boolean).join(', ') || 'Unknown';
                const vals = [
                    v.page || '/', v.source || 'Direct / unknown', loc, dev,
                    v.browser || 'Unknown', v.os || 'Unknown', v.country || 'Unknown',
                    v.region || 'Unknown', v.returning ? 'Returning' : 'New',
                    v.navigation || 'Unknown', v.viewport || 'Unknown',
                    v.campaign || '', v.medium || '', v.taggedSource || '',
                ];
                vals.forEach((val, gi) => {
                    if (val) groupMaps[gi].set(val, (groupMaps[gi].get(val) || 0) + 1);
                });
            }
            daily.push([views, unique, returning, bots]);
            const actHash = getHash(keys[i + half]);
            const events = new Map();
            for (const [k, count] of actHash.entries()) {
                const sep = k.indexOf(':');
                if (sep === -1) continue;
                const cls = k.slice(0, sep);
                const name = k.slice(sep + 1);
                if (!device || device === cls) {
                    events.set(name, (events.get(name) || 0) + Number(count));
                }
            }
            activity.push([...events.entries()]);
        }

        const rankings = groupMaps.map(map =>
            [...map.entries()].sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : 1)).slice(0, 12)
        );
        return [lengths, addresses.size, countries.size, rankings, browsers.size, returningViews, daily, hours, activity];
    }

    // api/visitors.mjs: readPage
    if (script.includes("local newer = redis.call('LLEN', key) - length")) {
        let offset = Number(args[0]);
        const limit = Number(args[1]);
        const device = args[2] || '';
        const entries = [];
        for (let i = 0; i < keys.length; i++) {
            const list = getList(keys[i]);
            const length = Number(args[i + 3]);
            const matches = Number(args[i + 3 + keys.length]);
            const newer = list.length - length;
            if (newer < 0) return null;
            if (offset >= matches) {
                offset -= matches;
                continue;
            }
            for (let j = newer; j < newer + length; j++) {
                let v;
                try { v = JSON.parse(list[j]); } catch { continue; }
                if (!v || typeof v !== 'object') continue;
                if (device && device !== (v.device || 'Unknown')) continue;
                if (offset > 0) {
                    offset--;
                    continue;
                }
                entries.push(list[j]);
                if (entries.length === limit) return entries;
            }
        }
        return entries;
    }

    throw new Error('Unsupported in-memory Redis script.');
}

async function mockRedis(command) {
    if (!warnedMemoryFallback) {
        warnedMemoryFallback = true;
        console.warn('[storage] Upstash/KV env vars not set — using in-memory store seeded from live public layout.');
    }
    const [op, ...args] = command;
    switch (String(op).toUpperCase()) {
        case 'GET': {
            const key = args[0];
            purgeIfExpired(key);
            if (!memStrings.has(key) && LAYOUT_KEY_PATTERN.test(key)) {
                await seedLiveLayout(key);
            }
            return memStrings.get(key) ?? null;
        }
        case 'SET': {
            const [key, value, ...opts] = args;
            purgeIfExpired(key);
            let ex;
            let nx = false;
            for (let i = 0; i < opts.length; i++) {
                const flag = String(opts[i]).toUpperCase();
                if (flag === 'EX') ex = Number(opts[++i]);
                else if (flag === 'NX') nx = true;
            }
            if (nx && keyExists(key)) return null;
            memStrings.set(key, value);
            if (Number.isFinite(ex)) memExpiries.set(key, Date.now() + ex * 1000);
            else {
                memExpiries.delete(key);
                seededKeys.add(key);
            }
            return 'OK';
        }
        case 'EVAL': {
            const [script, numKeys, ...rest] = args;
            return mockEval(script, Number(numKeys), rest);
        }
        default:
            throw new Error(`Unsupported in-memory Redis command: ${op}`);
    }
}

export async function redis(command) {
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
    if (!url || !token) {
        // Local and preview only: production must never quietly keep owner data in
        // memory, where it would vanish when the function instance is recycled.
        if (process.env.VERCEL_ENV === 'production') throw new Error('Dashboard storage is unavailable.');
        return mockRedis(command);
    }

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
        throw new Error('Dashboard storage is unavailable.');
    }
    return data.result;
}
