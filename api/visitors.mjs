import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

const siteHosts = new Set(['cyruslcoulter.com', 'www.cyruslcoulter.com']);
const daySeconds = 86400;
const retentionDays = 7;
const limit = 100;
const prefix = 'dashboard:{visitors-production}:';

const appendVisit = `
    local recorded = redis.call('SET', KEYS[2], '1', 'EX', 60, 'NX')
    if not recorded then return 0 end

    redis.call('LPUSH', KEYS[1], ARGV[1])
    redis.call('LTRIM', KEYS[1], 0, tonumber(ARGV[3]) - 1)
    redis.call('EXPIREAT', KEYS[1], tonumber(ARGV[2]))
    return 1
`;

const recentVisits = `
    local entries = {}
    local limit = tonumber(ARGV[1])
    for _, key in ipairs(KEYS) do
        local remaining = limit - #entries
        if remaining <= 0 then break end
        for _, visit in ipairs(redis.call('LRANGE', key, 0, remaining - 1)) do
            table.insert(entries, visit)
        end
    end
    return entries
`;

const headers = {
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
};

function reply(data, status = 200) {
    return Response.json(data, { status, headers });
}

function ownerPassword() {
    const password = process.env.LAYOUT_ADMIN_PASSWORD;
    return password && /^[\x21-\x7e]{32,256}$/.test(password) ? password : null;
}

function authorized(request, password) {
    const digest = value => createHash('sha256').update(value).digest();
    return timingSafeEqual(
        digest(request.headers.get('Authorization') || ''),
        digest(`Bearer ${password}`),
    );
}

async function redis(command) {
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
    if (!url || !token) throw new Error('Visitor storage is unavailable.');

    const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
    });
    const data = await response.json();
    if (!response.ok || data.error || !Object.hasOwn(data, 'result')) {
        throw new Error('Visitor storage is unavailable.');
    }
    return data.result;
}

function utcDay(now) {
    return Math.floor(now / (daySeconds * 1000));
}

function readCity(request) {
    const city = request.headers.get('x-vercel-ip-city');
    if (!city) return '';
    try {
        return decodeURIComponent(city).replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 100);
    } catch {
        return '';
    }
}

export async function POST(request) {
    const url = new URL(request.url);
    const password = ownerPassword();
    const origin = request.headers.get('Origin');
    const fromPage = origin ? origin === url.origin : request.headers.get('Sec-Fetch-Site') === 'same-origin';
    if (!siteHosts.has(url.hostname) || !fromPage || !password) {
        return new Response(null, { status: 204, headers });
    }

    const ip = (request.headers.get('x-vercel-forwarded-for') ||
        request.headers.get('x-forwarded-for') || '').trim();
    if (!isIP(ip)) return new Response(null, { status: 204, headers });

    const now = Date.now();
    const day = utcDay(now);
    const country = request.headers.get('x-vercel-ip-country') || '';
    const region = request.headers.get('x-vercel-ip-country-region') || '';
    const visit = {
        time: new Date(now).toISOString(),
        ip,
        city: readCity(request),
        region: /^[A-Z0-9]{1,3}$/i.test(region) ? region.toUpperCase() : '',
        country: /^[A-Z]{2}$/i.test(country) ? country.toUpperCase() : '',
    };
    const cooldown = createHmac('sha256', password).update(ip).digest('hex');

    try {
        await redis([
            'EVAL', appendVisit, 2, prefix + day, prefix + 'cooldown:' + cooldown,
            JSON.stringify(visit), (day + retentionDays) * daySeconds, limit,
        ]);
        return new Response(null, { status: 204, headers });
    } catch {
        return new Response(null, { status: 503, headers });
    }
}

export async function GET(request) {
    const url = new URL(request.url);
    if (!siteHosts.has(url.hostname)) return reply({ error: 'Use the live site to open the visitor log.' }, 404);

    if (url.searchParams.get('data') !== '1') {
        return new Response(page, {
            headers: {
                ...headers,
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
                'Referrer-Policy': 'no-referrer',
            },
        });
    }

    const password = ownerPassword();
    if (!password) return reply({ error: 'The publishing password is unavailable.' }, 503);
    if (!authorized(request, password)) return reply({ error: 'The publishing password was not accepted.' }, 401);

    try {
        const day = utcDay(Date.now());
        const keys = Array.from({ length: retentionDays }, (_, offset) => prefix + (day - offset));
        const entries = await redis(['EVAL', recentVisits, keys.length, ...keys, limit]);
        return reply({ visits: entries.map(entry => JSON.parse(entry)) });
    } catch {
        return reply({ error: 'The visitor log could not be loaded. Try again.' }, 503);
    }
}

