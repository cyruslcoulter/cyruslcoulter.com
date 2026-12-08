const groups = [
    ['sources', 'Top sources'],
    ['locations', 'Top locations'],
    ['devices', 'Devices'],
    ['browsers', 'Browsers'],
    ['systems', 'Operating systems'],
    ['pages', 'Top pages'],
];

const number = new Intl.NumberFormat();
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function textNode(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    return element;
}

export function mountVisitorAnalytics(root, { onLock, onUnauthorized } = {}) {
    root.classList.add('visitor-dashboard');
    root.innerHTML = `
        <p data-status class="analytics-status" role="status" hidden></p>
        <div data-results hidden>
            <div class="analytics-toolbar">
                <label>Period
                    <select data-days>
                        <option value="7">Last 7 days</option>
                        <option value="1">Today (UTC)</option>
                    </select>
                </label>
                <button type="button" data-refresh>Refresh</button>
                <button type="button" data-lock>Lock</button>
            </div>
            <dl class="analytics-stats">
                <div><dt>Page views</dt><dd data-total></dd></div>
                <div><dt>Unique IPs</dt><dd data-unique></dd></div>
                <div><dt>Countries</dt><dd data-countries></dd></div>
                <div><dt>Recognized browsers</dt><dd data-browsers></dd></div>
                <div><dt>Returning views</dt><dd data-returning></dd></div>
            </dl>
            <p class="analytics-note">Unique IPs approximate visitors. Browser counts cover U.S. traffic with browser recognition enabled.</p>
            <section class="analytics-card">
                <h3>Daily traffic (UTC)</h3>
                <ol data-chart class="analytics-chart"></ol>
            </section>
            <div data-rankings class="analytics-rankings"></div>
            <section class="analytics-card">
                <h3>Individual visits</h3>
                <div class="analytics-table-wrap" tabindex="0" role="region" aria-label="Individual visits">
                    <table>
                        <thead><tr>
                            <th scope="col">Time</th>
                            <th scope="col">Page</th>
                            <th scope="col">Source</th>
                            <th scope="col">Approximate location</th>
                            <th scope="col">Device</th>
                            <th scope="col">Browser</th>
                            <th scope="col">OS</th>
                            <th scope="col">Browser visit</th>
                            <th scope="col">IP address</th>
                        </tr></thead>
                        <tbody data-visits></tbody>
                    </table>
                </div>
                <div class="analytics-toolbar analytics-pagination">
                    <button type="button" data-prev>Previous</button>
                    <p data-page role="status"></p>
                    <button type="button" data-next>Next</button>
                </div>
            </section>
        </div>
    `;

    const get = name => root.querySelector(`[data-${name}]`);
    const status = get('status');
    const results = get('results');
    const days = get('days');
    const refresh = get('refresh');
    const previous = get('prev');
    const next = get('next');
    const chart = get('chart');
    const rankings = get('rankings');
    const visits = get('visits');

    let password = '';
    let activeRequest = null;
    let snapshot = '';
    let shownDays = '7';
    let offset = 0;
    let total = 0;
    let size = 50;

    function showStatus(message = '') {
        status.textContent = message;
        status.hidden = !message;
    }

    function updateButtons() {
        const busy = activeRequest !== null;
        days.disabled = refresh.disabled = busy;
        previous.disabled = busy || offset === 0;
        next.disabled = busy || offset + size >= total;
    }

    function close() {
        activeRequest?.abort();
        activeRequest = null;
        password = '';
        snapshot = '';
        offset = total = 0;
        days.value = shownDays = '7';
        results.hidden = true;
        chart.replaceChildren();
        rankings.replaceChildren();
        visits.replaceChildren();
        for (const field of ['total', 'unique', 'countries', 'browsers', 'returning', 'page']) get(field).textContent = '';
        showStatus();
        updateButtons();
    }

    function renderSummary(summary) {
        get('total').textContent = number.format(total);
        get('unique').textContent = number.format(summary.uniqueIPs);
        get('countries').textContent = number.format(summary.countries);
        get('browsers').textContent = number.format(summary.browsers);
        get('returning').textContent = number.format(summary.returningViews);

        const peak = Math.max(1, ...summary.daily.map(day => day.views));
        chart.replaceChildren(...summary.daily.map(({ date, views }) => {
            const item = document.createElement('li');
            const track = document.createElement('div');
            const bar = document.createElement('span');
            track.className = 'analytics-track';
            track.setAttribute('aria-hidden', 'true');
            bar.style.width = `${100 * views / peak}%`;
            track.append(bar);
            item.append(textNode('time', dayFormat.format(new Date(date))), track, textNode('strong', number.format(views)));
            item.firstChild.dateTime = date;
            return item;
        }));

        rankings.replaceChildren(...groups.map(([key, label]) => {
            const section = document.createElement('section');
            section.className = 'analytics-card';
            const list = document.createElement('ol');
            for (const [item, count] of summary.groups[key]) {
                const row = document.createElement('li');
                row.append(textNode('span', item), textNode('strong', number.format(count)));
                list.append(row);
            }
            section.append(textNode('h3', label), list);
            if (!list.children.length) list.append(textNode('li', 'No visits yet'));
            return section;
        }));
    }

    function renderVisits(entries) {
        visits.replaceChildren(...entries.map(visit => {
            const row = document.createElement('tr');
            const location = [visit.city, visit.region, visit.country].filter(Boolean).join(', ');
            const browser = [visit.browser, visit.browserVersion].filter(Boolean).join(' ');
            for (const value of [
                timeFormat.format(new Date(visit.time)), visit.page || '/', visit.source || 'Unavailable',
                location || 'Unknown', visit.device || 'Unknown', browser || 'Unknown', visit.os || 'Unknown',
                visit.returning === true ? 'Returning' : visit.returning === false ? 'New' : 'Unknown',
                visit.ip,
            ]) row.append(textNode('td', value));
            return row;
        }));
        get('page').textContent = entries.length
            ? `${number.format(offset + 1)}–${number.format(offset + entries.length)} of ${number.format(total)}`
            : 'No visits in this period';
    }

    async function loadPage(nextOffset = 0, fresh = false) {
        if (!password) return false;
        activeRequest?.abort();
        const request = new AbortController();
        activeRequest = request;
        updateButtons();
        showStatus('Loading visitor analytics…');

        const params = new URLSearchParams({ data: '1', days: days.value, offset: nextOffset });
        if (!fresh && snapshot) params.set('snapshot', snapshot);
        try {
            const response = await fetch('/api/visitors?' + params, {
                headers: { Authorization: 'Bearer ' + password },
                cache: 'no-store',
                redirect: 'error',
                signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
            });
            const data = await response.json();
            if (activeRequest !== request) return false;
            if (response.status === 409 && params.has('snapshot')) return loadPage(0, true);
            if (response.status === 401) {
                close();
                onUnauthorized?.();
                showStatus(data.error || 'Unlock the visitor log again.');
                return false;
            }
            if (!response.ok || !Array.isArray(data?.visits)) {
                throw new Error(data?.error || 'Visitor analytics could not be loaded.');
            }

            snapshot = data.snapshot;
            offset = data.offset;
            total = data.total;
            size = data.pageSize;
            if (data.summary) {
                shownDays = days.value;
                renderSummary(data.summary);
            }
            renderVisits(data.visits);
            results.hidden = false;
            showStatus();
            return true;
        } catch (error) {
            if (activeRequest === request) {
                days.value = shownDays;
                showStatus(error.message || 'Visitor analytics could not be loaded. Try Refresh.');
            }
            return false;
        } finally {
            if (activeRequest === request) {
                activeRequest = null;
                updateButtons();
            }
        }
    }

    days.addEventListener('change', () => loadPage(0, true));
    refresh.addEventListener('click', () => loadPage(0, true));
    previous.addEventListener('click', () => loadPage(offset - size));
    next.addEventListener('click', () => loadPage(offset + size));
    get('lock').addEventListener('click', () => {
        close();
        onLock?.();
    });
    updateButtons();

    return {
        open(value) {
            close();
            password = value;
            return loadPage(0, true);
        },
        close,
    };
}
