const assert = require('node:assert/strict');
const { test } = require('node:test');

test('extra visit fields and activity respect opt-outs and never count an event as a page view', async t => {
    const { POST, GET } = await import('../api/visitors.mjs');
    const commands = [];
    const origin = 'https://www.cyruslcoulter.com';
    process.env.LAYOUT_ADMIN_PASSWORD = 'a'.repeat(32);
    process.env.UPSTASH_REDIS_REST_URL = 'https://storage.test';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'local-test';
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(url, 'https://storage.test');
        commands.push(JSON.parse(options.body));
        return Response.json({ result: 1 });
    });
    const post = (details, headers = {}) => POST(new Request(origin + '/api/visitors', {
        method: 'POST',
        headers: {
            Origin: origin, 'Content-Type': 'application/json', 'x-vercel-forwarded-for': '192.0.2.25',
            'User-Agent': 'Mozilla/5.0 (iPhone) Mobile Safari/600.1', 'x-vercel-ip-country': 'US', ...headers,
        },
        body: JSON.stringify(details),
    }));
    const extra = { navigation: 'Reload', viewport: 'Narrow', campaign: 'Newsletter', medium: 'private@example.com' };
    const activity = { events: ['link', 'link', 'tile:24'], source: 'discard.example.com' };
    assert.equal((await GET(new Request(origin + '/api/visitors?data=1'))).status, 401);
    assert.equal((await post({ events: ['unknown'] })).status, 400);
    assert.equal((await post({ events: ['tile:24?other'] })).status, 400);
    assert.equal((await post(activity, { Origin: 'https://external.test' })).status, 204);
    assert.equal(commands.length, 0);
    const result = await post(activity);
    assert.equal(result.status, 204);
    assert.equal(result.headers.has('Set-Cookie'), false);
    const command = commands.pop();
    assert.deepEqual(command.slice(-2), ['Phone:link', 'Phone:tile:24']);
    assert.doesNotMatch(JSON.stringify(command), /192\.0\.2\.25|discard\.example\.com|LPUSH/);
    assert.equal((await post(extra)).status, 204);
    const row = JSON.parse(commands.pop().at(-2));
    assert.equal(row.navigation, 'Reload');
    assert.equal(row.viewport, 'Narrow');
    assert.equal(row.campaign, 'newsletter');
    assert.equal(row.medium, undefined);
    for (const headers of [{ DNT: '1' }, { 'Sec-GPC': '1' }, { Cookie: '__Secure-cc_analytics_off=1' }]) {
        await post(activity, headers);
        await post(extra, headers);
        assert.equal(commands.length, 1);
        const entry = JSON.parse(commands.pop().at(-2));
        for (const key of ['navigation', 'viewport', 'campaign', 'browserKey']) assert.equal(entry[key], undefined);
    }
});
