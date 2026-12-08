import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

const siteHosts = new Set(['cyruslcoulter.com', 'www.cyruslcoulter.com']);
const daySeconds = 86400;
const retentionDays = 7;
const pageSize = 50;
const prefix = 'dashboard:{visitors-production}:';
const browserCookie = '__Secure-cc_browser';
const preferenceCookie = '__Secure-cc_analytics_off';
const browserCookieAge = 30 * daySeconds;
const sourceUnknown = 'Direct / unknown';
const reportGroups = ['pages', 'sources', 'locations', 'devices', 'browsers', 'systems'];

const appendVisit = `
    if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end

    local requests = redis.call('INCR', KEYS[3])
    if requests == 1 then redis.call('EXPIRE', KEYS[3], 60) end
    if requests > 120 then return 0 end

    redis.call('SET', KEYS[2], '1', 'EX', 600)
    redis.call('LPUSH', KEYS[1], ARGV[1])
    redis.call('EXPIREAT', KEYS[1], tonumber(ARGV[2]))
    return 1
`;

const summarizeVisits = `
    local lengths = {}
    local addresses = {}
    local countries = {}
    local browsers = {}
    local groups = {{}, {}, {}, {}, {}, {}}
    local addressCount = 0
    local countryCount = 0
    local browserCount = 0
    local returningViews = 0

    for _, key in ipairs(KEYS) do
        local length = redis.call('LLEN', key)
        table.insert(lengths, length)
        for offset = 0, length - 1, 250 do
            for _, entry in ipairs(redis.call('LRANGE', key, offset, offset + 249)) do
                local ok, visit = pcall(cjson.decode, entry)
                if ok and type(visit) == 'table' then
                    if visit.ip and not addresses[visit.ip] then
                        addresses[visit.ip] = true
                        addressCount = addressCount + 1
                    end
                    if visit.country and visit.country ~= '' and not countries[visit.country] then
                        countries[visit.country] = true
                        countryCount = countryCount + 1
                    end
                    if visit.browserKey and not browsers[visit.browserKey] then
                        browsers[visit.browserKey] = true
                        browserCount = browserCount + 1
                    end
                    if visit.returning == true then returningViews = returningViews + 1 end

                    local location = {}
                    for _, field in ipairs({'city', 'region', 'country'}) do
                        if visit[field] and visit[field] ~= '' then table.insert(location, visit[field]) end
                    end
                    local values = {
                        visit.page or '/',
                        visit.source or 'Unavailable',
                        #location > 0 and table.concat(location, ', ') or 'Unknown',
                        visit.device or 'Unknown',
                        visit.browser or 'Unknown',
                        visit.os or 'Unknown'
                    }
                    for index, value in ipairs(values) do
                        local counts = groups[index]
                        counts[value] = (counts[value] or 0) + 1
                    end
                end
            end
        end
    end

    local rankings = {}
    for _, group in ipairs(groups) do
        local values = {}
        for label, count in pairs(group) do table.insert(values, {label, count}) end
        table.sort(values, function(a, b)
            if a[2] == b[2] then return a[1] < b[1] end
            return a[2] > b[2]
        end)
        while #values > 6 do table.remove(values) end
        table.insert(rankings, values)
    end
    return {lengths, addressCount, countryCount, rankings, browserCount, returningViews}
`;

