/**
 * The live website on the wall display.
 *
 * A WebGL texture cannot host a working web page, so while the owner is browsing,
 * the real homepage runs in a same-origin iframe placed exactly over the panel. The
 * camera faces the panel square-on (ScreenMode), so the panel projects to a plain
 * rectangle and the overlay lines up with the screen edges. The page is laid out at a
 * desktop width and scaled down, so it reads as the site rather than its phone layout.
 * Away from the screen the panel shows the drawn copy (WallHost 'website' app).
 */
import { SITE_WIDTH as PAGE_WIDTH } from './wall.js';

export class WebOverlay {
    constructor(root, { onEscape }) {
        this.root = root;
        this.onEscape = onEscape;
        this.box = null;
        this.hint = null;
    }

    get shown() { return !!this.box; }

    show(rect) {
        if (this.box) { this.place(rect); return; }
        const box = document.createElement('div');
        box.className = 'o-web';
        const frame = document.createElement('iframe');
        frame.title = 'cyruslcoulter.com';
        frame.src = '/';
        frame.addEventListener('load', () => this.loaded(frame));
        box.append(frame);
        const hint = document.createElement('div');
        hint.className = 'o-web-hint';
        hint.textContent = 'Esc or click outside the screen to step back';
        this.root.append(box, hint);
        this.box = box;
        this.frame = frame;
        this.hint = hint;
        this.place(rect);
        requestAnimationFrame(() => hint.classList.add('o-show'));
    }

    place(rect) {
        if (!this.box) return;
        this.rect = rect;
        const scale = rect.w / PAGE_WIDTH;
        Object.assign(this.box.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
        Object.assign(this.frame.style, { width: PAGE_WIDTH + 'px', height: rect.h / scale + 'px', transform: `scale(${scale})` });
        Object.assign(this.hint.style, { left: rect.x + rect.w / 2 + 'px', top: rect.y + rect.h + 14 + 'px' });
    }

    loaded(frame) {
        let win;
        try { win = frame.contentWindow; void win.location.pathname; } catch { return; }
        // Never nest the office (or a game) inside its own wall display.
        if (/^\/(office|arcade|solstice)/.test(win.location.pathname)) { win.location.replace('/'); return; }
        // Keys typed into the page stay in the page; Escape still steps back.
        win.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.onEscape(); });
        this.box?.classList.add('o-show');
    }

    hide() {
        if (!this.box) return;
        this.box.remove();
        this.hint.remove();
        this.box = this.frame = this.hint = null;
    }

    dispose() { this.hide(); }
}
