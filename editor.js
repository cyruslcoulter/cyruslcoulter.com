// These tools are loaded only after opening Edit Layout.
const icons = {
    design: 'M4 4h6.5v6.5H4zM13.5 13.5H20V20h-6.5zM17 4.5h.01M20 7h.01M17 9.5h.01M14 7h.01M4.5 17h.01M7 14h.01M9.5 17h.01M7 20h.01',
    style: 'M12 3a9 9 0 0 0 0 18c4 0 0-5 4-5 8 0 6-13-4-13ZM7 11h.1M10 7h.1M15 8h.1M17 12h.1',
    text: 'M4 7V4h16v3M12 4v16M8 20h8',
    link: 'M9 15l6-6M8 10l-3 3a4.25 4.25 0 0 0 6 6l3-3M10 8l3-3a4.25 4.25 0 0 1 6 6l-3 3',
    photos: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-6 5 6M8 7h.1',
    instagram: 'M8 3h8q5 0 5 5v8q0 5-5 5H8q-5 0-5-5V8q0-5 5-5ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM17 7h.1',
    visibility: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    edit: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7ZM13 15h4v4h-4Z',
    copy: 'M9 9h11v12H9zM15 6V3H4v12h2',
    mobile: 'M7 2h10q1 0 1 2v16q0 2-1 2H7q-1 0-1-2V4q0-2 1-2ZM11 18h2',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
    chart: 'M4 20V9M12 20V4M20 20v-7',
    undo: 'M9 4 3 10l6 6M3 10h11q7 0 7 7v2',
    check: 'M4 12l5 5L20 6',
    add: 'M12 4v16M4 12h16',
};

