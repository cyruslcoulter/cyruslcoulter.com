const number = new Intl.NumberFormat();
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function textNode(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    return element;
}

const dimensions = [
    ['sources', 'Referring sites'], ['pages', 'Landing pages'], ['locations', 'Cities'],
    ['countries', 'Countries'], ['regions', 'Regions'], ['devices', 'Devices'],
    ['browsers', 'Browsers'], ['systems', 'Operating systems'], ['recognition', 'New and returning'],
    ['navigation', 'Navigation type'], ['viewport', 'Window size'],
    ['campaign', 'Campaigns'], ['taggedSource', 'Tagged sources'], ['medium', 'Campaign media'],
];
const timeline = [
    ['views', 'Daily page views'], ['hours', 'Time of day'], ['unique', 'Daily unique IPs'],
    ['returning', 'Returning views'], ['bots', 'Bot views'],
];
const activity = [
    ['visible15', 'Visible for 15 seconds'], ['visible60', 'Visible for 1 minute'],
    ['scroll50', 'Scrolled halfway'], ['scroll90', 'Scrolled 90%'],
    ['link', 'Tile link clicks'], ['gallery', 'Gallery navigation'],
    ['instagram', 'Instagram reveals'], ['message', 'Message form opens'],
];
const reports = [
    ['Traffic', timeline], ['Breakdowns', dimensions],
    ['Engagement', [['actions', 'All interactions'], ['tiles', 'Tile interactions'], ...activity]],
];

function chartRows(summary, report, tileLabels) {
    const { daily, hours, groups } = summary;
    if (report === 'hours') return hours.map((views, hour) => [String(hour).padStart(2, '0') + ':00', views]);
    if (Object.hasOwn(groups, report)) return groups[report];
    if (report === 'actions') return activity.map(([key, name]) =>
        [name, daily.reduce((sum, row) => sum + (row.events[key] || 0), 0)]);
    if (report === 'tiles') {
        const counts = new Map();
        for (const day of daily) {
            for (const [name, count] of Object.entries(day.events)) {
                if (!name.startsWith('tile:')) continue;
                const id = name.slice(5);
                counts.set(id, (counts.get(id) || 0) + count);
            }
        }
        return Array.from(counts, ([id, value]) => [tileLabels.get(id) || 'Tile ' + id, value])
            .sort((a, b) => b[1] - a[1]);
    }
    return daily.map(day => [dayFormat.format(new Date(day.date)), day[report] ?? day.events[report] ?? 0]);
}

function drawTable(view, rows, label) {
    const table = document.createElement('table');
    const heading = table.createTHead().insertRow();
    heading.append(textNode('th', label), textNode('th', 'Count'));
    const body = table.createTBody();
    for (const [key, value] of rows) {
        body.insertRow().append(textNode('td', key), textNode('td', number.format(value)));
    }
    view.append(table);
}

function drawBars(view, rows) {
    const peak = Math.max(...rows.map(row => row[1]), 1);
    const list = document.createElement('ol');
    list.className = 'analytics-chart';
    for (const [label, value] of rows) {
        const item = document.createElement('li');
        const track = document.createElement('div');
        const bar = document.createElement('span');
        track.className = 'analytics-track';
        track.setAttribute('aria-hidden', 'true');
        bar.style.width = 100 * value / peak + '%';
        track.append(bar);
        item.append(textNode('span', label), track, textNode('strong', number.format(value)));
        list.append(item);
    }
    view.append(list);
}

function drawRing(view, rows) {
    const colors = ['#88ebc6', '#8cb7ff', '#b4a5fa', '#f6aabf', '#f5ca80', '#7ed6e2', '#c4d790', '#888c9a'];
    const sorted = rows.filter(row => row[1]).sort((a, b) => b[1] - a[1]);
    if (sorted.length > colors.length) {
        const rest = sorted.splice(colors.length - 1);
        sorted.push(['Remaining', rest.reduce((sum, row) => sum + row[1], 0)]);
    }
    const total = sorted.reduce((sum, row) => sum + row[1], 0);
    const pie = document.createElement('div');
    pie.className = 'report-ring';
    pie.setAttribute('aria-hidden', 'true');
    pie.append(textNode('strong', number.format(total)));
    const list = document.createElement('ol');
    const stops = [];
    let cursor = 0;
    sorted.forEach(([label, count], index) => {
        const share = 100 * count / total;
        stops.push(`${colors[index]} ${cursor}% ${cursor + share}%`);
        cursor += share;
        const item = document.createElement('li');
        item.style.setProperty('--key', colors[index]);
        item.append(textNode('span', label), textNode('strong', number.format(count)), textNode('span', share.toFixed(1) + '%'));
        list.append(item);
    });
    pie.style.background = `conic-gradient(${stops.join(',')})`;
    view.append(pie, list);
}

