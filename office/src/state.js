/**
 * Office state.
 *
 *  - Preferences (localStorage 'office-prefs'): graphics quality, volume, reduced
 *    flashes, mouse sensitivity. They persist between visits on this browser.
 *  - Session (sessionStorage, this tab only): where you were standing, the weather,
 *    lights, glass tint, door and displays. Saved only when leaving for a game, and
 *    restored only when a game sends you back, so every new visit still starts with
 *    fresh random conditions. Nothing here is ever written to the site's layout or
 *    background: the office only reads /api/layout.
 */
const PREFS = 'office-prefs';
const SESSION = 'office-session-state';
const RETURN = 'office-return';

export function readPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; }
}
export function writePrefs(p) {
    try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* private mode */ }
}

/** Save the room before navigating to a game and mark the tab for return. */
export function saveSession(state) {
    try {
        sessionStorage.setItem(SESSION, JSON.stringify({ ...state, savedAt: Date.now() }));
        sessionStorage.setItem(RETURN, '1');
    } catch { /* storage disabled: the office simply starts fresh */ }
}

/**
 * The saved room, if this load is a return from a game (within 12 h, the length of
 * an owner session; the games link back with ?return). Consumed once.
 */
export function takeSession() {
    try {
        const raw = sessionStorage.getItem(SESSION);
        sessionStorage.removeItem(RETURN);   // set again only when leaving for a game
        const url = new URL(location.href);
        if (!url.searchParams.has('return')) return null;
        url.searchParams.delete('return');
        history.replaceState(null, '', url.pathname + url.search + url.hash);
        if (!raw) return null;
        const s = JSON.parse(raw);
        sessionStorage.removeItem(SESSION);
        return Date.now() - s.savedAt < 12 * 3600e3 ? s : null;
    } catch { return null; }
}
