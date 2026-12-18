import { studioControls } from './light-controls.js';
import { CanvasScreen, THEME } from './canvas-ui.js';
import { LABELS } from '../weather/model.js';
import { QUALITY_ORDER } from '../config.js';

/**
 * The workstation. A small desktop on the primary (right) monitor: wallpaper, a top
 * bar with the local conditions, and a dock of applications. Applications are plain
 * objects in APPS ({ id, name, glyph, draw(ui, os, area) }); adding one is a single
 * entry. Everything they show and change is live office state reached through `os`
 * (the services object built in main.js); nothing here keeps a separate copy.
 */
export class Computer {
    constructor(os) {
        this.os = os;
        this.open = null;
        this.screen = new CanvasScreen(2048, 1152, (ui) => this.draw(ui));
        this.clock = 0;
    }

    get texture() { return this.screen.texture; }

    launch(id) { this.open = id; this.screen.invalidate(); }

    update(dt, active) {
        // Live readouts tick once a second while the computer is in use.
        this.clock += dt;
        if (active && this.clock > 1) { this.clock = 0; this.screen.invalidate(); }
        return this.screen.render();
    }

    draw(ui) {
        const { w, h } = ui;
        const os = this.os;
        // The wallpaper layer is drawn once per image/dim level and reused.
        const img = os.wallpaperImage(), dim = this.open ? 0.55 : 0.18;
        if (!this.bg || this.bgImg !== img || this.bgDim !== dim) {
            this.bg ??= Object.assign(document.createElement('canvas'), { width: w, height: h });
            const g = this.bg.getContext('2d');
            const saved = ui.ctx;
            ui.ctx = g;
            ui.cover(img, 0, 0, w, h, dim);
            ui.ctx = saved;
            this.bgImg = img; this.bgDim = dim;
        }
        ui.ctx.drawImage(this.bg, 0, 0);
        // Top bar.
        ui.rect(0, 0, w, 64, 'rgba(12,12,13,0.72)');
        ui.text('Office '+(os.room??1), 36, 42, { size: 26, weight: 600 });
        const s = os.environment.state;
        ui.text(`${LABELS[s.type] ?? ''}  ·  ${Math.round(s.temperature)} °C  ·  ${clock(s.hours)}`, w - 36, 42, { size: 26, color: THEME.dim, align: 'right' });
        if (this.open) {
            const app = APPS.find((a) => a.id === this.open);
            const x = 170, y = 120, aw = w - 340, ah = h - 300;
            ui.rect(x, y, aw, ah, 'rgba(18,18,20,0.94)', 18, THEME.line);
            ui.text(app.name, x + 56, y + 78, { size: 44, weight: 600 });
            ui.button('close', 'Close', x + aw - 196, y + 36, 140, 58, () => { this.open = null; });
            ui.rect(x + 56, y + 116, aw - 112, 2, THEME.line);
            app.draw(ui, os, { x: x + 56, y: y + 150, w: aw - 112, h: ah - 190 });
        } else {
            ui.text('Calder, 2046', 96, h - 300, { size: 30, color: 'rgba(236,235,232,0.7)' });
        }
        // Dock.
        const n = APPS.length, size = 132, gap = 26, dw = n * size + (n - 1) * gap + 56;
        const dx = (w - dw) / 2, dy = h - 190;
        ui.rect(dx, dy, dw, size + 44, 'rgba(14,14,15,0.66)', 28, THEME.line);
        APPS.forEach((a, i) => {
            const bx = dx + 28 + i * (size + gap), by = dy + 14;
            const hover = ui.region('app:' + a.id, bx, by, size, size + 16, { onClick: () => this.launch(a.id) });
            ui.rect(bx, by, size, size - 10, this.open === a.id ? 'rgba(236,235,232,0.92)' : hover ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.07)', 22);
            glyph(ui.ctx, a.glyph, bx + size / 2, by + (size - 10) / 2 - 8, this.open === a.id ? '#141416' : THEME.text);
            ui.text(a.name, bx + size / 2, by + size - 22, { size: 21, weight: 500, color: this.open === a.id ? '#141416' : THEME.dim, align: 'center' });
        });
        ui.text('Esc or click away from the screen to step back', w / 2, h - 18, { size: 20, color: 'rgba(236,235,232,0.45)', align: 'center' });
    }

    dispose() { this.screen.dispose(); }
}

const clock = (hours) => [Math.floor(hours), Math.floor(hours * 60) % 60].map((n) => String(n).padStart(2, '0')).join(':');

function section(ui, label, x, y) { ui.text(label.toUpperCase(), x, y, { size: 21, weight: 600, color: THEME.faint }); }