const readPage = `
    local offset = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local entries = {}
    for index, key in ipairs(KEYS) do
        local length = tonumber(ARGV[index + 2])
        if offset < length then
            local newer = redis.call('LLEN', key) - length
            if newer < 0 then return false end
            local first = newer + offset
            local last = math.min(newer + length - 1, first + limit - #entries - 1)
            for _, visit in ipairs(redis.call('LRANGE', key, first, last)) do
                table.insert(entries, visit)
            end
            if #entries == limit then break end
        end
        offset = math.max(0, offset - length)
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
        cache: 'no-store',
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

function visitKeys(day, count) {
    return Array.from({ length: count }, (_, offset) => prefix + (day - offset));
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

function readSource(value) {
    if (typeof value !== 'string' || value.length > 253 || !/^[a-z0-9.-]+$/i.test(value)) return sourceUnknown;
    const hostname = value.toLowerCase().replace(/\.$/, '');
    if (!hostname.includes('.')) return sourceUnknown;
    return siteHosts.has(hostname) ? 'Internal' : hostname;
}

function readPath(request, origin, value) {
    try {
        const page = new URL(request.headers.get('Referer'));
        if (page.origin === origin) return page.pathname.slice(0, 200);
    } catch {
        // A browser can omit its current-page referrer.
    }
    const path = typeof value === 'string' ? value.split(/[?#]/, 1)[0] : '';
    return /^\/(?!\/)[^\x00-\x20\x7f]*$/.test(path) ? path.slice(0, 200) : '/';
}

const browserPatterns = [
    ['Edge', /\bEdg(?:A|iOS|e)?\/(\d+)/i],
    ['Opera', /\b(?:OPR|Opera)\/(\d+)/i],
    ['Samsung Internet', /\bSamsungBrowser\/(\d+)/i],
    ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/i],
    ['Chrome', /\b(?:Chrome|CriOS|Chromium)\/(\d+)/i],
    ['Safari', /\bVersion\/(\d+)[\d.]*[^;]*Safari\//i],
];

function readDevice(headers) {
    const agent = (headers.get('User-Agent') || '').slice(0, 1024);
    if (!agent) return { device: 'Unknown', browser: 'Unknown', os: 'Unknown' };
    if (/bot\b|crawler|spider|slurp|headlesschrome/i.test(agent)) {
        return { device: 'Bot', browser: 'Bot', os: 'Unknown' };
    }

    let os = 'Unknown';
    if (/\b(?:iPad|iPhone|iPod)\b/i.test(agent)) os = 'iOS / iPadOS';
    else if (/\bAndroid\b/i.test(agent)) os = 'Android';
    else if (/\bWindows\b/i.test(agent)) os = 'Windows';
    else if (/\bCrOS\b/i.test(agent)) os = 'ChromeOS';
    else if (/\bMacintosh\b|Mac OS X/i.test(agent)) os = 'macOS';
    else if (/\bLinux\b/i.test(agent)) os = 'Linux';

    let device = os === 'Unknown' ? 'Unknown' : 'Desktop';
    if (/\biPad\b|\bTablet\b/i.test(agent) || (os === 'Android' && !/\bMobile\b/i.test(agent))) {
        device = 'Tablet';
    } else if (/\b(?:Mobile|iPhone|iPod)\b/i.test(agent) || headers.get('Sec-CH-UA-Mobile') === '?1') {
        device = 'Phone';
    }

    for (const [browser, pattern] of browserPatterns) {
        const match = pattern.exec(agent);
        if (match) return { device, browser, browserVersion: match[1].slice(0, 4), os };
    }
    return { device, browser: 'Unknown', os };
}

async function visitDetails(request) {
    if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return {};
    const body = await request.text();
    if (body.length > 2048) return null;
    const details = JSON.parse(body);
    return details && typeof details === 'object' && !Array.isArray(details) ? details : null;
}

function readCookie(request, name) {
    for (const cookie of (request.headers.get('Cookie') || '').split(';')) {
        const part = cookie.trim();
        if (part.startsWith(name + '=')) return part.slice(name.length + 1);
    }
    return '';
}

function setBrowserCookie(response, name, value, age) {
    response.headers.append('Set-Cookie', `${name}=${value}; Max-Age=${age}; Path=/api/visitors; Secure; HttpOnly; SameSite=Lax`);
}

function browserRecognition(request, details, country, password) {
    const current = readCookie(request, browserCookie);
    const blocked = country !== 'US' || details.privacy === true ||
        request.headers.get('Sec-GPC') === '1' || request.headers.get('DNT') === '1' ||
        Boolean(readCookie(request, preferenceCookie));
    if (blocked) return { clear: Boolean(current) };

    // Sign the random identifier so an arbitrary supplied cookie cannot mark a view as returning.
    const sign = id => createHmac('sha256', password).update('analytics-cookie:' + id).digest('hex');
    const match = /^([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(current);
    const returning = Boolean(match && timingSafeEqual(Buffer.from(match[2], 'hex'), Buffer.from(sign(match[1]), 'hex')));
    const id = returning ? match[1] : randomUUID().replaceAll('-', '');
    return {
        browserKey: createHash('sha256').update(id).digest('hex'),
        returning,
        cookie: returning ? undefined : `${id}.${sign(id)}`,
    };
}

export async function POST(request) {
    const url = new URL(request.url);
    const password = ownerPassword();
    const origin = request.headers.get('Origin');
    const fromPage = origin ? origin === url.origin : request.headers.get('Sec-Fetch-Site') === 'same-origin';
    const changePreference = url.searchParams.get('browser-recognition') === 'off';
    if (!siteHosts.has(url.hostname) || !fromPage) {
        return new Response(null, { status: changePreference ? 403 : 204, headers });
    }
    if (changePreference) {
        const response = new Response(null, { status: 204, headers });
        setBrowserCookie(response, browserCookie, '', 0);
        setBrowserCookie(response, preferenceCookie, '1', 365 * daySeconds);
        return response;
    }
    if (!password) return new Response(null, { status: 204, headers });

    const ip = (request.headers.get('x-vercel-forwarded-for') ||
        request.headers.get('x-forwarded-for') || '').trim();
    if (!isIP(ip)) return new Response(null, { status: 204, headers });

    let details;
    try {
        details = await visitDetails(request);
    } catch {
        return new Response(null, { status: 400, headers });
    }
    if (!details) return new Response(null, { status: 400, headers });

    const now = Date.now();
    const day = utcDay(now);
    const country = request.headers.get('x-vercel-ip-country') || '';
    const region = request.headers.get('x-vercel-ip-country-region') || '';
    const recognition = browserRecognition(request, details, country, password);
    const id = typeof details.id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(details.id)
        ? details.id.toLowerCase()
        : randomUUID();
    const visit = {
        time: new Date(now).toISOString(),
        ip,
        city: readCity(request),
        region: /^[A-Z0-9]{1,3}$/i.test(region) ? region.toUpperCase() : '',
        country: /^[A-Z]{2}$/i.test(country) ? country.toUpperCase() : '',
        page: readPath(request, url.origin, details.page),
        source: readSource(details.source),
        browserKey: recognition.browserKey,
        returning: recognition.returning,
        ...readDevice(request.headers),
    };
    const visitorKey = createHmac('sha256', password).update(ip).digest('hex');

    try {
        const recorded = await redis([
            'EVAL', appendVisit, 3, prefix + day,
            prefix + 'event:' + id, prefix + 'rate:' + visitorKey,
            JSON.stringify(visit), (day + retentionDays) * daySeconds,
        ]);
        const response = new Response(null, { status: 204, headers });
        if (recognition.clear) setBrowserCookie(response, browserCookie, '', 0);
        if (recorded === 1 && recognition.cookie) setBrowserCookie(response, browserCookie, recognition.cookie, browserCookieAge);
        return response;
    } catch {
        return new Response(null, { status: 503, headers });
    }
}

function readSnapshot(value, day) {
    if (!/^[A-Za-z0-9_-]{1,300}$/.test(value)) return null;
    try {
        const snapshot = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
        const { day: snapshotDay, lengths } = snapshot;
        if (snapshotDay !== day || ![1, retentionDays].includes(lengths?.length) ||
            !Array.isArray(lengths) || !lengths.every(count => Number.isSafeInteger(count) && count >= 0)) return null;
        return snapshot;
    } catch {
        return null;
    }
}

async function analyticsData(params) {
    const day = utcDay(Date.now());
    const offset = Number(params.get('offset') || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset % pageSize !== 0) {
        return reply({ error: 'That page is unavailable.' }, 400);
    }

    let snapshotToken = params.get('snapshot');
    let snapshot;
    let summary;
    if (snapshotToken) {
        snapshot = readSnapshot(snapshotToken, day);
        if (!snapshot) return reply({ error: 'The report expired. Refresh to load the latest visits.' }, 409);
    } else {
        const count = params.get('days') === '1' ? 1 : retentionDays;
        const keys = visitKeys(day, count);
        const [lengths, uniqueIPs, countries, rankings, browsers, returningViews] =
            await redis(['EVAL', summarizeVisits, keys.length, ...keys]);
        snapshot = { day, lengths };
        snapshotToken = Buffer.from(JSON.stringify(snapshot)).toString('base64url');
        summary = {
            uniqueIPs,
            countries,
            browsers,
            returningViews,
            daily: lengths.map((views, index) => ({
                date: new Date((day - index) * daySeconds * 1000).toISOString().slice(0, 10),
                views,
            })).reverse(),
            groups: Object.fromEntries(reportGroups.map((group, index) => [group, rankings[index]])),
        };
    }

    const total = snapshot.lengths.reduce((sum, count) => sum + count, 0);
    const keys = visitKeys(day, snapshot.lengths.length);
    const entries = total ? await redis(['EVAL', readPage, keys.length, ...keys, offset, pageSize, ...snapshot.lengths]) : [];
    if (!entries) return reply({ error: 'The report expired. Refresh to load the latest visits.' }, 409);
    return reply({
        visits: entries.map(entry => {
            const visit = JSON.parse(entry);
            delete visit.browserKey;
            return visit;
        }),
        total, offset, pageSize, snapshot: snapshotToken, summary,
    });
}

export async function GET(request) {
    const url = new URL(request.url);
    if (!siteHosts.has(url.hostname)) return reply({ error: 'Use the live site to open the visitor log.' }, 404);

    if (url.searchParams.get('data') !== '1') {
        return new Response(page, {
            headers: {
                ...headers,
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
                'Referrer-Policy': 'no-referrer',
            },
        });
    }

    const password = ownerPassword();
    if (!password) return reply({ error: 'The publishing password is unavailable.' }, 503);
    if (!authorized(request, password)) return reply({ error: 'The publishing password was not accepted.' }, 401);

    try {
        return await analyticsData(url.searchParams);
    } catch {
        return reply({ error: 'Visitor analytics could not be loaded. Try again.' }, 503);
    }
}

const page = `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Visitor Log</title>
    <link rel="stylesheet" href="/visitor-analytics.css">