const page = `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Visitor log</title>
    <style>
        :root { color-scheme: dark; font: 16px system-ui, sans-serif; background: #0a0a0a; color: #eee; }
        body { max-width: 53rem; margin: 3rem auto; padding: 0 1rem; }
        a { color: #a5c9ff; }
        .panel { background: #161616; border: 1px solid #303030; border-radius: 1rem; padding: 1rem; }
        .controls { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; }
        label { display: block; margin-bottom: .35rem; }
        input, button { box-sizing: border-box; font: inherit; padding: .6rem .8rem; border: 1px solid #575757; border-radius: .5rem; }
        input { background: #222; width: min(100%, 22rem); }
        button { background: #26344b; color: #fff; cursor: pointer; }
        button:disabled { opacity: .6; cursor: wait; }
        #message, .hint { color: #b6bcc5; line-height: 1.45; }
        .table-wrap { overflow-x: auto; }
        table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
        th, td { padding: .7rem; border-bottom: 1px solid #303030; text-align: left; white-space: nowrap; }
        td:last-child { font-family: ui-monospace, monospace; }
        [hidden] { display: none; }
    </style>
</head>
<body>
    <a href="/">Back to dashboard</a>
    <h1>Visitor log</h1>
    <p class="hint">Up to 100 recent visits from the past seven days, newest first.</p>
    <main class="panel">
        <form id="unlock">
            <div class="controls">
                <div>
                    <label for="password">Publishing password</label>
                    <input id="password" type="password" autocomplete="current-password" required>
                </div>
                <button type="submit">Unlock</button>
            </div>
        </form>
        <div id="visits" hidden>
            <div>
                <button id="refresh" type="button">Refresh</button>
                <button id="lock" type="button">Lock</button>
            </div>
            <div class="table-wrap">
                <table>
                    <thead><tr><th scope="col">Time</th><th scope="col">Approximate location</th><th scope="col">IP address</th></tr></thead>
                    <tbody id="rows"></tbody>
                </table>
            </div>
        </div>
        <p id="message" role="status" hidden></p>
    </main>
    <script>
        'use strict';
        const form = document.getElementById('unlock');
        const input = document.getElementById('password');
        const results = document.getElementById('visits');
        const rows = document.getElementById('rows');
        const message = document.getElementById('message');
        const refresh = document.getElementById('refresh');
        const lock = document.getElementById('lock');
        const unlock = form.querySelector('button');
        const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
        let password = '';

        function showMessage(text) {
            message.textContent = text;
            message.hidden = !text;
        }

        function closeLog() {
            password = '';
            input.value = '';
            rows.replaceChildren();
            results.hidden = true;
            form.hidden = false;
            input.focus();
        }

        async function loadVisits() {
            unlock.disabled = refresh.disabled = lock.disabled = true;
            showMessage('Loading visits…');
            try {
                const response = await fetch('/api/visitors?data=1', {
                    headers: { Authorization: 'Bearer ' + password },
                    cache: 'no-store',
                    signal: AbortSignal.timeout(10000),
                });
                const data = await response.json();
                if (!response.ok) {
                    if (response.status === 401) closeLog();
                    throw new Error(data.error || 'The visitor log could not be loaded.');
                }

                rows.replaceChildren();
                for (const visit of data.visits) {
                    const row = document.createElement('tr');
                    const location = [visit.city, visit.region, visit.country].filter(Boolean).join(', ');
                    for (const value of [timeFormat.format(new Date(visit.time)), location || 'Unknown', visit.ip]) {
                        const cell = document.createElement('td');
                        cell.textContent = value;
                        row.append(cell);
                    }
                    rows.append(row);
                }
                input.value = '';
                form.hidden = true;
                results.hidden = false;
                showMessage(data.visits.length ? '' : 'No visits have been recorded yet.');
            } catch (error) {
                showMessage(error.message || 'The visitor log could not be loaded.');
            } finally {
                unlock.disabled = refresh.disabled = lock.disabled = false;
            }
        }

        form.addEventListener('submit', event => {
            event.preventDefault();
            password = input.value;
            loadVisits();
        });
        refresh.addEventListener('click', loadVisits);
        lock.addEventListener('click', () => {
            closeLog();
            showMessage('');
        });
    </script>
</body>
</html>`;
