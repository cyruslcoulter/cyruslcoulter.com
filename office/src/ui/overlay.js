// Minimal, architectural UI: a loading line, the entry prompt, a single-dot
// crosshair and an Escape menu. All styling lives in office.css.
import { QUALITY_ORDER } from '../config.js';

export class OfficeUI {
    constructor(root) {
        this.root = root;
        root.insertAdjacentHTML('beforeend', `
            <div class="o-dot" hidden></div>
            <section class="o-panel o-loading" aria-live="polite">
                <p class="o-eyebrow">Cyrus L Coulter</p>
                <h1>Office</h1>
                <div class="o-bar"><span></span></div>
                <p class="o-status">Preparing</p>
            </section>
            <section class="o-panel o-menu" hidden aria-label="Office menu">
                <p class="o-eyebrow">Office</p>
                <h1 data-title>Enter</h1>
                <p class="o-keys"><span>W A S D</span> move <span>Mouse</span> look <span>E</span> interact <span>Esc</span> menu</p>
                <div class="o-actions">
                    <button type="button" data-enter>Enter office</button>
                    <a href="/" data-leave>Back to site</a>
                </div>
                <details class="o-settings">
                    <summary>Settings</summary>
                    <label>Graphics
                        <select data-quality>${QUALITY_ORDER.map((q) => `<option value="${q}">${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}</select>
                    </label>
                    <label>Time of day
                        <select data-time><option value="day">Day</option><option value="evening">Evening</option><option value="night">Night</option></select>
                    </label>
                    <label>Mouse sensitivity
                        <input type="range" min="0.4" max="2.5" step="0.05" data-sensitivity>
                    </label>
                    <p class="o-perf" data-perf></p>
                </details>
            </section>
            <div class="o-stats" hidden></div>`);
        this.dot = root.querySelector('.o-dot');
        this.loading = root.querySelector('.o-loading');
        this.bar = root.querySelector('.o-bar span');
        this.status = root.querySelector('.o-status');
        this.menu = root.querySelector('.o-menu');
        this.stats = root.querySelector('.o-stats');
    }

    progress(fraction, label) {
        this.bar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, fraction))})`;
        if (label) this.status.textContent = label;
    }

    fail(message) {
        this.status.textContent = message;
        this.loading.classList.add('o-error');
        this.loading.insertAdjacentHTML('beforeend', '<a class="o-back" href="/">Back to site</a>');
    }

    showMenu(first) {
        this.loading.hidden = true;
        this.menu.hidden = false;
        this.dot.hidden = true;
        this.menu.querySelector('[data-title]').textContent = first ? 'Enter' : 'Paused';
        this.menu.querySelector('[data-enter]').textContent = first ? 'Enter office' : 'Resume';
    }

    hideMenu() {
        this.menu.hidden = true;
        this.dot.hidden = false;
    }

    bind({ onEnter, onQuality, onSensitivity, quality, sensitivity, time, onTime }) {
        const t = this.menu.querySelector('[data-time]');
        t.value = time;
        t.addEventListener('change', () => onTime(t.value));
        this.menu.querySelector('[data-enter]').addEventListener('click', onEnter);
        const q = this.menu.querySelector('[data-quality]');
        q.value = quality;
        q.addEventListener('change', () => onQuality(q.value));
        const s = this.menu.querySelector('[data-sensitivity]');
        s.value = sensitivity;
        s.addEventListener('input', () => onSensitivity(Number(s.value)));
    }

    setQuality(name) { this.menu.querySelector('[data-quality]').value = name; }
    setPerf(text) { this.menu.querySelector('[data-perf]').textContent = text; }
}
