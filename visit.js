(() => {
    // Pages shown inside another page (e.g. the office's wall display) are not visits.
    if (window.self !== window.top) return;
    const grid = document.getElementById('grid');
    const privateMode = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
    const seen = new Set();
    let active = false;
    let elapsed = 0;
    let started;
    let timer;

    function send(details) {
        fetch('/api/visitors', {
            method: 'POST', credentials: 'same-origin', keepalive: true, priority: 'low',
            referrerPolicy: 'origin', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(details),
        }).catch(() => {});
    }

    // At most one count per action and tile per page view. The server stores only
    // daily totals grouped by device, without a link back to individual visits.
    function count(...names) {
        if (!active || privateMode() || document.body.hasAttribute('data-editing') ||
            document.documentElement.hasAttribute('data-layout-loading')) return;
        const events = names.filter(name => !seen.has(name));
        if (!events.length) return;
        events.forEach(name => seen.add(name));
        send({ events });
    }

    function visibleTime() {
        clearTimeout(timer);
        const now = performance.now();
        if (started !== undefined) elapsed += now - started;
        started = undefined;
        if (!active || document.hidden || privateMode() || seen.has('visible60')) return;
        if (elapsed >= 60000) count('visible15', 'visible60');
        else if (elapsed >= 15000) count('visible15');
        if (elapsed >= 60000) return;
        started = now;
        timer = setTimeout(visibleTime, (elapsed < 15000 ? 15000 : 60000) - elapsed);
    }

    function recordVisit(restored = false) {
        seen.clear();
        elapsed = 0;
        started = undefined;
        active = !privateMode() && !document.body.hasAttribute('data-editing');
        const source = document.referrer ? new URL(document.referrer).hostname : '';
        const details = { id: crypto.randomUUID?.(), page: location.pathname, source, privacy: privateMode() };
        if (active) {
            const type = performance.getEntriesByType('navigation')[0]?.type;
            details.navigation = restored ? 'Restored' : type === 'reload' ? 'Reload' : type === 'back_forward' ? 'History' : 'Open';
            details.viewport = innerWidth < 768 ? 'Narrow' : innerWidth < 1200 ? 'Medium' : 'Wide';
            const tags = new URLSearchParams(location.search);
            for (const [name, tag] of [['campaign', 'utm_campaign'], ['medium', 'utm_medium'], ['taggedSource', 'utm_source']]) {
                const value = tags.get(tag);
                if (value && /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(value)) details[name] = value;
            }
        }
        send(details);
        if (!document.documentElement.hasAttribute('data-layout-loading')) visibleTime();
    }

    if (document.prerendering) {
        document.addEventListener('prerenderingchange', () => recordVisit(), { once: true });
    } else recordVisit();
    window.addEventListener('pageshow', event => { if (event.persisted) recordVisit(true); });
    window.addEventListener('pagehide', () => { active = false; clearTimeout(timer); });
    document.addEventListener('visibilitychange', visibleTime);
    document.addEventListener('dashboardready', visibleTime);
    document.getElementById('editBtn').addEventListener('click', () => {
        active = false;
        clearTimeout(timer);
    });
    window.addEventListener('scroll', () => {
        if (!active || seen.has('scroll90')) return;
        const distance = document.documentElement.scrollHeight - innerHeight;
        if (distance <= 0) return;
        if (scrollY >= distance * .9) count('scroll50', 'scroll90');
        else if (scrollY >= distance * .5) count('scroll50');
    }, { passive: true });

    function tileAction(event, name) {
        const tile = event.target.closest('[data-tile-id]');
        if (tile) count(name, 'tile:' + tile.dataset.tileId);
    }
    grid.addEventListener('click', event => {
        if (event.target.closest('a[href]')) tileAction(event, 'link');
        if (event.target.closest('.instagram-show')) tileAction(event, 'instagram');
    }, true);
    grid.addEventListener('galleryadvance', event => tileAction(event, 'gallery'));
    document.getElementById('messageLauncher').addEventListener('click', () => count('message'));
})();
