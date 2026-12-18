import { SCENES } from '../world/hex-panels.js';

/**
 * Control card for the hexagon light panels, shown beside the cluster while the
 * camera faces it (ScreenMode overlay). Power, brightness, scenes, a custom colour
 * and motion; every change lands on the panels straight away.
 */
const QUICK = ['#ff2a2a', '#ff7a1a', '#ffd23a', '#3ae06a', '#18d0d0', '#2a6bff', '#8a3dff', '#ff3dc8'];

export class HexControl {
    constructor(root, hex) {
        this.root = root;
        this.hex = hex;
        this.card = null;
    }

    get shown() { return !!this.card; }

    show(rect) {
        if (this.card) { this.place(rect); return; }
        const card = document.createElement('section');
        card.className = 'o-hex';
        card.setAttribute('aria-label', 'Light panel controls');
        card.innerHTML = `
            <header><div><p class="o-eyebrow">Studio</p><h2>Light panels</h2></div>
                <label class="o-switch" title="Power"><input type="checkbox" data-k="on"><span></span></label></header>
            <label class="o-hex-row"><span>Brightness</span><output data-o="brightness"></output></label>
            <input type="range" min="1" max="100" data-k="brightness">
            <p class="o-hex-label">Scenes</p>
            <div class="o-hex-scenes">${SCENES.map((x) => `<button type="button" data-scene="${x.id}">
                <i style="background:${x.colors.length > 1 ? `linear-gradient(135deg,${x.colors.join(',')})` : x.colors[0]}"></i>${x.name}</button>`).join('')}</div>
            <p class="o-hex-label">Colour</p>
            <div class="o-hex-colours">${QUICK.map((c) => `<button type="button" data-colour="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}
                <label class="o-hex-pick" title="Pick any colour"><input type="color" data-k="custom"><span>Custom</span></label></div>
            <p class="o-hex-label">Motion</p>
            <div class="o-seg"><button type="button" data-motion="still">Still</button><button type="button" data-motion="flow">Flow</button></div>
            <label class="o-hex-row o-hex-speed"><span>Speed</span><input type="range" min="0" max="100" data-k="speed"></label>
            <p class="o-hex-hint">Esc or click outside to step back</p>`;
        const $ = (q) => card.querySelector(q);
        $('[data-k=on]').addEventListener('change', (e) => this.hex.set({ on: e.target.checked }));
        $('[data-k=brightness]').addEventListener('input', (e) => this.hex.set({ brightness: e.target.value / 100, on: true }));
        $('[data-k=speed]').addEventListener('input', (e) => this.hex.set({ speed: e.target.value / 100 }));
        $('[data-k=custom]').addEventListener('input', (e) => this.hex.set({ custom: e.target.value, scene: 'custom', on: true }));
        card.querySelectorAll('[data-scene]').forEach((b) => b.addEventListener('click', () => this.hex.set({ scene: b.dataset.scene, on: true })));
        card.querySelectorAll('[data-colour]').forEach((b) => b.addEventListener('click', () => this.hex.set({ custom: b.dataset.colour, scene: 'custom', on: true })));
        card.querySelectorAll('[data-motion]').forEach((b) => b.addEventListener('click', () => this.hex.set({ motion: b.dataset.motion })));
        // Keys typed here (the colour field, sliders) stay out of the walking controls.
        card.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
        card.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
        this.root.append(card);
        this.card = card;
        this.off = this.hex.onChange(() => this.sync());
        this.sync();
        this.place(rect);
        requestAnimationFrame(() => card.classList.add('o-show'));
    }

    sync() {
        const c = this.card, s = this.hex.state;
        if (!c) return;
        c.querySelector('[data-k=on]').checked = s.on;
        c.querySelector('[data-k=brightness]').value = Math.round(s.brightness * 100);
        c.querySelector('[data-o=brightness]').textContent = Math.round(s.brightness * 100) + '%';
        c.querySelector('[data-k=speed]').value = Math.round(s.speed * 100);
        c.querySelector('[data-k=custom]').value = s.custom;
        c.querySelectorAll('[data-scene]').forEach((b) => b.classList.toggle('o-on', s.scene === b.dataset.scene));
        c.querySelectorAll('[data-colour]').forEach((b) => b.classList.toggle('o-on', s.scene === 'custom' && s.custom.toLowerCase() === b.dataset.colour));
        c.querySelector('.o-hex-pick').classList.toggle('o-on', s.scene === 'custom' && !QUICK.includes(s.custom.toLowerCase()));
        c.querySelectorAll('[data-motion]').forEach((b) => b.classList.toggle('o-on', s.motion === b.dataset.motion));
        c.querySelector('.o-hex-speed').hidden = s.motion !== 'flow';
        c.classList.toggle('o-off', !s.on);
    }

    /** Beside the cluster: the frame rect has the panels on its left part. */
    place(rect) {
        if (!this.card) return;
        const w = Math.min(340, window.innerWidth - 32);
        const left = Math.max(16, Math.min(window.innerWidth - w - 16, rect.x + rect.w - w - Math.max(0, rect.w * 0.04)));
        const top = Math.max(16, Math.min(window.innerHeight - this.card.offsetHeight - 16, rect.y + rect.h / 2 - this.card.offsetHeight / 2));
        Object.assign(this.card.style, { left: left + 'px', top: top + 'px', width: w + 'px' });
    }

    hide() {
        if (!this.card) return;
        this.off?.();
        this.card.remove();
        this.card = null;
    }

    dispose() { this.hide(); }
}
