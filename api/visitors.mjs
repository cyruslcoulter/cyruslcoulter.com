import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { authorized, ownerPassword, redis } from '../lib/owner-storage.mjs';

const siteHosts = new Set(['cyruslcoulter.com', 'www.cyruslcoulter.com']);
const daySeconds = 86400;
const retentionDays = 7;
const pageSize = 50;
const prefix = 'dashboard:{visitors-production}:';
const browserCookie = '__Secure-cc_browser';
const preferenceCookie = '__Secure-cc_analytics_off';
const browserCookieAge = 30 * daySeconds;
const sourceUnknown = 'Direct / unknown';
const reportGroups = [
    'pages', 'sources', 'locations', 'devices', 'browsers', 'systems', 'countries', 'regions',
    'recognition', 'navigation', 'viewport', 'campaign', 'medium', 'taggedSource',
];
const periods = [1, 3, retentionDays];
const devices = ['', 'Phone', 'Tablet', 'Desktop', 'Bot', 'Unknown'];
const activityNames = new Set(['visible15', 'visible60', 'scroll50', 'scroll90', 'link', 'gallery', 'instagram', 'message']);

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

// Activity is counted separately. No IPs, page IDs, browser keys, message contents or URLs
// go into these hashes. Bound both the write rate and the number of fields per UTC day.
const countActivity = `
    local requests = redis.call('INCR', KEYS[2])
    if requests == 1 then redis.call('EXPIRE', KEYS[2], 60) end
    if requests > 120 then return 0 end
    for i = 2, #ARGV do
        if redis.call('HLEN', KEYS[1]) < 1024 or redis.call('HEXISTS', KEYS[1], ARGV[i]) == 1 then
            redis.call('HINCRBY', KEYS[1], ARGV[i], 1)
        end
    end
    redis.call('EXPIREAT', KEYS[1], tonumber(ARGV[1]))
    return 1
`;

const summarizeVisits = `
    local device = ARGV[1]
    local lengths, daily, hours, activity = {}, {}, {}, {}
    local addresses, countries, browsers = {}, {}, {}
    local groups = {}
    for i = 1, ${reportGroups.length} do groups[i] = {} end
    for i = 1, 24 do hours[i] = 0 end
    local addressCount, countryCount, browserCount, returningViews = 0, 0, 0, 0

    for index = 1, #KEYS / 2 do
        local key = KEYS[index]
        local length = redis.call('LLEN', key)
        table.insert(lengths, length)
        local views, unique, returning, bots = 0, 0, 0, 0
        local seen = {}
        for offset = 0, length - 1, 250 do
            for _, entry in ipairs(redis.call('LRANGE', key, offset, offset + 249)) do
                local ok, v = pcall(cjson.decode, entry)
                if ok and type(v) == 'table' and (device == '' or device == (v.device or 'Unknown')) then
                    views = views + 1
                    if v.ip and not seen[v.ip] then
                        seen[v.ip] = true
                        unique = unique + 1
                    end
                    if v.ip and not addresses[v.ip] then
                        addresses[v.ip] = true
                        addressCount = addressCount + 1
                    end
                    if v.country and v.country ~= '' and not countries[v.country] then
                        countries[v.country] = true
                        countryCount = countryCount + 1
                    end
                    if v.browserKey and not browsers[v.browserKey] then
                        browsers[v.browserKey] = true
                        browserCount = browserCount + 1
                    end
                    if v.returning == true then returning = returning + 1 end
                    if v.device == 'Bot' then bots = bots + 1 end
                    local hour = tonumber(string.sub(v.time or '', 12, 13))
                    if hour and hour >= 0 and hour < 24 then hours[hour+1] = hours[hour+1] + 1 end

                    local location = {}
                    for _, field in ipairs({'city', 'region', 'country'}) do
                        if v[field] and v[field] ~= '' then table.insert(location, v[field]) end
                    end
                    local country = v.country and v.country ~= '' and v.country or 'Unknown'
                    local values = {
                        v.page or '/', v.source or 'Unavailable',
                        #location > 0 and table.concat(location, ', ') or 'Unknown',
                        v.device or 'Unknown', v.browser or 'Unknown', v.os or 'Unknown',
                        country, v.region and v.region ~= '' and (country .. ' / ' .. v.region) or 'Unknown',
                        v.returning == true and 'Returning' or v.returning == false and 'New' or 'Unknown',
                        v.navigation or 'Unknown', v.viewport or 'Unknown', v.campaign or 'Untagged',
                        v.medium or 'Untagged', v.taggedSource or 'Untagged'
                    }
                    for i, value in ipairs(values) do
                        groups[i][value] = (groups[i][value] or 0) + 1
                    end
                end
            end
        end
        returningViews = returningViews + returning
        daily[index] = {views, unique, returning, bots}
        local fields = redis.call('HGETALL', KEYS[index + #KEYS / 2])
        local events = {}
        for i = 1, #fields, 2 do
            local class, name = string.match(fields[i], '^([^:]+):(.+)$')
            if name and (device == '' or device == class) then
                events[name] = (events[name] or 0) + tonumber(fields[i+1])
            end
        end
        activity[index] = {}
        for name, n in pairs(events) do table.insert(activity[index], {name, n}) end
    end

    local rankings = {}
    for _, group in ipairs(groups) do
        local values = {}
        for label, count in pairs(group) do table.insert(values, {label, count}) end
        table.sort(values, function(a, b)
            if a[2] == b[2] then return a[1] < b[1] end
            return a[2] > b[2]
        end)
        local rest = 0
        while #values > 50 do rest = rest + table.remove(values)[2] end
        if rest > 0 then table.insert(values, {'Other (remaining)', rest}) end
        table.insert(rankings, values)
    end
    return {lengths, addressCount, countryCount, rankings, browserCount, returningViews, daily, hours, activity}
`;