</head>
<body class="visitor-report">
    <main class="visitor-report-page">
        <a href="/">Back to dashboard</a>
        <h1>Visitor Log</h1>
        <form data-analytics-unlock>
            <label for="password">Publishing password</label>
            <div class="analytics-toolbar">
                <input id="password" type="password" autocomplete="current-password" required>
                <button type="submit">Unlock</button>
            </div>
        </form>
        <div data-visitor-analytics></div>
    </main>
    <script type="module">
        import { mountVisitorAnalytics } from '/visitor-analytics.js';

        const form = document.querySelector('[data-analytics-unlock]');
        const input = document.getElementById('password');
        const unlock = form.querySelector('button');
        function showUnlock() {
            form.hidden = false;
            input.focus();
        }
        const dashboard = mountVisitorAnalytics(document.querySelector('[data-visitor-analytics]'), {
            onLock: showUnlock,
            onUnauthorized: showUnlock,
        });
        form.addEventListener('submit', async event => {
            event.preventDefault();
            unlock.disabled = input.disabled = true;
            try {
                if (await dashboard.open(input.value)) {
                    form.hidden = true;
                    input.value = '';
                }
            } finally {
                unlock.disabled = input.disabled = false;
                if (!form.hidden) input.focus();
            }
        });
    </script>
</body>
</html>`;