export const APPS = [
    {
        id: 'website', name: 'Website', glyph: 'globe',
        draw(ui, os, a) {
            const L = os.wallpaper.layout || {};
            const app = L.appearance || {};
            ui.text(app.title || 'Cyrus L Coulter', a.x, a.y + 60, { size: 52, weight: 600 });
            ui.text(app.subtitle || 'Personal Dashboard', a.x, a.y + 112, { size: 30, color: THEME.dim });
            ui.text(`${(L.tiles || []).filter((t) => !t.hidden).length} tiles published · background ${os.wallpaper.source ? 'photo' : 'solid'}`, a.x, a.y + 166, { size: 26, color: THEME.faint });
            const bw = 420, by = a.y + 240;
            ui.button('site-wall', os.wall.mode === 'website' ? 'Showing on wall display' : 'Show on wall display', a.x, by, bw, 72, () => os.wall.run('website'), { active: os.wall.mode === 'website' });
            ui.button('site-tab', 'Open in a new tab', a.x + bw + 24, by, bw, 72, () => os.site.openTab());
            ui.button('site-exit', 'Return to website', a.x + (bw + 24) * 2, by, bw, 72, () => os.site.exit(), { primary: true });
            ui.text('Your layout and background are read live from the published site and update when you publish.', a.x, by + 150, { size: 26, color: THEME.dim });
            ui.text(os.room===2?'Press E at the wall display to read the published layout.':'To browse the live site on the wall display, look at it and press E.', a.x, by + 196, { size: 26, color: THEME.dim });
        },
    },
    {
        id: 'lighting', name: 'Lighting', glyph: 'bulb',
        draw(ui, os, a) {
            if(studioControls(ui,os,a))return;
            const colW = (a.w - 80) / 2;
            os.lighting.zones.forEach(([id, label], i) => {
                const x = a.x + (i % 2) * (colW + 80), y = a.y + Math.floor(i / 2) * 150;
                ui.slider('light:' + id, label, os.lighting.get(id), x, y, colW, (v) => os.lighting.set(id, v), { format: (v) => (v < 0.01 ? 'Off' : Math.round(v * 100) + '%') });
            });
            const y2 = a.y + 320;
            ui.slider('tint', 'Electrochromic glass tint', os.lighting.tint(), a.x, y2, colW, (v) => os.lighting.setTint(v));
            ui.button('all-on', 'All lights on', a.x + colW + 80, y2 + 10, (colW - 24) / 2, 64, () => os.lighting.all(1));
            ui.button('all-off', 'All lights off', a.x + colW + 80 + (colW + 24) / 2, y2 + 10, (colW - 24) / 2, 64, () => os.lighting.all(0));
            ui.text('Also on the keypad by the entrance: E switches a zone, the scroll wheel dims it.', a.x, a.y + a.h - 20, { size: 24, color: THEME.faint });
        },
    },
    {
        id: 'displays', name: 'Displays', glyph: 'screen',
        draw(ui, os, a) {
            const room=os.displayRoom||os.room||1;
            if(os.walls)ui.choice('suite',room,[[1,'Office 1'],[2,'Office 2']],a.x+440,a.y-110,550,v=>os.displayRoom=v);
            const host=os.walls?.[room-1]||os.wall;
            const rows=room===2?os.displays.studio:os.displays.list;
            rows.forEach(([id, label], i) => {
                const d = os.displays.get(id);
                const y = a.y + i * 106;
                ui.toggle('pwr:' + id, label, d.on, a.x, y, 560, (v) => os.displays.power(id, v));
                ui.slider('bri:' + id, 'Brightness', d.brightness, a.x + 660, y - 6, a.w - 660, (v) => d.setOwnerBrightness(v));
            });
            const y = a.y + rows.length * 106 + 20;
            section(ui, 'Wall display', a.x, y);
            ui.choice('wall-mode', host.mode, [...host.apps.values()].map((p) => [p.id, p.name]), a.x, y + 24, 760, (v) => host.run(v));
            ui.button('wall-reset', 'Reset to wallpaper', a.x + 800, y + 24, 340, 56, () => host.reset());
        },
    },
    {
        id: 'environment', name: 'Environment', glyph: 'cloud',
        draw(ui, os, a) {
            const env = os.environment, s = env.state;
            section(ui, 'Weather', a.x, a.y + 10);
            ui.choice('wx', s.type, Object.entries(LABELS).map(([k, v]) => [k, v.replace('Partly cloudy', 'Partly').replace('Thunderstorm', 'Storm')]), a.x, a.y + 30, a.w, (v) => os.weather.setType(v), 23);
            ui.slider('time', 'Time of day', (os.weather.targetHours() % 24) / 24, a.x, a.y + 120, a.w * 0.62, (v) => os.weather.setHours(v * 24), { format: (v) => clock(v * 24), step: 0.5 / 24 });
            ui.button('now', 'Random conditions', a.x + a.w * 0.62 + 60, a.y + 138, a.w * 0.38 - 60, 64, () => os.weather.randomize());
            section(ui, 'Outside now', a.x, a.y + 270);
            const facts = [
                ['Temperature', `${Math.round(s.temperature)} °C`], ['Humidity', `${Math.round(s.humidity * 100)}%`],
                ['Visibility', `${s.visibilityKm.toFixed(1)} km`], ['Wind', `${s.wind.toFixed(1)} m/s`],
                ['Cloud cover', `${Math.round(s.cloud * 100)}%`], ['Solar time', clock(s.hours)],
            ];
            facts.forEach(([k, v], i) => {
                const x = a.x + (i % 3) * (a.w / 3), y = a.y + 330 + Math.floor(i / 3) * 90;
                ui.text(k, x, y, { size: 24, color: THEME.faint });
                ui.text(v, x, y + 44, { size: 36, weight: 500 });
            });
            ui.text('Changes blend over a few seconds. Each new visit still starts with random conditions.', a.x, a.y + a.h - 20, { size: 24, color: THEME.faint });
        },
    },
    {
        id: 'audio', name: 'Audio', glyph: 'speaker',
        draw(ui, os, a) {
            ui.slider('vol', 'Ambient volume', os.audio.volume(), a.x, a.y, a.w * 0.6, (v) => os.audio.setVolume(v));
            ui.toggle('mute', 'Mute', os.audio.volume() === 0, a.x, a.y + 120, a.w * 0.6, (m) => os.audio.setVolume(m ? 0 : 0.5));
            ui.text('City, weather, ventilation and the mechanical sounds of the room are all synthesised in the browser.', a.x, a.y + 260, { size: 26, color: THEME.dim });
        },
    },
    {
        id: 'system', name: 'System', glyph: 'chip',
        draw(ui, os, a) {
            const g = os.graphics;
            section(ui, 'Graphics quality', a.x, a.y + 10);
            ui.choice('q', g.quality(), QUALITY_ORDER.map((q) => [q, q[0].toUpperCase() + q.slice(1)]), a.x, a.y + 30, a.w * 0.56, (v) => g.setQuality(v));
            ui.toggle('reduced', 'Reduce lightning flashes', g.reduced(), a.x, a.y + 110, a.w * 0.56, (v) => g.setReduced(v));
            ui.slider('sens', 'Mouse sensitivity', (g.sensitivity() - 0.4) / 2.1, a.x, a.y + 190, a.w * 0.56, (v) => g.setSensitivity(0.4 + v * 2.1), { format: (v) => (0.4 + v * 2.1).toFixed(2) + '×' });
            if(os.suite?.ready)ui.toggle('fans','Animate PC fans',os.suite.fansOn,a.x,a.y+306,a.w*.56,v=>os.suite.fansOn=v);
            const info = os.system.info();
            const x = a.x + a.w * 0.62;
            section(ui, 'This session', x, a.y + 10);
            info.forEach(([k, v], i) => {
                ui.text(k, x, a.y + 66 + i * 52, { size: 23, color: THEME.faint });
                ui.text(v, a.x + a.w, a.y + 66 + i * 52, { size: 23, align: 'right', maxWidth: a.w * 0.24 });
            });
        },
    },
];

