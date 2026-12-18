import * as THREE from 'three';

/**
 * Render-to-texture interface for physical screens.
 *
 * Why canvas rather than DOM overlays: the UI must be lit, reflected, occluded and
 * seen in perspective exactly like the screen it lives on. A 2D canvas drawn into a
 * texture does all of that for free; pointer input is mapped back by raycasting the
 * screen mesh and reading the hit UV. The canvas is only redrawn when something
 * changes (input, app state, a once-a-second clock), so idle screens cost nothing.
 *
 * Immediate-mode widgets: an app's draw(ui) calls ui.button / ui.slider / ui.toggle
 * etc. each time it is drawn; those calls register hit regions for the next input.
 */
export const THEME = {
    font: '"Inter", "Helvetica Neue", system-ui, sans-serif',
    bg: '#111113', panel: 'rgba(22,22,24,0.86)', line: 'rgba(255,255,255,0.09)',
    text: '#ecebe8', dim: '#9b9892', faint: '#6d6b67', accent: '#ecebe8', on: '#d9c7a3',
};

export class CanvasScreen {
    constructor(width, height, draw) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.w = width;
        this.h = height;
        this.ctx = this.canvas.getContext('2d');
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.colorSpace = THREE.SRGBColorSpace;
        this.texture.flipY = false;               // glTF screen UVs
        this.texture.anisotropy = 8;
        this.texture.generateMipmaps = true;
        this.texture.minFilter = THREE.LinearMipmapLinearFilter;
        this.drawFn = draw;
        this.regions = [];
        this.pointer = null;          // {x,y} in canvas px, or null when off-screen
        this.down = null;
        this.drag = null;
        this.dirty = true;
        this.cursor = false;          // draw an in-screen cursor (computer)
        this.hoverId = null;
    }

    invalidate() { this.dirty = true; }

    /** Redraw if needed; returns true if the texture changed. */
    render() {
        if (!this.dirty) return false;
        this.dirty = false;
        const g = this.ctx;
        this.regions = [];
        g.save();
        g.clearRect(0, 0, this.w, this.h);
        this.drawFn(this);
        g.restore();
        if (this.cursor && this.pointer) drawCursor(g, this.pointer.x, this.pointer.y, this.h / 1152);
        this.texture.needsUpdate = true;
        return true;
    }

    // ------------------------------------------------------------- input
    hitAt(x, y) {
        for (let i = this.regions.length - 1; i >= 0; i--) {
            const r = this.regions[i];
            if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
        }
        return null;
    }
    pointerMove(p) {
        this.pointer = p;
        if (this.drag && p) { this.drag.onDrag?.(p); this.invalidate(); return; }
        // Redraw (and re-upload the texture) only when the hovered control changes:
        // the system cursor is shown over the screen, so plain movement costs nothing.
        const id = p ? this.hitAt(p.x, p.y)?.id ?? null : null;
        if (id !== this.hoverId || this.cursor) { this.hoverId = id; this.invalidate(); }
    }
    pointerDown(p) {
        if (!p) return false;
        const r = this.hitAt(p.x, p.y);
        this.down = r;
        if (r?.onDrag) { this.drag = r; r.onDrag(p); }
        this.invalidate();
        return !!r;
    }
    pointerUp(p) {
        const r = p ? this.hitAt(p.x, p.y) : null;
        if (r && this.down && r.id === this.down.id && !this.drag) r.onClick?.();
        this.down = null;
        this.drag = null;
        this.invalidate();
    }
    wheel(delta) {
        const r = this.pointer && this.hitAt(this.pointer.x, this.pointer.y);
        if (r?.onWheel) { r.onWheel(delta); this.invalidate(); return true; }
        return false;
    }
    get hovering() { return this.pointer ? this.hitAt(this.pointer.x, this.pointer.y) : null; }

    // ------------------------------------------------------------ widgets
    font(size, weight = 400) { this.ctx.font = `${weight} ${size}px ${THEME.font}`; }

    text(str, x, y, { size = 28, weight = 400, color = THEME.text, align = 'left', baseline = 'alphabetic', maxWidth } = {}) {
        const g = this.ctx;
        this.font(size, weight);
        g.fillStyle = color;
        g.textAlign = align;
        g.textBaseline = baseline;
        g.fillText(str, x, y, maxWidth);
    }

    rect(x, y, w, h, fill, r = 0, stroke) {
        const g = this.ctx;
        g.beginPath();
        g.roundRect(x, y, w, h, r);
        if (fill) { g.fillStyle = fill; g.fill(); }
        if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); }
    }

    region(id, x, y, w, h, handlers) {
        const r = { id, x, y, w, h, ...handlers };
        this.regions.push(r);
        return this.pointer && this.pointer.x >= x && this.pointer.x <= x + w && this.pointer.y >= y && this.pointer.y <= y + h;
    }

    button(id, label, x, y, w, h, onClick, { primary = false, active = false, size = 26 } = {}) {
        const hover = this.region(id, x, y, w, h, { onClick });
        const pressed = this.down?.id === id;
        const fill = primary || active ? (pressed ? '#d6d4cf' : THEME.accent) : pressed ? 'rgba(255,255,255,0.16)' : hover ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.05)';
        this.rect(x, y, w, h, fill, 6, primary || active ? null : THEME.line);
        this.text(label, x + w / 2, y + h / 2 + 1, { size, weight: 500, color: primary || active ? '#111113' : THEME.text, align: 'center', baseline: 'middle' });
    }

    /** Horizontal slider 0..1. Drag or scroll to adjust. */
    slider(id, label, value, x, y, w, onChange, { format = (v) => Math.round(v * 100) + '%', step = 0.05 } = {}) {
        const trackY = y + 48;
        const set = (p) => onChange(Math.min(1, Math.max(0, (p.x - x) / w)));
        this.region(id, x - 10, y, w + 20, 76, { onDrag: set, onWheel: (d) => onChange(Math.min(1, Math.max(0, value - Math.sign(d) * step))) });
        this.text(label, x, y + 24, { size: 26, color: THEME.dim });
        this.text(format(value), x + w, y + 24, { size: 26, color: THEME.text, align: 'right' });
        this.rect(x, trackY, w, 6, 'rgba(255,255,255,0.12)', 3);
        this.rect(x, trackY, Math.max(6, w * value), 6, THEME.accent, 3);
        const g = this.ctx;
        g.beginPath();
        g.arc(x + w * value, trackY + 3, this.drag?.id === id ? 15 : 12, 0, Math.PI * 2);
        g.fillStyle = THEME.accent;
        g.fill();
    }

    toggle(id, label, on, x, y, w, onChange, detail) {
        const hover = this.region(id, x, y, w, 64, { onClick: () => onChange(!on) });
        if (hover) this.rect(x - 14, y, w + 28, 64, 'rgba(255,255,255,0.04)', 6);
        this.text(label, x, y + 40, { size: 28 });
        if (detail) this.text(detail, x + w - 110, y + 40, { size: 24, color: THEME.faint, align: 'right' });
        const sx = x + w - 84, sy = y + 16;
        this.rect(sx, sy, 84, 34, on ? THEME.on : 'rgba(255,255,255,0.14)', 17);
        const g = this.ctx;
        g.beginPath();
        g.arc(on ? sx + 67 : sx + 17, sy + 17, 13, 0, Math.PI * 2);
        g.fillStyle = on ? '#1a1814' : '#d8d6d1';
        g.fill();
    }

    /** Segmented choice. options: [[value,label],...] */
    choice(id, value, options, x, y, w, onChange, size = 24) {
        const n = options.length, cw = w / n;
        this.rect(x, y, w, 56, 'rgba(255,255,255,0.04)', 8, THEME.line);
        options.forEach(([v, label], i) => {
            const bx = x + i * cw;
            const hover = this.region(id + ':' + v, bx, y, cw, 56, { onClick: () => onChange(v) });
            if (v === value) this.rect(bx + 4, y + 4, cw - 8, 48, THEME.accent, 6);
            else if (hover) this.rect(bx + 4, y + 4, cw - 8, 48, 'rgba(255,255,255,0.07)', 6);
            this.text(label, bx + cw / 2, y + 29, { size, weight: 500, color: v === value ? '#111113' : THEME.text, align: 'center', baseline: 'middle' });
        });
    }

    /** Draw an image covering a rect (object-fit: cover). */
    cover(img, x, y, w, h, dim = 0) {
        const g = this.ctx;
        if (!img?.width) { this.rect(x, y, w, h, '#0a0a0a'); return; }
        const ia = img.width / img.height, ra = w / h;
        let sw = img.width, sh = img.height, sx = 0, sy = 0;
        if (ia > ra) { sw = img.height * ra; sx = (img.width - sw) / 2; } else { sh = img.width / ra; sy = (img.height - sh) / 2; }
        g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
        if (dim > 0) { g.fillStyle = `rgba(10,10,10,${dim})`; g.fillRect(x, y, w, h); }
    }

    dispose() { this.texture.dispose(); }
}

function drawCursor(g, x, y, s) {
    g.save();
    g.translate(x, y);
    g.scale(s * 1.6, s * 1.6);
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(0, 22); g.lineTo(6, 17); g.lineTo(10, 26); g.lineTo(14, 24); g.lineTo(10, 15.5); g.lineTo(17, 15.5);
    g.closePath();
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#111';
    g.lineWidth = 1.4;
    g.fill();
    g.stroke();
    g.restore();
}

/** Wrap text into lines that fit maxWidth (uses the current ctx font). */
export function wrapLines(g, text, maxWidth, maxLines = 6) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
        const t = line ? line + ' ' + w : w;
        if (g.measureText(t).width > maxWidth && line) { lines.push(line); line = w; if (lines.length >= maxLines) break; } else line = t;
    }
    if (line && lines.length < maxLines) lines.push(line);
    return lines;
}
