// Minimal, architectural UI: a loading line, the entry prompt, a single-dot
// crosshair and an Escape menu. All styling lives in office.css.
import { LABELS } from '../weather/model.js';
import { QUALITY_ORDER } from '../config.js';

const ranges = [
    ['hours','Solar time',23.99,.01], ['rate','Clock speed',120,1],
    ['rain','Rain',1,.01], ['flakes','Snow',1,.01], ['cloud','Cloud cover',1,.01],
    ['fog','Fog density',1,.01], ['wind','Wind',26,.1], ['light','Daylight',1.5,.01],
];
function format(key,v) {
    if (key==='hours') return [Math.floor(v), Math.floor(v*60)%60].map(n=>String(n).padStart(2,'0')).join(':');
    if (key==='wind') return v.toFixed(1)+' m/s';
    if (key==='rate') return v+'×';
    return Math.round(v*100)+'%';
}

export class OfficeUI {
    constructor(root) {
        this.root = root;
        root.insertAdjacentHTML('beforeend', `
            <div class="o-dot" hidden></div>
            <div class="o-resume" hidden>Click to look around</div>
            <div class="o-prompt" aria-live="polite"><kbd>E</kbd><span></span><kbd class="o-alt" hidden>Q</kbd><span class="o-alt" hidden></span></div>
            <section class="o-panel o-loading" aria-live="polite">
                <p class="o-eyebrow">Cyrus L Coulter</p>
                <h1>Office</h1>
                <div class="o-bar"><span></span></div>
                <p class="o-status">Preparing</p>
            </section>
            <section class="o-panel o-menu" hidden aria-label="Office menu">
                <p class="o-eyebrow">Office</p>
                <h1 data-title>Enter</h1>
                <p class="o-keys"><span>W A S D</span> move <span>Mouse</span> look <span>E</span> interact <span>Q</span> power <span>Esc</span> menu</p>
                <div class="o-actions">
                    <button type="button" data-enter>Enter office</button>
                    <a href="/" data-leave>Return to website</a>
                </div>
                <details class="o-settings" data-section="settings">
                    <summary>Settings</summary>
                    <label>Mouse sensitivity
                        <input type="range" min="0.4" max="2.5" step="0.05" data-sensitivity>
                    </label>
                    <p class="o-perf">Weather, time, lights and displays are changed from the computer on the desk.</p>
                </details>
                <details class="o-settings" data-section="audio">
                    <summary>Audio</summary>
                    <label>Ambient volume <input data-volume type="range" min="0" max="1" step=".01"></label>
                </details>
                <details class="o-settings" data-section="graphics">
                    <summary>Graphics</summary>
                    <label>Quality
                        <select data-quality>${QUALITY_ORDER.map((q) => `<option value="${q}">${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}</select>
                    </label>
                    <label>Reduce lightning flashes <input type="checkbox" data-reduced checked></label>
                    <label>Full screen (Esc pauses and resumes) <input type="checkbox" data-fullscreen checked></label>
                    <p class="o-perf" data-perf></p>
                </details>
                <details class="o-settings o-weather" data-dev hidden>
                    <summary>Environment <span>Owner</span></summary>
                    <label>Weather <select data-weather>${Object.entries(LABELS).map(([k,v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
                    ${ranges.map(([key,name,max,step]) => `<label class="o-range">${name}
                        <input type="range" min="0" max="${max}" step="${step}" data-field="${key}"><output></output>
                    </label>`).join('')}
                    <form data-replay><label>Seed <input data-seed type="number" min="0" max="4294967295" step="1" required></label>
                         <button type="submit">Replay</button></form>
                    <p class="o-perf" data-air></p>
                    <button type="button" data-reset>Randomize visit</button>
                </details>
            </section>
            <div class="o-stats" hidden></div>`);
        this.dot = root.querySelector('.o-dot');
        this.loading = root.querySelector('.o-loading');
        this.bar = root.querySelector('.o-bar span');
        this.status = root.querySelector('.o-status');
        this.menu = root.querySelector('.o-menu');
        this.stats = root.querySelector('.o-stats');
        this.promptEl = root.querySelector('.o-prompt');
        this.resumeEl = root.querySelector('.o-resume');
        this.promptText = this.promptEl.querySelector('span');
        this.promptAlt = this.promptEl.querySelectorAll('.o-alt');
        // Diagnostics (seed replay, clock speed, raw weather fields) are development tools.
        if (new URLSearchParams(location.search).has('dev')) root.querySelector('[data-dev]').hidden = false;
    }

    /** Contextual "[E] …" prompt under the crosshair; null hides it. */
    prompt(label, alt = null) {
        const key = label + '|' + alt;
        if (key === this.lastPrompt) return;
        this.lastPrompt = key;
        if (label) {
            this.promptText.textContent = label;
            this.promptAlt.forEach((el) => { el.hidden = !alt; });
            if (alt) this.promptAlt[1].textContent = alt;
        }
        this.promptEl.classList.toggle('o-show', !!label);
    }

    /** Shown after Esc closes the menu, until a click re-captures the mouse. */
    awaitClick(on) { this.resumeEl.hidden = !on; }

    /** Hide the crosshair and prompt while a screen is in use. */
    setFocusMode(on) {
        this.dot.hidden = on || !this.menu.hidden;
        if (on) this.prompt(null);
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
        this.paused = !first;
        this.sync?.();
        this.loading.hidden = true;
        this.menu.hidden = false;
        this.dot.hidden = true;
        this.resumeEl.hidden = true;
        this.prompt(null);
        this.menu.querySelector('[data-title]').textContent = first ? 'Enter' : 'Paused';
        this.menu.querySelector('[data-enter]').textContent = first ? 'Enter office' : 'Resume';
    }

    hideMenu() {
        this.menu.hidden = true;
        this.dot.hidden = false;
    }

    bind({ onEnter, onQuality, onSensitivity, quality, sensitivity, environment, volume, onVolume, onReduced }) {
        const get = q => this.menu.querySelector(q);
        const vol=get('[data-volume]'), reduced=get('[data-reduced]'), weather=get('[data-weather]'), seed=get('[data-seed]');
        vol.value=volume;
        vol.oninput=()=>onVolume(+vol.value);
        reduced.checked=environment.reduced;
        reduced.onchange=()=>onReduced(reduced.checked);
        const sliders=[...this.menu.querySelectorAll('[data-field]')];
        this.sync = () => {
            const state=environment.state;
            weather.value=state.type;
            seed.value=state.seed;
            for (const input of sliders) {
                const key=input.dataset.field;
                if (input!==document.activeElement) input.value=state[key];
                input.nextElementSibling.value=format(key,state[key]);
            }
            get('[data-air]').textContent=`${Math.round(state.temperature)} °C · ${Math.round(100*state.humidity)}% RH · ${state.visibilityKm.toFixed(1)} km visibility`;
        };
        for (const input of sliders) input.oninput=()=>{
            environment.change(input.dataset.field,+input.value);
            this.sync();
        };
        weather.onchange=()=>{ environment.change('type',weather.value); this.sync(); };
        get('[data-replay]').onsubmit=e=>{ e.preventDefault(); environment.change('seed',+seed.value); this.sync(); };
        get('[data-reset]').onclick=()=>{ environment.change('random'); this.sync(); };
        get('.o-weather').ontoggle=()=>{ if (get('.o-weather').open) this.sync(); };
        this.menu.querySelector('[data-enter]').addEventListener('click', onEnter);
        const q = this.menu.querySelector('[data-quality]');
        q.value = quality;
        q.addEventListener('change', () => onQuality(q.value));
        const s = this.menu.querySelector('[data-sensitivity]');
        s.value = sensitivity;
        s.addEventListener('input', () => onSensitivity(Number(s.value)));
    }

    dispose() {
        this.sync = null;
        this.menu.remove();
        this.dot.remove();
        this.stats.remove();
        this.promptEl.remove();
        this.resumeEl.remove();
        this.loading.remove();
    }

    setQuality(name) { this.menu.querySelector('[data-quality]').value = name; }
    setPerf(text) { this.menu.querySelector('[data-perf]').textContent = text; }
}
