import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { authorized, ownerPassword, redis } from '../lib/owner-storage.mjs';

const pageSize = 20;
const capacity = 1000;
const rateWindow = 600;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const emailAddress = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

const saveMessage = `
    if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then return 1 end
    if redis.call('HLEN', KEYS[1]) >= tonumber(ARGV[5]) then return -1 end
    local amount = redis.call('INCR', KEYS[4])
    if amount == 1 then redis.call('EXPIRE', KEYS[4], ARGV[4]) end
    if amount > 4 then return 0 end
    redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
    redis.call('ZADD', KEYS[2], ARGV[3], ARGV[1])
    redis.call('ZADD', KEYS[3], ARGV[3], ARGV[1])
    return 1
`;

const readMessages = `
    local index = ARGV[1] == 'unread' and KEYS[3] or KEYS[2]
    local total = redis.call('ZCARD', index)
    local unread = redis.call('ZCARD', KEYS[3])
    local size = tonumber(ARGV[3])
    local offset = math.min(tonumber(ARGV[2]), math.floor(math.max(0, total - 1) / size) * size)
    local result = { total, unread, offset }
    local ids = redis.call('ZREVRANGE', index, offset, offset + size - 1)
    for _, id in ipairs(ids) do
        local message = redis.call('HGET', KEYS[1], id)
        if message then
            result[#result + 1] = { message, redis.call('ZSCORE', KEYS[3], id) and 1 or 0 }
        end
    end
    return result
`;

const updateMessage = `
    if ARGV[2] == 'delete' then
        redis.call('HDEL', KEYS[1], ARGV[1])
        redis.call('ZREM', KEYS[2], ARGV[1])
        redis.call('ZREM', KEYS[3], ARGV[1])
        return 1
    end
    local sent = redis.call('ZSCORE', KEYS[2], ARGV[1])
    if not sent then return 0 end
    if ARGV[2] == 'read' then
        redis.call('ZREM', KEYS[3], ARGV[1])
    else
        redis.call('ZADD', KEYS[3], sent, ARGV[1])
    end
    return 1
`;

function messageKeys() {
    const context = process.env.VERCEL_ENV || 'development';
    return ['records', 'all', 'unread'].map(key => `dashboard:{messages-${context}}:${key}`);
}

function reply(data, status = 200) {
    return Response.json(data, { status, headers });
}

function denyUnlessOwner(request) {
    const password = ownerPassword();
    if (!password) return reply({ error: 'The inbox is temporarily unavailable.' }, 503);
    if (!authorized(request, password)) return reply({ error: 'Unlock the visitor log again.' }, 401);
}

async function readBody(request) {
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') ?? '') || !request.body) return null;
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return JSON.parse(text + decoder.decode());
            bytes += value.byteLength;
            if (bytes > 16_384) {
                await reader.cancel();
                return null;
            }
            text += decoder.decode(value, { stream: true });
        }
    } catch {
        return null;
    } finally {
        reader.releaseLock();
    }
}

export async function POST(request) {
    const origin = request.headers.get('Origin');
    const fromPage = origin ? origin === new URL(request.url).origin : request.headers.get('Sec-Fetch-Site') === 'same-origin';
    if (!fromPage) {
        return reply({ error: 'Send your message from the dashboard.' }, 403);
    }

    const data = await readBody(request);
    if (!data || typeof data !== 'object') return reply({ error: 'The message could not be read.' }, 400);
    if (typeof data.website === 'string' && data.website.trim()) return reply({ sent: true }, 201);

    const { id, name, email, message } = data;
    if (typeof id !== 'string' || !uuid.test(id) ||
        typeof name !== 'string' || name.length > 80 || /[\r\n]/.test(name) ||
        typeof email !== 'string' || email.length > 254 ||
        typeof message !== 'string' || !message.trim() || message.length > 2000) {
        return reply({ error: 'Enter a message of 1–2,000 characters.' }, 400);
    }
    const address = email.trim();
    if (address && !emailAddress.test(address)) return reply({ error: 'Enter a valid email address or leave it blank.' }, 400);

    const password = ownerPassword();
    const ip = (request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || '').trim();
    if (!password || !isIP(ip)) return reply({ error: 'Messaging is temporarily unavailable. Try again later.' }, 503);

    const keys = messageKeys();
    const sender = createHmac('sha256', password).update(ip).digest('hex');
    const now = Date.now();
    const entry = { id, name: name.trim(), email: address, message: message.trim(), time: new Date(now).toISOString() };
    try {
        const result = await redis([
            'EVAL', saveMessage, 4, ...keys, keys[0] + ':rate:' + sender,
            id, JSON.stringify(entry), now, rateWindow, capacity,
        ]);
        if (result === 0) return reply({ error: 'Too many messages. Try again in a few minutes.' }, 429);
        if (result === 1) return reply({ sent: true }, 201);
    } catch {
        // Keep the draft available to retry on the client.
    }
    return reply({ error: 'The message could not be delivered. Try again later.' }, 503);
}

export async function GET(request) {
    const denied = denyUnlessOwner(request);
    if (denied) return denied;
    const params = new URL(request.url).searchParams;
    const filter = params.get('filter') === 'unread' ? 'unread' : 'all';
    const start = Number(params.get('offset') ?? 0);
    const offset = Number.isSafeInteger(start) && start > 0 ? Math.min(start, capacity) : 0;
    try {
        const [total, unread, position, ...rows] = await redis([
            'EVAL', readMessages, 3, ...messageKeys(), filter, offset, pageSize,
        ]);
        const messages = rows.map(([json, flag]) => ({ ...JSON.parse(json), unread: flag === 1 }));
        return reply({ messages, total, unread, offset: position, pageSize });
    } catch {
        return reply({ error: 'Messages could not be loaded. Try Refresh.' }, 503);
    }
}

async function changeMessage(id, action) {
    if (typeof id !== 'string' || !uuid.test(id)) return reply({ error: 'Invalid message.' }, 400);
    try {
        const updated = await redis(['EVAL', updateMessage, 3, ...messageKeys(), id, action]);
        return updated === 1
            ? reply({ updated: true })
            : reply({ error: 'This message is no longer in the inbox.' }, 404);
    } catch {
        return reply({ error: 'The inbox could not be updated. Try again.' }, 503);
    }
}

export async function PATCH(request) {
    const denied = denyUnlessOwner(request);
    if (denied) return denied;
    const data = await readBody(request);
    if (typeof data?.unread !== 'boolean') return reply({ error: 'Choose a read or unread status.' }, 400);
    return changeMessage(data.id, data.unread ? 'unread' : 'read');
}

export async function DELETE(request) {
    const denied = denyUnlessOwner(request);
    if (denied) return denied;
    return changeMessage(new URL(request.url).searchParams.get('id'), 'delete');
}