function drawLine(view, rows) {
    const graph = document.createElement('div');
    graph.className = 'report-line';
    const ceiling = Math.max(2, 2 * Math.ceil(Math.max(...rows.map(row => row[1])) / 2));
    const pointX = index => rows.length === 1 ? 50 : 100 * index / (rows.length - 1);
    const pointY = value => 100 - 100 * value / ceiling;
    const points = rows.map(([, value], i) => `${pointX(i)},${pointY(value)}`).join(' ');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(svg.namespaceURI, 'polyline');
    line.setAttribute('points', points);
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(line);
    graph.append(svg);
    for (const value of [0, ceiling / 2, ceiling]) {
        const tick = textNode('span', number.format(value));
        tick.style.top = pointY(value) + '%';
        graph.append(tick);
    }
    const caption = textNode('p', '');
    caption.className = 'report-caption';
    rows.forEach(([label, value], index) => {
        const point = document.createElement('button');
        point.type = 'button';
        point.style.left = pointX(index) + '%';
        point.style.top = pointY(value) + '%';
        const detail = label + ' · ' + number.format(value);
        point.setAttribute('aria-label', detail);
        const highlight = () => {
            caption.textContent = detail;
            graph.querySelector('[data-highlight]')?.removeAttribute('data-highlight');
            point.dataset.highlight = '';
        };
        for (const type of ['focus', 'pointerenter', 'click']) point.addEventListener(type, highlight);
        graph.append(point);
        if (index === rows.length - 1) highlight();
        if (index === 0 || index === Math.floor((rows.length - 1) / 2) || index === rows.length - 1) {
            const tick = textNode('time', label);
            tick.style.left = point.style.left;
            graph.append(tick);
        }
    });
    view.append(caption, graph);
}

