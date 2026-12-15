// Sample the already decoded wallpaper once per image/viewport. Never copy page
// content, embedded frames or text into the lens. Keep CSS blur as the base layer.
function sourcePixels(canvas, image, width, height, dimming) {
    const scale = Math.min(1, 1440 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.scale(canvas.width / width, canvas.height / height);
    if (image) {
        const zoom = Math.max(width / image.naturalWidth, height / image.naturalHeight);
        const w = image.naturalWidth * zoom;
        const h = image.naturalHeight * zoom;
        ctx.fillStyle = '#0a0a0a';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
        ctx.fillStyle = `rgba(10,10,10,${dimming})`;
    } else {
        // A sample spectrum in the editor when no wallpaper is installed.
        const spectrum = ctx.createLinearGradient(0, 0, width, height);
        for (const [i, value] of ['#513665', '#ed985e', '#9c6bd1', '#2761a7', '#76dfd0'].entries()) {
            spectrum.addColorStop(i / 4, value);
        }
        ctx.fillStyle = spectrum;
    }
    ctx.fillRect(0, 0, width, height);
    return {
        pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
        width: canvas.width, height: canvas.height, sx: canvas.width / width, sy: canvas.height / height,
    };
}

// Store the displacement field only along the four edges. A rounded bevel
// bends incoming rays towards the normal (air to glass, index 1.5).
function createLens(card, width, height, radius) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.className = 'glass-lens';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const depth = Math.min(17, radius * .72, 8 + Math.sqrt(width * height) / 42);
    const rim = Math.ceil(radius);
    const bands = [];
    function band(left, top, w, h) {
        const image = ctx.createImageData(w, h);
        const dx = new Float32Array(w * h);
        const dy = new Float32Array(w * h);
        for (let y = 0, n = 0; y < h; y++) {
            const cy = y + top + .5 - height / 2;
            const ny = Math.max(0, Math.abs(cy) - height / 2 + radius) * Math.sign(cy);
            for (let x = 0; x < w; x++, n++) {
                const cx = x + left + .5 - width / 2;
                const nx = Math.max(0, Math.abs(cx) - width / 2 + radius) * Math.sign(cx);
                const length = Math.sqrt(nx * nx + ny * ny);
                const distance = radius - length;
                if (distance < 0 || distance >= depth) continue;
                const slope = 1 - distance / depth;
                const incidence = Math.asin(slope);
                const bend = Math.tan(incidence - Math.asin(slope / 1.5));
                const offset = -depth * 2.7 * bend / length;
                dx[n] = offset * nx;
                dy[n] = offset * ny;
                image.data[n * 4 + 3] = 235 * slope * slope * (3 - 2 * slope);
            }
        }
        bands.push({ image, dx, dy, left, top });
    }
    band(0, 0, width, rim);
    band(0, height - rim, width, rim);
    band(0, rim, rim, height - rim * 2);
    band(width - rim, rim, rim, height - rim * 2);
    card.append(canvas);
    return { canvas, ctx, bands, width, height, radius };
}

function drawLens(lens, source, left, top, strength, opacity) {
    const { width, height, pixels, sx, sy } = source;
    lens.canvas.style.opacity = Math.min(1, strength * 2) * (1 - opacity);
    for (const band of lens.bands) {
        const { image, dx, dy } = band;
        const { data } = image;
        for (let y = 0, n = 0; y < image.height; y++) {
            const py = top + band.top + y + .5;
            for (let x = 0; x < image.width; x++, n++) {
                const i = n * 4;
                if (!data[i + 3]) continue;
                const px = left + band.left + x + .5;
                const u = Math.min(width - 1, Math.max(0, (px + strength * dx[n]) * sx)) | 0;
                const v = Math.min(height - 1, Math.max(0, (py + strength * dy[n]) * sy)) | 0;
                const index = (u + v * width) * 4;
                data[i] = pixels[index];
                data[i + 1] = pixels[index + 1];
                data[i + 2] = pixels[index + 2];
            }
        }
        lens.ctx.putImageData(image, band.left, band.top);
    }
}