function icon(name) {
    return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="${icons[name]}"/></svg>`;
}

function parseColor(value) {
    const hex = /^#?([a-f\d]{3}|[a-f\d]{6})$/i.exec(value.trim())?.[1];
    if (hex) return '#' + (hex.length === 3 ? [...hex].map(x => x + x).join('') : hex).toLowerCase();
    const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(value.trim());
    if (!rgb || rgb.slice(1).some(v => Number(v) > 255)) return null;
    return '#' + rgb.slice(1).map(v => Number(v).toString(16).padStart(2, '0')).join('');
}

const presets = ['#fafafa', '#a1a1aa', '#161616', '#f87171', '#fbbf24', '#6ee7b7', '#60a5fa', '#c4b5fd'];
const storageKey = 'cc.editor.colors';
let recent = [];
function remember(color) {
    recent = [color, ...recent.filter(c => c !== color)].slice(0, 8);
    try { localStorage.setItem(storageKey, JSON.stringify(recent)); } catch { /* Session only */ }
}

function mountColor(row) {
    const picker = row.querySelector('input[type=color]');
    const label = row.querySelector('label');
    const name = label.textContent.trim();
    const reset = row.querySelector('button') || document.createElement('button');
    if (!reset.parentElement) {
        reset.type = 'button';
        reset.setAttribute('aria-label', 'Reset tile color');
        reset.addEventListener('click', () => pick('#161616'));
    }
    reset.textContent = 'Reset';
    picker.id = picker.name + 'Picker';
    label.htmlFor = picker.id;
    label.className = '';
    picker.className = '';
    const tools = document.createElement('div');
    tools.className = 'color-tools';
    tools.innerHTML = `
        <input type="text" data-hex aria-label="${name} HEX" autocomplete="off"
            spellcheck="false" autocapitalize="off" maxlength="48" placeholder="#RRGGBB">
        <button type="button" data-copy aria-label="Copy ${name.toLowerCase()}" title="Copy HEX">${icon('copy')}</button>
        <button type="button" data-swatches aria-label="${name} swatches" aria-expanded="false" title="Swatches">•••</button>`;
    tools.prepend(picker);
    tools.append(reset);
    const field = tools.querySelector('[data-hex]');
    const copy = tools.querySelector('[data-copy]');
    const expand = tools.querySelector('[data-swatches]');
    const status = document.createElement('small');
    status.setAttribute('role', 'status');
    const palette = document.createElement('div');
    palette.className = 'editor-swatches';
    row.replaceChildren(label, tools, status, palette);

    function sync() {
        field.value = picker.value.toUpperCase();
        field.setCustomValidity('');
        status.textContent = '';
    }
    function pick(hex) {
        picker.value = hex;
        picker.dispatchEvent(new Event('input', { bubbles: true }));
        remember(hex);
    }
    function togglePalette(open) {
        palette.hidden = !open;
        expand.setAttribute('aria-expanded', String(open));
        if (!open) return;
        palette.replaceChildren();
        const colors = [...new Set([...recent, ...presets])];
        for (const color of colors) {
            const swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.style.setProperty('--swatch', color);
            swatch.title = color.toUpperCase();
            swatch.setAttribute('aria-label', 'Use ' + swatch.title);
            swatch.addEventListener('click', () => {
                pick(color);
                togglePalette(false);
                expand.focus();
            });
            palette.append(swatch);
        }
        if (window.EyeDropper) {
            const sample = document.createElement('button');
            sample.type = 'button';
            sample.textContent = 'Pick from screen';
            sample.addEventListener('click', async () => {
                try { pick((await new EyeDropper().open()).sRGBHex.toLowerCase()); }
                catch (error) { if (error.name !== 'AbortError') status.textContent = 'Screen picker unavailable.'; }
            });
            palette.append(sample);
        }
    }

    let typing = false;
    field.addEventListener('focus', () => field.select());
    field.addEventListener('input', event => {
        // Only send valid colors to the shared live preview.
        event.stopPropagation();
        const color = parseColor(field.value);
        status.textContent = color ? '' : 'Use #ABC, #AABBCC or rgb(10, 20, 30).';
        field.setCustomValidity(status.textContent);
        if (!color) return;
        typing = true;
        picker.value = color;
        picker.dispatchEvent(new Event('input', { bubbles: true }));
        typing = false;
    });
    field.addEventListener('change', () => {
        if (field.validity.valid) {
            sync();
            remember(picker.value);
        }
    });
    field.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (field.reportValidity()) field.blur();
    });
    picker.addEventListener('input', () => { if (!typing) sync(); });
    picker.addEventListener('change', () => remember(picker.value));
    expand.addEventListener('click', () => togglePalette(palette.hidden));
    let timer;
    copy.addEventListener('click', async () => {
        if (!field.reportValidity()) return;
        try {
            await navigator.clipboard.writeText(picker.value.toUpperCase());
            remember(picker.value);
            copy.innerHTML = icon('check');
            status.textContent = 'Copied';
            clearTimeout(timer);
            timer = setTimeout(() => {
                copy.innerHTML = icon('copy');
                if (status.textContent === 'Copied') status.textContent = '';
            }, 1300);
        } catch {
            field.focus();
            field.select();
            status.textContent = 'Selected. Use Copy on your device.';
        }
    });
    return [picker, () => { sync(); togglePalette(false); }];
}

function groupAppearance(form, trigger) {
    const switcher = document.createElement('div');
    switcher.className = 'appearance-switch';
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', 'Appearance settings');
    const fields = form.elements;
    const sections = [
        ['Tiles', [fields.tileFinish.closest('fieldset'), fields.tileOpacity.parentElement]],
        ['Page', [fields.title.parentElement, fields.subtitle.parentElement,
            fields.showHeaderFields.parentElement, fields.backgroundDimming.parentElement]],
        ['Cursor', [form.querySelector('#cursorPanel')]],
    ];
    const buttons = sections.map(([label, fields]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        switcher.append(button);
        const group = document.createElement('section');
        group.className = 'space-y-4';
        group.append(...fields);
        form.lastElementChild.before(group);
        button.addEventListener('click', () => show(button));
        return { button, group };
    });
    function show(active) {
        for (const { button, group } of buttons) {
            group.hidden = button !== active;
            button.setAttribute('aria-pressed', String(button === active));
            if (!group.hidden) group.querySelector('#cursorPanel')?.dispatchEvent(new Event('showpicker'));
        }
        form.closest('dialog').scrollTop = 0;
    }
    form.querySelector('h2').after(switcher);
    trigger.addEventListener('click', () => show(buttons[0].button), true);
    fields.tileColor.closest('[data-color-row]').addEventListener('invalid', () => show(buttons[0].button), true);
}

export function mountEditor(panels, { backgroundButton, appearanceButton, appearanceForm, mobileButton, searchButton, designButton }) {
    groupAppearance(appearanceForm, appearanceButton);
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey));
        if (Array.isArray(saved)) recent = saved.filter(c => typeof c === 'string' && /^#[a-f0-9]{6}$/.test(c)).slice(0, 8);
    } catch { /* Recent colors still work in memory. */ }
    const colors = new Map([...panels.querySelectorAll('[data-color-row]')].map(mountColor));
    const menu = panels.querySelector('#tileMenu');
    const visible = menu.querySelector('[data-action=visibility]');
    for (const item of menu.querySelectorAll('.tile-options button')) {
        item.insertAdjacentHTML('afterbegin', icon(item.dataset.action));
    }
    for (const [button, symbol, short] of [
        [document.getElementById('addBtn'), 'add', 'Tile'],
        [backgroundButton, 'photos', 'Background'],
        [appearanceButton, 'edit', 'Appearance'],
        ...(designButton ? [[designButton, 'design', 'Design']] : []),
        [mobileButton, 'mobile', 'Mobile'],
        [searchButton, 'search', 'Search'],
        [document.getElementById('visitorLogBtn'), 'chart', 'Visitor Log'],
        [document.getElementById('revertBtn'), 'undo', 'Revert'],
    ]) {
        const full = button.getAttribute('aria-label') || button.textContent.trim();
        button.setAttribute('aria-label', full);
        button.title = full;
        button.innerHTML = icon(symbol) + '<span></span>';
        button.lastChild.textContent = short;
    }

    return {
        syncColor(input) { colors.get(input)(); },
        tileButton(tile, actions) {
            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = 'tile-options-button';
            trigger.setAttribute('aria-haspopup', 'dialog');
            trigger.setAttribute('aria-label', 'Edit tile ' + (tile.title || 'Untitled'));
            trigger.innerHTML = icon('edit') + `<span>${tile.hidden ? 'Hidden' : 'Edit'}</span>`;
            trigger.addEventListener('click', () => {
                menu.querySelector('[data-tile-name]').textContent = tile.title || 'Untitled';
                visible.innerHTML = icon('visibility') + (tile.hidden ? 'Show tile' : 'Hide tile');
                menu.onclick = event => {
                    const key = event.target.closest('[data-action]')?.dataset.action;
                    if (!key) return;
                    menu.close();
                    actions[key]?.();
                };
                menu.showModal();
            });
            return trigger;
        },
    };
}
