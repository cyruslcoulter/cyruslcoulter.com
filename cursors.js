// A 32px native pointer keeps the tip at (1,1). All artwork is local.
const coats = {
    timber: ['Timber', '#b66b36', '#ffcf95', '#ffd379'],
    ice: ['Glacier', '#4d89d6', '#cef2ff', '#7cfaff'],
    moss: ['Moss', '#32886d', '#baf7c7', '#cdf978'],
    dusk: ['Dusk', '#8462ce', '#efceff', '#ff92cf'],
    berry: ['Berry', '#d44b6a', '#ffced1', '#ffb150'],
    slate: ['Slate', '#505767', '#dce4ed', '#65eddf'],
};
const moose = {
    trail: 'Trail', shades: 'Shades', beats: 'DJ', alpine: 'Alpine', royal: 'Royal', pixel: 'Pixel',
};
const icons = {
    camera: ['Camera', '<path fill="#9ca9c1" d="M5 12h5l2-4h10l2 4h3q3 0 3 3v11H5Z"/><path d="M6 16h23v8H6z"/><circle cx="18" cy="19" r="7" fill="#fefefe"/><circle cx="18" cy="19" r="5" fill="#396eac"/><circle cx="16" cy="17" r="1.7" fill="white" stroke="none"/><path stroke="#ff7979" d="M25 14h2"/>'],
    pad: ['Gamepad', '<path fill="#adb8ff" d="M11 10h13q4 0 5 6l2 10q-1 6-6 1l-4-4h-7l-5 5q-6 4-5-4l2-9q1-5 5-5Z"/><path stroke-width="2.6" d="M9 17h6m-3-3v6"/><circle cx="22" cy="18" r="2" fill="#5cf49b"/><circle cx="26" cy="15" r="2" fill="#ff678c"/>'],
    planet: ['Saturn', '<circle cx="18" cy="18" r="10" fill="#ac7efc"/><path d="M12 12q8 5 13 2M15 25q7-2 10-5" stroke="#ffd3ff"/><ellipse cx="18" cy="18" rx="14" ry="4" transform="rotate(-31 18 18)" fill="none" stroke="#ffce78" stroke-width="2.7"/><path d="M26 4v4m-2-2h4" stroke="white"/>'],
    coffee: ['Coffee', '<path fill="none" stroke="#ffdc9c" stroke-width="3" d="M23 15q12-1 4 8l-5 1"/><path d="M6 14h18q0 15-9 15T6 14Z" fill="#ffc271"/><ellipse cx="15" cy="14" rx="9" ry="3" fill="#743c22"/><path fill="none" stroke="white" stroke-width="2" d="M13 9c-4-4 3-3 0-7M19 9c-3-3 2-4 0-6"/>'],
    race: ['Finish', '<path d="M9 30 7 8" stroke="#fff" stroke-width="3"/><path fill="white" d="M7 8q6-4 12-1t10 0v15q-4 3-10 0t-10 1Z"/><path stroke="none" d="M8 8q2-2 5-2v5l-5 1Zm5 3 6 1v5l-6-1Zm6-4 5 1v5l-5-1Zm5 6 5-1v5l-5 1ZM9 17l5-1v5l-5 2Zm10 0 5 1v5l-5-1Z"/>'],
    cube: ['Cube', '<path fill="#bd77fa" d="m17 4 13 7v13l-13 7-13-7V11Z"/><path fill="#67f5d6" d="m17 4 13 7-13 7-13-7Z"/><path fill="#628af4" d="m17 18 13-7v13l-13 7Z"/>'],
    peak: ['Summit', '<circle cx="24" cy="10" r="5" fill="#ffbf66"/><path fill="#598dcd" d="M3 28 14 6l6 12 4-5 7 15Z"/><path fill="#fff" d="m9 16 5-10 5 10-5-3Z"/><path d="m15 28 9-15 7 15Z" fill="#83dfc9"/>'],
    pine: ['Pine', '<path fill="#ba733b" d="M15 23h6v8h-6Z"/><path fill="#40b886" d="m18 3 8 10h-4l6 7h-5l7 7H6l7-7H8l6-7h-4Z"/><path d="m13 12 5-7 5 7-5-2Z" fill="white" stroke="none"/>'],
    lunar: ['Moon', '<path fill="#ffdb73" d="M19 4a13 13 0 1 0 11 19A13 13 0 0 1 19 4Z"/><path fill="#a8e7ff" d="m24 6 2 5 5 2-5 1-2 5-1-5-5-1 5-2Z"/>'],
    record: ['Vinyl', '<circle cx="18" cy="18" r="13" fill="#242231"/><path fill="none" stroke="#9793ab" d="M8 18a10 10 0 0 1 8-10m12 10a10 10 0 0 1-8 10M11 18a7 7 0 0 1 5-7m9 7a7 7 0 0 1-5 7"/><circle cx="18" cy="18" r="5" fill="#fc6483"/><circle cx="18" cy="18" r="1"/>'],
    bolt: ['Bolt', '<path fill="#ffe258" d="M17 3 6 20h10l-3 11 16-19H19l6-9Z"/><path d="m18 6-7 11h7" fill="none" stroke="white"/>'],
    gem: ['Gem', '<path d="M5 15 11 7h13l6 8-13 15Z" fill="#72b1ff"/><path fill="#abeaff" d="m5 15 6-8h13l6 8Z"/><path d="M11 7l2 8 4 15 5-15 2-8m-11 8 4-8 5 8" fill="none"/>'],
};