// Semi-implicit spring integration. Small substeps keep fast taps stable even
// when a phone misses frames. Values settle exactly, so idle tiles cost no frames.
function spring() {
    return { value: 0, target: 0, velocity: 0 };
}

function advance(axis, seconds, stiffness, damping) {
    const steps = Math.ceil(seconds * 120);
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
        axis.velocity += ((axis.target - axis.value) * stiffness - damping * axis.velocity) * dt;
        axis.value += axis.velocity * dt;
    }
    if (Math.abs(axis.value - axis.target) > .001 || Math.abs(axis.velocity) > .01) return true;
    axis.value = axis.target;
    axis.velocity = 0;
    return false;
}

export function createGlass(grid, preview) {
    const sample = preview.querySelector('button');
    const spectrum = preview.querySelector('canvas');
    const wallpaper = document.getElementById('wallpaper');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const lenses = new Map();
    const active = new Map();
    const sources = new Map();
    let settings = { enabled: false };
    let frame = 0;
    let previousTime;
    let dirty = false;
    const flexing = new Set();
    let failed = false;

    function sourceFor(target, bounds) {
        const { width, height } = bounds;
        if (!width || !height || (!settings.image && target === wallpaper)) return null;
        const cached = sources.get(target);
        if (cached && cached.width === width && cached.height === height &&
            cached.image === settings.image && cached.dimming === settings.dimming) return cached.source;
        const canvas = target === preview ? spectrum : document.createElement('canvas');
        const source = sourcePixels(canvas, settings.image, width, height, settings.dimming);
        sources.set(target, { source, width, height, image: settings.image, dimming: settings.dimming });
        return source;
    }

    function removeLens(card) {
        lenses.get(card)?.canvas.remove();
        lenses.delete(card);
        card.style.removeProperty('--glass-shadow');
        card.style.removeProperty('--ambient-angle');
    }

    function paint(card, rect, width, height, scrolled, source, offset, radius) {
        if (!source || !settings.refraction || settings.opacity === 1 ||
            width < 60 || height < 60 || width * height > 1800000 || height > 4096 || scrolled) {
            removeLens(card);
            return;
        }
        let lens = lenses.get(card);
        if (!lens || lens.width !== width || lens.height !== height || lens.radius !== radius) {
            removeLens(card);
            lens = createLens(card, width, height, radius);
            if (!lens) return;
            lenses.set(card, lens);
        }
        const x = rect.left - offset.left + 1;
        const y = rect.top - offset.top + 1;
        const pressure = active.get(card)?.press.value || 0;
        const strength = settings.refraction * (1 + pressure * .35);
        const tilt = (y + height / 2) / offset.height - .5;
        const angle = -38 + (reduced.matches ? 0 : settings.motion * 35 * Math.max(-1, Math.min(1, tilt)));
        card.style.setProperty('--ambient-angle', angle.toFixed(1) + 'deg');
        drawLens(lens, source, x, y, strength, settings.opacity);
        // Brighter surrounds need more separation. Sample across the tile.
        const { pixels, sx, sy } = source;
        let light = 0;
        for (const fraction of [.2, .5, .8]) {
            const u = Math.max(0, Math.min(source.width - 1, Math.floor((x + width * fraction) * sx)));
            const v = Math.max(0, Math.min(source.height - 1, Math.floor((y + height / 2) * sy)));
            const i = 4 * (v * source.width + u);
            light += (pixels[i] * .21 + pixels[i+1] * .72 + pixels[i+2] * .07) / 765;
        }
        card.style.setProperty('--glass-shadow', (.2 + light * .32).toFixed(2));
    }

    function redraw() {
        if (!settings.preview && !lenses.size &&
            (!settings.image || !settings.refraction || settings.opacity === 1)) return;
        const bounds = wallpaper.getBoundingClientRect();
        const radius = Math.min(28, parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5);
        const source = settings.refraction && settings.opacity < 1 ? sourceFor(wallpaper, bounds) : null;
        const visible = new Map();
        function measure(card, rect) {
            visible.set(card, [rect, card.clientWidth, card.clientHeight, card.scrollTop || card.scrollLeft]);
        }
        for (const card of dirty ? grid.children : flexing) {
            if (!card.classList.contains('tile')) continue;
            const rect = card.getBoundingClientRect();
            if (rect.bottom >= -16 && rect.top <= bounds.height + 16) measure(card, rect);
        }
        const box = settings.preview ? preview.getBoundingClientRect() : null;
        if (box?.width && (dirty || flexing.has(sample))) measure(sample, sample.getBoundingClientRect());
        if (!box?.width) sources.delete(preview);
        if (dirty) {
            for (const card of lenses.keys()) if (!visible.has(card)) removeLens(card);
        }
        for (const [card, geometry] of visible) {
            if (card === sample) paint(card, ...geometry, sourceFor(preview, box), box, radius);
            else paint(card, ...geometry, source, bounds, radius);
        }
    }

    function schedule() {
        if (!frame && settings.enabled && !document.hidden) frame = requestAnimationFrame(tick);
    }

    function refresh() {
        dirty = true;
        schedule();
    }

    function clearMotion(card) {
        card.removeAttribute('data-glass-hover');
        card.removeAttribute('data-flex');
        for (const key of ['angle','energy','x','y','sx','sy','hover-x','hover-y','round']) {
            card.style.removeProperty('--glass-' + key);
        }
        card.style.removeProperty('--lift');
        active.delete(card);
    }

    function tick(now) {
        frame = 0;
        const seconds = Math.max(.001, Math.min(.05, (now - (previousTime ?? now - 16)) / 1000));
        previousTime = now;
        if ((dirty || flexing.size) && !failed) {
            try { redraw(); } catch {
                // An unreadable image or constrained canvas must not interrupt controls.
                failed = true;
                for (const card of lenses.keys()) removeLens(card);
            }
        }
        dirty = false;
        flexing.clear();
        let again = false;
        for (const [card, state] of active) {
            if (!card.isConnected || grid.classList.contains('tile-grid-dragging')) {
                clearMotion(card);
                continue;
            }
            const { x, y, light, press } = state;
            const flex = advance(press, seconds, 510, 26);
            const changes = [flex, advance(light, seconds, 340, 32),
                advance(x, seconds, 310, 30), advance(y, seconds, 310, 30)].some(Boolean);
            if (flex || state.flexing) flexing.add(card);
            state.flexing = flex;
            if (!changes && !light.value && !press.value) {
                clearMotion(card);
                continue;
            }
            again ||= changes;
            const energy = Math.min(1, light.value + .35 * press.value);
            const dx = x.value, dy = y.value;
            const style = card.style;
            style.setProperty('--glass-hover-x', (dx + 1) * state.width / 2 + 'px');
            style.setProperty('--glass-hover-y', (dy + 1) * state.height / 2 + 'px');
            style.setProperty('--glass-angle', (dx * 55 - dy * 32) * energy + 'deg');
            style.setProperty('--glass-energy', Math.max(0, energy));
            style.setProperty('--lift', (energy * 7 - press.value * 6) + 'px');
            if (!state.spill) {
                const pressure = press.value;
                card.toggleAttribute('data-flex', Boolean(pressure || energy));
                style.setProperty('--glass-x', (1.8 * energy + pressure) * dx + 'px');
                style.setProperty('--glass-y', energy * (1.6 * dy - 2) + 2 * pressure + 'px');
                style.setProperty('--glass-sx', 1 + (energy * 1.4 - pressure * 5) / state.width);
                style.setProperty('--glass-sy', 1 + (energy * 1.4 - pressure * 4) / state.height);
                style.setProperty('--glass-round', 4 * pressure + 'px');
            }
        }
        if (again || flexing.size) schedule();
        else previousTime = undefined;
    }

    function release(card, leave) {
        const state = active.get(card);
        if (!state) return;
        state.press.target = 0;
        state.pointer = null;
        state.light.target = leave ? 0 : .72 * settings.motion;
        if (leave) card.removeAttribute('data-glass-hover');
        schedule();
    }

    function illuminateNeighbors(origin, x, y) {
        // Let a short pulse spill across a gap without moving the neighboring tile.
        for (const card of grid.children) {
            if (card === origin || active.has(card) || !card.classList.contains('tile')) continue;
            const rect = card.getBoundingClientRect();
            const dx = x - rect.left, dy = y - rect.top;
            const distance = Math.hypot(Math.max(0, -dx, dx - rect.width), Math.max(0, -dy, dy - rect.height));
            if (distance >= 120) continue;
            const state = { spill: true, width: rect.width, height: rect.height,
                x: spring(), y: spring(), press: spring(), light: spring() };
            state.x.value = state.x.target = 2 * dx / rect.width - 1;
            state.y.value = state.y.target = 2 * dy / rect.height - 1;
            state.light.velocity = 23 * (1 - distance / 120) * settings.motion;
            active.set(card, state);
        }
    }

    function respond(event) {
        if (!settings.enabled || reduced.matches || !settings.motion || event.isPrimary === false ||
            grid.classList.contains('tile-grid-dragging')) return;
        const card = event.target.closest('.tile, .glass-sample');
        if (!card || card.classList.contains('tile-edit-mode')) return;
        const key = event.type === 'keydown';
        if (key && (event.repeat || !['Enter', ' '].includes(event.key) || !event.target.closest('a, button'))) return;
        const down = event.type === 'pointerdown' || key;
        if (!key && down && event.button !== 0) return;
        let state = active.get(card);
        if (!down && event.pointerType === 'touch' && state?.pointer !== event.pointerId) return;
        const rect = card.getBoundingClientRect();
        const norm = value => Math.max(-1, Math.min(1, value * 2 - 1));
        const x = key ? 0 : norm((event.clientX - rect.left) / rect.width);
        const y = key ? 0 : norm((event.clientY - rect.top) / rect.height);
        if (!state) {
            state = { x: spring(), y: spring(), press: spring(), light: spring() };
            state.x.value = x;
            state.y.value = y;
            active.set(card, state);
        }
        state.spill = false;
        state.width = card.offsetWidth;
        state.height = card.offsetHeight;
        state.x.target = x;
        state.y.target = y;
        if (down) {
            state.press.target = settings.motion;
            state.press.velocity = 16 * settings.motion;
            state.light.velocity = 13 * settings.motion;
            state.pointer = key ? event.key : event.pointerId;
            if (!key && card !== sample) illuminateNeighbors(card, event.clientX, event.clientY);
        }
        state.light.target = (state.press.target ? 1 : .72) * settings.motion;
        card.setAttribute('data-glass-hover', '');
        schedule();
    }

    function stopMotion() {
        for (const card of active.keys()) clearMotion(card);
        refresh();
    }
    for (const layer of [grid, preview]) {
        layer.addEventListener('keydown', respond);
        layer.addEventListener('pointermove', respond, { passive: true });
        layer.addEventListener('pointerdown', respond, { passive: true });
        layer.addEventListener('pointerout', event => {
            const card = event.target.closest('.tile, .glass-sample');
            if (card && !card.contains(event.relatedTarget)) release(card, true);
        });
    }
    for (const type of ['pointerup', 'pointercancel', 'keyup']) {
        window.addEventListener(type, event => {
            for (const [card, state] of active) {
                if (state.pointer === (event.key ?? event.pointerId)) release(card, type !== 'pointerup' || event.pointerType === 'touch');
            }
        }, { passive: true });
    }
    window.addEventListener('blur', stopMotion);
    document.addEventListener('visibilitychange', stopMotion);
    reduced.addEventListener('change', stopMotion);
    window.addEventListener('scroll', refresh, { passive: true });
    window.addEventListener('resize', refresh);
    grid.addEventListener('scroll', refresh, { passive: true, capture: true });
    new ResizeObserver(refresh).observe(preview);

    function reset() {
        cancelAnimationFrame(frame);
        flexing.clear();
        frame = 0;
        previousTime = undefined;
        for (const card of active.keys()) clearMotion(card);
        for (const card of lenses.keys()) removeLens(card);
    }
    return {
        reset,
        update(next) {
            if (settings.image !== next.image) {
                sources.clear();
                failed = false;
            }
            if (next.motion !== settings.motion || !next.preview && settings.preview) stopMotion();
            settings = next;
            if (next.enabled) refresh();
            else {
                reset();
                sources.clear();
            }
        },
    };
}
