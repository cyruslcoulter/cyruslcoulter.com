import { CanvasScreen, THEME, wrapLines } from './canvas-ui.js';

/**
 * The wall display as an application host.
 *
 * An app is a plain object registered with `host.register(app)`:
 *   { id, name, create(host) -> { texture, update?(dt) -> void, dispose() } }
 * The host shows one app at a time on the 98-inch panel; "wallpaper" is the built-in
 * default (the site background via DisplaySystem). New content types (photography,
 * media, visualisations, games) are added by registering apps — no changes to the
 * room, the display or the host are needed.
 */
export class WallHost {
    constructor(displays, id = 'wall') {
        this.displays = displays;
        this.id = id;
        this.apps = new Map();
        this.active = null;      // { id, instance }
        this.register({ id: 'wallpaper', name: 'Wallpaper', create: () => null });
        this.register(websiteApp(displays));
    }

    get display() { return this.displays.get(this.id); }
    get mode() { return this.active?.id ?? 'wallpaper'; }

    register(app) { this.apps.set(app.id, app); }

    run(id) {
        if (id === this.mode) return;
        this.active?.instance?.dispose?.();
        this.active = null;
        const app = this.apps.get(id);
        if (!app || id === 'wallpaper') { this.displays.showWallpaper(this.id); return; }
        const instance = app.create(this);
        this.active = { id, instance };
        const d = this.display;
        d.app = id;
        d.setSource(instance.texture, { gain: 1, fit: false });
        d.setPower(true);
        d.emit();
    }

    /** Return to the default wallpaper. */
    reset() { this.run('wallpaper'); }

    update(dt) { this.active?.instance?.update?.(dt); }

    dispose() { this.active?.instance?.dispose?.(); this.active = null; }
}

const TILE_COLORS = { 'text-emerald-400': '#34d399', 'text-blue-400': '#60a5fa', 'text-orange-400': '#fb923c', 'text-zinc-400': '#a1a1aa' };

/** Strip the site's light markdown ([label](<url>), **bold**) to plain text. */
function plain(text = '') {
    return String(text).replace(/\[([^\]]+)\]\(<?[^)>]+>?\)/g, '$1').replace(/[*_`#>]/g, '').trim();
}

/**
 * The idle picture of the website on the wall (the live, clickable page takes over
 * while browsing; see WebOverlay). A faithful rendering of the landing page: the published
 * wallpaper (with its dimming), the page title and subtitle, and the tile grid in
 * its saved order and sizes. It redraws when the owner publishes a new layout.
 */
function websiteApp(displays) {
    return {
        id: 'website',
        name: 'Website',
        create() {
            const screen = new CanvasScreen(2560, 1440, (ui) => drawSite(ui, displays.wallpaper));
            const off = displays.wallpaper.onChange(() => screen.invalidate());
            displays.wallpaper.emitLayout = () => screen.invalidate();
            screen.render();
            return {
                texture: screen.texture,
                update() { screen.render(); },
                dispose() { off(); displays.wallpaper.emitLayout = null; screen.dispose(); },
            };
        },
    };
}

function drawSite(ui, wallpaper) {
    const { w, h } = ui;
    const layout = wallpaper.layout || {};
    const img = wallpaper.texture?.image;
    ui.rect(0, 0, w, h, '#0a0a0a');
    if (img?.width > 16) ui.cover(img, 0, 0, w, h, wallpaper.dimming);
    const app = layout.appearance || {};
    const pad = 150, maxW = Math.min(w - pad * 2, 1840);
    const x0 = (w - maxW) / 2;
    let y = 190;
    if (app.title !== '' && (app.title || 'Cyrus L Coulter')) {
        ui.text(app.title || 'Cyrus L Coulter', x0, y, { size: 92, weight: 700 });
        y += 66;
    }
    if (app.subtitle !== '') { ui.text(app.subtitle || 'Personal Dashboard', x0, y, { size: 40, color: '#71717a' }); y += 80; }
    // Three-column grid in saved order; w/h are column / row spans.
    const tiles = (layout.tiles || []).filter((t) => !t.hidden);
    const cols = 3, gap = 36, cw = (maxW - gap * (cols - 1)) / cols, rh = 190;
    const filled = [];
    const fits = (c, r, sw, sh) => {
        if (c + sw > cols) return false;
        for (let i = 0; i < sw; i++) for (let j = 0; j < sh; j++) if (filled[(r + j) * cols + c + i]) return false;
        return true;
    };
    const op = (app.tileOpacity ?? 100) / 100;
    for (const t of tiles) {
        const sw = Math.min(cols, t.w || 1), sh = Math.min(4, t.h || 1);
        let c = 0, r = 0;
        while (!fits(c, r, sw, sh)) { c++; if (c >= cols) { c = 0; r++; } if (r > 40) break; }
        for (let i = 0; i < sw; i++) for (let j = 0; j < sh; j++) filled[(r + j) * cols + c + i] = true;
        const tx = x0 + c * (cw + gap), ty = y + r * (rh + gap), tw = sw * cw + (sw - 1) * gap, th = sh * rh + (sh - 1) * gap;
        if (ty > h - 60) continue;
        ui.rect(tx, ty, tw, th, `rgba(22,22,22,${0.86 * op})`, 22, 'rgba(255,255,255,0.08)');
        ui.text(plain(t.title).toUpperCase(), tx + 40, ty + 62, { size: 26, weight: 600, color: TILE_COLORS[t.color] || '#a1a1aa' });
        ui.font(38, 500);
        const lines = wrapLines(ui.ctx, plain(t.content), tw - 80, Math.max(1, Math.floor((th - 110) / 50)));
        lines.forEach((l, k) => ui.text(l, tx + 40, ty + 122 + k * 50, { size: 38, weight: 500, color: '#ededed' }));
    }
    ui.text('cyruslcoulter.com', w - 80, h - 60, { size: 26, color: THEME.faint, align: 'right' });
}