function antlers() {
    const horn = '<path d="M16 16Q4 12 8 5l3 4V3l3 7 2-4 1 6Z" fill="#ffda92"/>';
    return horn + `<g transform="translate(38 0) scale(-1 1)">${horn}</g>`;
}

function head(shape, [, fur, nose, accent]) {
    if (shape === 'pixel') return `
        <path fill="#ffd890" d="M8 6h3v4h2V4h3v8h6V4h3v6h2V6h3v7h-5v3H13v-3H8Z"/>
        <path fill="${fur}" d="M7 15h5v-3h14v3h5v5h-5v7H12v-7H7Z"/>
        <path d="M14 17h2v3h-2zm8 0h2v3h-2Z"/>
        <path fill="${nose}" d="M11 22h16v6h-3v2H14v-2h-3Z"/>
        <path d="M15 24v2m8-2v2" stroke-width="2"/>`;
    const accessories = {
        trail: '',
        shades: `<path d="M10 16h18l-2 5h-5l-2-3-2 3h-5Z"/><path stroke="${accent}" d="m13 19 2-2m7 2 2-2"/>`,
        beats: `<path fill="none" stroke-width="2.6" d="M9 19q0-11 10-11t10 11"/><path fill="${accent}" d="M7 16h5v7H7Zm19 0h5v7h-5Z"/>`,
        alpine: `<path fill="${accent}" d="M11 13q1-8 8-8t8 8Z"/><circle cx="19" cy="4" r="3" fill="white"/><rect x="10" y="12" width="18" height="3.5" rx="1.5" fill="${nose}"/>`,
        royal: `<path fill="#ffcb49" d="m12 6 4 3 3-7 3 7 4-3-1 7H13Z"/><circle cx="19" cy="10" r="1.7" fill="${fur}"/>`,
    };
    return antlers() + `
        <path fill="${fur}" d="M13 14Q3 10 7 17q1 3 5 2l1 6h12l1-6q4 1 5-2 3-7-6-3-6-7-12 0Z"/>
        <path d="M15 17v1.6m8-1.6v1.6" stroke-width="2.5"/>
        <rect fill="${nose}" x="11" y="21" width="16" height="9" rx="4.5"/>
        <path d="m15 24 1 1m7-1-1 1" stroke-width="2"/>${accessories[shape]}`;
}

const cache = new Map();
export function cursorImage(id) {
    if (cache.has(id)) return cache.get(id);
    const [shape, color] = id.split('-');
    let art;
    if (Object.hasOwn(icons, id)) art = icons[id][1];
    else if (Object.hasOwn(moose, shape) && Object.hasOwn(coats, color)) art = head(shape, coats[color]);
    else return '/moose-cursor.png';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
        <g stroke-linejoin="round" stroke-linecap="round" fill="#14131d">
            <g stroke="#14131d" stroke-width="1.35">${art}</g>
            <path d="M1 1v13l3.6-3 2.7 5 2.5-1.5-2.6-5H12Z" stroke="white" stroke-width="1.4"/>
        </g></svg>`;
    const url = 'data:image/svg+xml,' + encodeURIComponent(svg);
    cache.set(id, url);
    return url;
}

export function mountCursors(panel, preview) {
    const toggle = panel.querySelector('[name=mooseCursor]');
    const selected = panel.querySelector('[name=cursorStyle]');
    const swatches = panel.querySelector('[data-coats]');
    const gallery = panel.querySelector('[data-designs]');
    const current = panel.querySelector('[data-current]');
    const buttons = new Map();
    let color = 'timber';

    function choice(parent, id, name, action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.choice = id;
        button.title = name;
        button.setAttribute('aria-label', name);
        button.addEventListener('click', () => {
            toggle.checked = true;
            action();
            render();
        });
        parent.append(button);
        return button;
    }

    for (const [id, [name, fur, nose]] of Object.entries(coats)) {
        const button = choice(swatches, id, name, () => {
            color = id;
            const shape = selected.value.split('-')[0];
            selected.value = (Object.hasOwn(moose, shape) ? shape : 'trail') + '-' + id;
        });
        button.style.setProperty('--coat', `linear-gradient(135deg, ${fur} 54%, ${nose} 55%)`);
    }
    for (const [id, name] of Object.entries({ original: 'Original', ...moose, ...icons })) {
        const title = Array.isArray(name) ? name[0] : name;
        const button = choice(gallery, id, title, () => {
            selected.value = Object.hasOwn(moose, id) ? id + '-' + color : id;
        });
        const image = new Image(32, 32);
        image.alt = '';
        button.append(image, title);
        buttons.set(id, button);
    }

    function render() {
        const [shape, tint] = selected.value.split('-');
        if (Object.hasOwn(coats, tint)) color = tint;
        const name = buttons.get(shape)?.title || 'Original';
        current.textContent = toggle.checked ? name + (tint ? ' · ' + coats[color][0] : '') : 'System pointer';
        for (const [id, button] of buttons) {
            const url = cursorImage(Object.hasOwn(moose, id) ? id + '-' + color : id);
            button.firstChild.src = url;
            button.style.setProperty('--choice', `url("${url}")`);
            button.setAttribute('aria-pressed', String(toggle.checked && shape === id));
        }
        for (const button of swatches.children) {
            button.setAttribute('aria-pressed', String(toggle.checked && tint === button.dataset.choice));
        }
        preview(toggle.checked, selected.value);
    }
    toggle.addEventListener('change', render);
    return render;
}