const readPage = `
    local offset = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local device = ARGV[3]
    local entries = {}
    for index, key in ipairs(KEYS) do
        local length = tonumber(ARGV[index + 3])
        local matches = tonumber(ARGV[index + 3 + #KEYS])
        if offset < matches then
            local newer = redis.call('LLEN', key) - length
            if newer < 0 then return false end
            local first = newer
            if device == '' then
                first = first + offset
                offset = 0
            end
            for start = first, newer + length - 1, 100 do
                for _, entry in ipairs(redis.call('LRANGE', key, start, math.min(start + 99, newer + length - 1))) do
                    if device == '' or (cjson.decode(entry).device or 'Unknown') == device then
                        if offset > 0 then offset = offset - 1
                        else table.insert(entries, entry) end
                        if #entries == limit then return entries end
                    end
                end
            end
        else offset = offset - matches end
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

function analyticsDisabled(request, details) {
    return details.privacy === true || request.headers.get('Sec-GPC') === '1' ||
        request.headers.get('DNT') === '1' || Boolean(readCookie(request, preferenceCookie));
}

function trafficLabels(details) {
    const labels = {};
    if (['Open', 'Reload', 'History', 'Restored'].includes(details.navigation)) labels.navigation = details.navigation;
    if (['Narrow', 'Medium', 'Wide'].includes(details.viewport)) labels.viewport = details.viewport;
    for (const key of ['campaign', 'medium', 'taggedSource']) {
        const value = details[key];
        if (typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(value)) labels[key] = value.toLowerCase();
    }
    return labels;
}

function browserRecognition(request, details, country, password) {
    const current = readCookie(request, browserCookie);
    const blocked = country !== 'US' || analyticsDisabled(request, details);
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
    const visitorKey = createHmac('sha256', password).update(ip).digest('hex');
    const client = readDevice(request.headers);
    const disabled = analyticsDisabled(request, details);
    if (Object.hasOwn(details, 'events')) {
        if (disabled) return new Response(null, { status: 204, headers });
        const { events } = details;
        if (!Array.isArray(events) || !events.length || events.length > 8 ||
            !events.every(name => activityNames.has(name) ||
                (typeof name === 'string' && /^tile:[1-9][0-9]{0,15}$/.test(name)))) {
            return new Response(null, { status: 400, headers });
        }
        try {
            await redis(['EVAL', countActivity, 2, prefix + 'activity:' + day, prefix + 'action-rate:' + visitorKey,
                (day + retentionDays) * daySeconds, ...Array.from(new Set(events), name => client.device + ':' + name)]);
            return new Response(null, { status: 204, headers });
        } catch {
            return new Response(null, { status: 503, headers });
        }
    }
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
        ...client,
        ...(!disabled && trafficLabels(details)),
    };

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

function readSnapshot(value, day, device) {
    if (!/^[A-Za-z0-9_-]{1,600}$/.test(value)) return null;
    try {
        const snapshot = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
        const { lengths, matches } = snapshot;
        if (snapshot.day !== day || snapshot.device !== device ||
            !Array.isArray(lengths) || !periods.includes(lengths.length) ||
            !Array.isArray(matches) || matches.length !== lengths.length ||
            !lengths.every((count, i) => Number.isSafeInteger(count) && count >= 0 &&
                Number.isSafeInteger(matches[i]) && matches[i] >= 0 && matches[i] <= count)) return null;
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

    const device = params.get('device') || '';
    if (!devices.includes(device)) return reply({ error: 'Unknown device filter.' }, 400);
    let snapshotToken = params.get('snapshot');
    let snapshot;
    let summary;
    if (snapshotToken) {
        snapshot = readSnapshot(snapshotToken, day, device);
        if (!snapshot) return reply({ error: 'The report expired. Refresh to load the latest visits.' }, 409);
    } else {
        const days = Number(params.get('days'));
        const count = periods.includes(days) ? days : retentionDays;
        const keys = visitKeys(day, count);
        const actions = keys.map((_, i) => prefix + 'activity:' + (day - i));
        const [lengths, uniqueIPs, countries, rankings, browsers, returningViews, daily, hours, activity] =
            await redis(['EVAL', summarizeVisits, keys.length * 2, ...keys, ...actions, device]);
        snapshot = { day, lengths, device, matches: daily.map(row => row[0]) };
        snapshotToken = Buffer.from(JSON.stringify(snapshot)).toString('base64url');
        summary = {
            uniqueIPs,
            countries,
            browsers,
            returningViews,
            hours,
            daily: daily.map(([views, unique, returning, bots], index) => ({
                unique, returning, bots, events: Object.fromEntries(activity[index]),
                date: new Date((day - index) * daySeconds * 1000).toISOString().slice(0, 10),
                views,
            })).reverse(),
            groups: Object.fromEntries(reportGroups.map((group, index) => [group, rankings[index]])),
        };
    }

    const total = snapshot.matches.reduce((sum, count) => sum + count, 0);
    const keys = visitKeys(day, snapshot.lengths.length);
    const entries = total ? await redis(['EVAL', readPage, keys.length, ...keys, offset, pageSize, device, ...snapshot.lengths, ...snapshot.matches]) : [];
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
    <link rel="stylesheet" href="/visitor-analytics.css?v=2">
    <link rel="stylesheet" href="/visitor-messages.css">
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
        <div data-visitor-log></div>
    </main>
    <script type="module">
        import { mountVisitorLog } from '/visitor-messages.js?v=2';

        const form = document.querySelector('[data-analytics-unlock]');
        const input = document.getElementById('password');
        const unlock = form.querySelector('button');
        function showUnlock() {
            form.hidden = false;
            input.focus();
        }
        const dashboard = mountVisitorLog(document.querySelector('[data-visitor-log]'), {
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