/** Simple line icons. */
function glyph(g, kind, x, y, color) {
    g.save();
    g.translate(x, y);
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    if (kind === 'globe') {
        g.arc(0, 0, 28, 0, Math.PI * 2); g.moveTo(-28, 0); g.lineTo(28, 0);
        g.ellipse(0, 0, 12, 28, 0, 0, Math.PI * 2);
    } else if (kind === 'bulb') {
        g.arc(0, -6, 20, Math.PI * 0.8, Math.PI * 2.2); g.lineTo(9, 22); g.lineTo(-9, 22); g.closePath();
        g.moveTo(-8, 30); g.lineTo(8, 30);
    } else if (kind === 'screen') {
        g.roundRect(-30, -22, 60, 38, 4); g.moveTo(-12, 28); g.lineTo(12, 28); g.moveTo(0, 16); g.lineTo(0, 28);
    } else if (kind === 'cloud') {
        g.arc(-10, 4, 14, Math.PI * 0.5, Math.PI * 1.5); g.arc(4, -6, 16, Math.PI, Math.PI * 2); g.arc(18, 6, 12, Math.PI * 1.5, Math.PI * 0.5); g.closePath();
    } else if (kind === 'speaker') {
        g.moveTo(-26, -8); g.lineTo(-14, -8); g.lineTo(0, -20); g.lineTo(0, 20); g.lineTo(-14, 8); g.lineTo(-26, 8); g.closePath();
        g.moveTo(10, -10); g.quadraticCurveTo(18, 0, 10, 10); g.moveTo(16, -18); g.quadraticCurveTo(30, 0, 16, 18);
    } else if (kind === 'chip') {
        g.roundRect(-18, -18, 36, 36, 4);
        for (const k of [-10, 0, 10]) { g.moveTo(k, -18); g.lineTo(k, -26); g.moveTo(k, 18); g.lineTo(k, 26); g.moveTo(-18, k); g.lineTo(-26, k); g.moveTo(18, k); g.lineTo(26, k); }
    }
    g.stroke();
    g.restore();
}