function exportReport(rows, label, key) {
    // Treat labels from external sources as text when opened by a spreadsheet.
    const escape = value => '"' + String(value).replace(/^[\s=+\-@]/, "'$&").replaceAll('"', '""') + '"';
    const csv = [[label, 'Count'], ...rows].map(row => row.map(escape).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.download = `traffic-${key}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function mountReports(root, get) {
    const select = get('report');
    const chart = get('chart');
    const buttons = [...root.querySelectorAll('[data-view]')];
    const renderers = { line: drawLine, bars: drawBars, ring: drawRing, table: drawTable };
    for (const [label, items] of reports) {
        const group = document.createElement('optgroup');
        group.label = label;
        for (const [value, name] of items) group.append(new Option(name, value));
        select.append(group);
    }
    let summary;
    let rows;
    let chosen = 'line';
    const pref = 'cc.report.view';
    try {
        const [key, view] = JSON.parse(localStorage.getItem(pref));
        if ([...select.options].some(option => option.value === key)) select.value = key;
        if (Object.hasOwn(renderers, view)) chosen = view;
    } catch { /* Storage is optional. */ }

    function render() {
        if (!summary) return;
        const key = select.value;
        const chronological = !Object.hasOwn(summary.groups, key) && !['actions', 'tiles'].includes(key);
        const mode = chosen === 'line' && !chronological ? 'bars' : chosen;
        for (const button of buttons) {
            button.disabled = !chronological && button.dataset.view === 'line';
            button.setAttribute('aria-pressed', String(button.dataset.view === mode));
        }
        const labels = new Map();
        if (key === 'tiles') {
            for (const card of document.querySelectorAll('#grid [data-tile-id]')) {
                const name = card.querySelector('h2')?.textContent.trim();
                if (name) labels.set(card.dataset.tileId, name);
            }
        }
        rows = chartRows(summary, key, labels);
        const available = rows.some(row => row[1]);
        get('export').disabled = !rows.length;
        chart.replaceChildren();
        const view = document.createElement('div');
        view.className = 'report-view';
        if (available || mode === 'table' && rows.length) {
            view.dataset.mode = mode;
            renderers[mode](view, rows, select.selectedOptions[0].text);
        } else {
            view.append(textNode('p', 'No activity recorded for this selection.'));
        }
        chart.append(view);
        get('context').textContent = key === 'tiles'
            ? 'Link clicks, manual photo changes and Instagram reveals. Each tile counts once per page view. Names use the current layout.'
            : key === 'actions' || activity.some(([id]) => id === key)
                ? 'Counted once per action per page view, from the time tracking began. Extra analytics opt-outs are excluded.'
                : key === 'viewport' ? 'Narrow is under 768 px, medium is 768–1199 px, wide is 1200 px or more.'
                : key === 'hours' ? 'Page views by hour of day across the selected dates, in UTC.'
                : key === 'unique' ? 'Each day counts distinct IP addresses independently.'
                : key === 'bots' ? 'Identified by browser type. Some automated visits may be missed.'
                : chronological ? 'Daily counts in UTC. Today is still in progress.' : 'Page views across the selected dates.';
    }
    function setReport(key, view = chosen) {
        select.value = key;
        chosen = view;
        try { localStorage.setItem(pref, JSON.stringify([key, view])); } catch { /* Session only */ }
        render();
    }
    select.addEventListener('change', () => setReport(select.value));
    for (const button of buttons) button.addEventListener('click', () => setReport(select.value, button.dataset.view));
    get('export').addEventListener('click', () => {
        if (rows) exportReport(rows, select.selectedOptions[0].text, select.value);
    });
    return {
        update(data) { summary = data; render(); },
        clear() { summary = rows = null; chart.replaceChildren(); },
        select(key) {
            setReport(key);
            select.focus({ preventScroll: true });
            select.closest('section').scrollIntoView({ block: 'nearest' });
        },
    };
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
                        <option value="3">Last 3 days</option>
                        <option value="1">Today (UTC)</option>
                    </select>
                </label>
                <label>Device
                    <select data-device>
                        <option value="">All devices</option>
                        <option>Phone</option><option>Tablet</option><option>Desktop</option>
                        <option value="Bot">Bots</option><option>Unknown</option>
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
                <div><dt>Bot views</dt><dd data-bots></dd></div>
            </dl>
            <p class="analytics-note">IPs approximate visitors. Browser recognition covers eligible U.S. visits. Dates use UTC.</p>
            <section class="analytics-card">
                <div class="analytics-toolbar report-toolbar">
                    <label>Report<select data-report></select></label>
                    <div class="view-picker" role="group" aria-label="Display as">
                        <button type="button" data-view="line" title="Line graph for time series">Line</button>
                        <button type="button" data-view="bars">Bars</button>
                        <button type="button" data-view="ring">Ring</button>
                        <button type="button" data-view="table">Table</button>
                    </div>
                    <button type="button" data-export>Export CSV</button>
                </div>
                <div data-chart></div>
                <p class="analytics-note" data-context></p>
            </section>
            <div data-rankings class="analytics-rankings"></div>
            <section class="analytics-card">
                <div class="analytics-heading">
                    <h3>Individual visits</h3>
                    <label><input type="checkbox" data-extended> Show extra columns</label>
                </div>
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
                            <th scope="col">Navigation</th>
                            <th scope="col">Window size</th>
                            <th scope="col">Tagged source</th>
                            <th scope="col">Medium</th>
                            <th scope="col">Campaign</th>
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
    const device = get('device');
    const explorer = mountReports(root, get);
    get('extended').addEventListener('change', () => {
        visits.closest('table').toggleAttribute('data-expanded', get('extended').checked);
    });
    const rankings = get('rankings');
    const visits = get('visits');

    let password = '';
    let activeRequest = null;
    let snapshot = '';
    let shownDays = '7';
    let shownDevice = '';
    let offset = 0;
    let total = 0;
    let size = 50;

    function showStatus(message = '') {
        status.textContent = message;
        status.hidden = !message;
    }

    function updateButtons() {
        const busy = activeRequest !== null;
        device.disabled = days.disabled = refresh.disabled = busy;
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
        device.value = shownDevice = '';
        results.hidden = true;
        explorer.clear();
        rankings.replaceChildren();
        visits.replaceChildren();
        for (const field of ['total', 'unique', 'countries', 'browsers', 'returning', 'bots', 'page']) get(field).textContent = '';
        showStatus();
        updateButtons();
    }

    function renderSummary(summary) {
        get('total').textContent = number.format(total);
        get('unique').textContent = number.format(summary.uniqueIPs);
        get('countries').textContent = number.format(summary.countries);
        get('browsers').textContent = number.format(summary.browsers);
        get('returning').textContent = number.format(summary.returningViews);

        get('bots').textContent = number.format(summary.daily.reduce((total, row) => total + row.bots, 0));
        explorer.update(summary);
        const highlights = ['sources', 'locations', 'devices', 'browsers', 'systems', 'pages'];
        rankings.replaceChildren(...highlights.map(key => {
            const label = dimensions.find(([id]) => id === key)[1];
            const section = document.createElement('section');
            section.className = 'analytics-card';
            const list = document.createElement('ol');
            for (const [item, count] of summary.groups[key].slice(0, 5)) {
                const row = document.createElement('li');
                row.append(textNode('span', item), textNode('strong', number.format(count)));
                list.append(row);
            }
            const detail = textNode('button', label + ' ↗');
            detail.type = 'button';
            detail.addEventListener('click', () => explorer.select(key));
            section.append(detail, list);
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
                visit.ip, visit.navigation || '—', visit.viewport || '—', visit.taggedSource || '—',
                visit.medium || '—', visit.campaign || '—',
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

        const params = new URLSearchParams({ data: '1', days: days.value, device: device.value, offset: nextOffset });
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
                shownDevice = device.value;
                renderSummary(data.summary);
            }
            renderVisits(data.visits);
            results.hidden = false;
            showStatus();
            return true;
        } catch (error) {
            if (activeRequest === request) {
                days.value = shownDays;
                device.value = shownDevice;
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

    device.addEventListener('change', () => loadPage(0, true));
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
