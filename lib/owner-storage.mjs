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

export async function redis(command) {
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
    if (!url || !token) throw new Error('Dashboard storage is unavailable.');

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
