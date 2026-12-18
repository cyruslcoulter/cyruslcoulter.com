/**
 * Where the homepage's tiles really are.
 *
 * The site places tiles with CSS grid plus owner-dragged positions, so rather than
 * re-implementing that layout, the real page is loaded once in an invisible,
 * same-origin iframe at a desktop size and each tile's box is read back. The page is
 * removed as soon as it has been measured. Framed pages are not counted as visits.
 */
export function layoutSignature(layout) {
    if (!layout) return null;
    return JSON.stringify([layout.tiles || [], layout.appearance || {}]);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function measureSite(width, height, { timeout = 20000 } = {}) {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    Object.assign(frame.style, {
        position: 'fixed', left: '-30000px', top: '0', width: width + 'px', height: height + 'px',
        border: '0', visibility: 'hidden', pointerEvents: 'none',
    });
    frame.src = '/';
    document.body.append(frame);
    try {
        await new Promise((resolve, reject) => {
            frame.addEventListener('load', resolve, { once: true });
            setTimeout(() => reject(new Error('site did not load')), timeout);
        });
        const doc = frame.contentDocument;
        // Tiles are placed while the page still shows its loading state; wait for the
        // final layout (at most a few seconds) so late fonts or artwork cannot shift them.
        for (let i = 0; i < 80 && doc.documentElement.hasAttribute('data-layout-loading'); i++) await wait(100);
        const tiles = [...doc.querySelectorAll('#grid > .tile')].map((el) => {
            const r = el.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height, radius: parseFloat(frame.contentWindow.getComputedStyle(el).borderTopLeftRadius) || 24 };
        }).filter((t) => t.w > 0 && t.h > 0);
        return { width, height, tiles };
    } finally {
        frame.remove();
    }
}
