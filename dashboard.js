'use strict';

const defaultTiles = [
    { id: 1, title: 'Banking', content: 'Financial Center Consultant II', w: 1, h: 1, color: 'text-emerald-400' },
    { id: 2, title: 'System Specs', content: 'i7-14700K | RTX 4070 Ti Super', w: 2, h: 1, color: 'text-blue-400' },
    { id: 3, title: 'Current Focus', content: 'Optimizing Minecraft 1.21.11 and Baritone.', w: 3, h: 1, color: 'text-orange-400' },
];

const grid = document.getElementById('grid');
const wallpaper = document.getElementById('wallpaper');
const editButton = document.getElementById('editBtn');
const addButton = document.getElementById('addBtn');
const importButton = document.getElementById('importBtn');
const revertButton = document.getElementById('revertBtn');
const status = document.getElementById('layoutStatus');
const ownerPanels = document.getElementById('ownerPanels');
const dialog = document.getElementById('ownerDialog');
const ownerForm = document.getElementById('ownerForm');
const passwordInput = document.getElementById('ownerPassword');
const ownerError = document.getElementById('ownerError');
const unlockButton = document.getElementById('unlockBtn');
const cancelButton = document.getElementById('cancelOwner');
const gamesLink = document.getElementById('gamesLink');
const searchDescriptionMeta = document.querySelector('meta[name="description"]');
const initialSearchAppearance = { title: document.title, description: searchDescriptionMeta.content };
let searchAppearance = initialSearchAppearance;

let shared = { tiles: null, revision: null };
let tiles = structuredClone(defaultTiles);
let ownerPassword = '';
let legacyTiles = null;
let isEditing = false;

function showMessage(element, message = '') {
    element.textContent = message;
    element.hidden = !message;
}

async function layoutRequest(method = 'GET', password = '', body) {
    const headers = {};
    if (password) headers.Authorization = `Bearer ${password}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let response;
    try {
        response = await fetch('/api/layout', {
            method, headers, body: JSON.stringify(body), cache: 'no-store',
            signal: AbortSignal.timeout(10000),
        });
    } catch {
        throw new Error('The layout server could not be reached. Try again.');
    }

    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
        const error = new Error(data?.error || 'The layout server is temporarily unavailable.');
        error.status = response.status;
        throw error;
    }
    return data;
}

function applySharedLayout(layout) {
    shared = layout;
    tiles = structuredClone(shared.tiles ?? defaultTiles);
    backgrounds = structuredClone(shared.backgrounds ?? []);
    appearance = { ...defaultAppearance, ...shared.appearance };
    searchAppearance = shared.searchAppearance ?? initialSearchAppearance;
    document.title = searchAppearance.title;
    searchDescriptionMeta.content = searchAppearance.description;
}

function readLegacyLayout() {
    try {
        const saved = JSON.parse(localStorage.getItem('cyrus_tiles'));
        if (Array.isArray(saved) && saved.every(tile =>
            tile && typeof tile.title === 'string' && typeof tile.content === 'string' &&
            Number.isSafeInteger(tile.id) && Number.isSafeInteger(tile.w) &&
            Number.isSafeInteger(tile.h) && typeof tile.color === 'string'
        )) {
            return saved;
        }
    } catch {
        // The shared layout is also available when browser storage is disabled.
    }
    return null;
}

function tileLinkUrl(address) {
    if (!/^https?:\/\//i.test(address)) return null;
    try {
        return new URL(address).href;
    } catch {
        return null;
    }
}

function findTileLinks(text) {
    const pattern = /\[((?:\\[\\[\]]|[^\]\\\r\n])+)\]\((?:<([^<>\s]+)>|([^\s()<>]+))\)|\b(https?:\/\/[^\s<>"']+)/gi;
    const links = [];
    for (const match of text.matchAll(pattern)) {
        const [, label, wrappedAddress, plainAddress, bareAddress] = match;
        const address = wrappedAddress ?? plainAddress ?? bareAddress.replace(/[.,!?;:]+$/, '');
        const url = tileLinkUrl(address);
        if (!url) continue;

        links.push({
            start: match.index,
            end: match.index + (label === undefined ? address.length : match[0].length),
            label: label?.replace(/\\([\\[\]])/g, '$1'),
            address,
            url,
        });
    }
    return links;
}

function renderTileText(element, text, editing = isEditing) {
    if (editing) {
        element.textContent = text;
        return;
    }

    let offset = 0;
    for (const entry of findTileLinks(text)) {
        const link = document.createElement('a');
        link.href = entry.url;
        link.textContent = entry.label ?? entry.address;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'text-blue-300 underline break-all';
        element.append(text.slice(offset, entry.start), link);
        offset = entry.end;
    }

    element.append(text.slice(offset));
}

// Keep editor-only assets out of the public page's first paint.
let editor;
let editorReady;
function prepareEditor() {
    if (!editorReady) {
        const sheets = ['/editor.css?v=4', '/visitor-analytics.css?v=2'].map(href => {
            const sheet = document.createElement('link');
            sheet.rel = 'stylesheet';
            sheet.href = href;
            document.head.append(sheet);
            return sheet;
        });
        editorReady = import('/editor.js?v=4').then(module => {
            editor = module.mountEditor(ownerPanels, {
                backgroundButton, appearanceButton, appearanceForm, mobileButton, searchButton, designButton,
            });
        }).catch(() => {
            editorReady = undefined;
            sheets.forEach(sheet => sheet.remove());
        });
    }
    return editorReady;
}

const linkDialog = document.createElement('dialog');
linkDialog.setAttribute('aria-labelledby', 'tileLinkTitle');
linkDialog.innerHTML = `
    <form class="space-y-4">
        <h2 id="tileLinkTitle" class="text-lg font-semibold">Tile link</h2>
        <label class="block text-sm">
            Choose a link
            <select name="existing" class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2"></select>
        </label>
        <label class="block text-sm">
            Display text
            <input name="label" type="text" required autofocus
                class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
        </label>
        <label class="block text-sm">
            Web address
            <input name="address" type="url" required placeholder="https://"
                class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
        </label>
        <div class="flex justify-end gap-3">
            <button type="button" class="rounded-lg px-3 py-2 text-zinc-300">Cancel</button>
            <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-white">Apply link</button>
        </div>
    </form>
`;
ownerPanels.append(linkDialog);

const linkForm = linkDialog.querySelector('form');
const linkChoice = linkForm.elements.existing;
const linkLabel = linkForm.elements.label;
const linkAddress = linkForm.elements.address;
let linkTile;
let editableLinks = [];

function updateLinkFields() {
    const entry = editableLinks[linkChoice.value];
    linkLabel.value = entry?.label ?? '';
    linkAddress.value = entry?.address ?? '';
    linkLabel.setCustomValidity('');
    linkAddress.setCustomValidity('');
}

function openLinkEditor(tile) {
    linkTile = tile;
    editableLinks = ['title', 'content'].flatMap(field =>
        findTileLinks(tile[field]).map(entry => ({ ...entry, field }))
    );
    linkChoice.replaceChildren(
        new Option('Add a new link', ''),
        ...editableLinks.map((entry, index) => new Option(entry.label ?? entry.address, index)),
    );
    linkChoice.parentElement.hidden = editableLinks.length === 0;
    linkChoice.value = editableLinks.length === 1 ? '0' : '';
    updateLinkFields();
    linkDialog.showModal();
}

linkChoice.addEventListener('change', updateLinkFields);
linkLabel.addEventListener('input', () => linkLabel.setCustomValidity(''));
linkAddress.addEventListener('input', () => linkAddress.setCustomValidity(''));
linkForm.querySelector('button[type="button"]').addEventListener('click', () => linkDialog.close());

linkForm.addEventListener('submit', event => {
    event.preventDefault();
    const label = linkLabel.value.trim();
    const url = tileLinkUrl(linkAddress.value.trim());
    if (!label) {
        linkLabel.setCustomValidity('Enter the text people will see.');
        linkLabel.reportValidity();
        return;
    }
    if (!url) {
        linkAddress.setCustomValidity('Enter a web address starting with https:// or http://.');
        linkAddress.reportValidity();
        return;
    }

    const escapedLabel = label.replace(/[\\[\]]/g, '\\$&');
    const formatted = `[${escapedLabel}](<${url}>)`;
    const entry = editableLinks[linkChoice.value];
    if (entry) {
        const text = linkTile[entry.field];
        linkTile[entry.field] = text.slice(0, entry.start) + formatted + text.slice(entry.end);
    } else {
        linkTile.content = [linkTile.content, formatted].filter(Boolean).join('\n');
    }
    linkDialog.close();
    renderTiles();
});

const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const tilePhotoLimits = { count: 8, edge: 960, bytes: 96 * 1024 };
const maxBackgroundPhotos = 4;
const photoIntervals = [];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let backgrounds = [];
const backgroundImages = new Map();
let requestedBackgroundSource;
let activeBackgroundImage = null;

async function resizePhoto(file, limits) {
    if (!allowedImageTypes.includes(file.type)) {
        throw new Error('Choose JPG, PNG, or WebP images.');
    }
    if (file.size > 25 * 1024 * 1024) {
        throw new Error('Each image must be smaller than 25 MB.');
    }

    const bitmap = await createImageBitmap(file).catch(() => {
        throw new Error('An image could not be opened. Try a different file.');
    });
    try {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser could not prepare the image.');

        const longestEdge = Math.max(bitmap.width, bitmap.height);
        for (const size of [1, 0.75, 0.55, 0.4, 0.3, 0.2]) {
            const scale = Math.min(1, limits.edge * size / longestEdge);
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/webp', 0.82);
            if (dataUrl.startsWith('data:image/') && dataUrl.length <= limits.bytes) return dataUrl;
        }
        throw new Error('An image could not be compressed enough. Try a smaller file.');
    } finally {
        bitmap.close();
    }
}

async function prepareBackground(file) {
    if (!allowedImageTypes.includes(file.type)) throw new Error('Choose JPG, PNG, or WebP images.');
    if (file.size > 25 * 1024 * 1024) throw new Error('Each image must be smaller than 25 MB.');
    const bitmap = await createImageBitmap(file).catch(() => {
        throw new Error('An image could not be opened. Try a different file.');
    });

    try {
        const scale = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser could not prepare the image.');
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

        const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));
        const webp = await encode('image/webp', 0.92);
        const type = webp?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
        let blob = webp?.type === type ? webp : await encode(type, 0.92);
        for (const quality of [0.85, 0.76, 0.65, 0.54]) {
            if (blob && blob.size <= 3 * 1024 * 1024) break;
            blob = await encode(type, quality);
        }
        if (!blob || blob.size > 3 * 1024 * 1024) {
            throw new Error('This image is too large at full resolution. Try a different background.');
        }

        const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('The background preview could not be prepared.'));
            reader.readAsDataURL(blob);
        });
        return { blob, dataUrl, alt: '' };
    } finally {
        bitmap.close();
    }
}

async function uploadBackgrounds() {
    const published = [];
    for (const photo of backgrounds) {
        if (!photo.blob) {
            published.push(photo);
            continue;
        }

        let response;
        try {
            response = await fetch('/api/layout?upload=background', {
                method: 'POST',
                headers: { Authorization: `Bearer ${ownerPassword}`, 'Content-Type': photo.blob.type },
                body: photo.blob,
                signal: AbortSignal.timeout(20000),
            });
        } catch {
            throw new Error('The background could not be uploaded. Try Finish & Save again.');
        }
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.assetId) {
            const error = new Error(data?.error || 'The background could not be uploaded. Try Finish & Save again.');
            error.status = response.status;
            throw error;
        }
        published.push({ assetId: data.assetId, alt: photo.alt });
    }
    return published;
}

function tilePhotos(tile) {
    return tile.gallery?.photos ?? (tile.image ? [tile.image] : []);
}

function galleryButton(label, text, classes, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.textContent = text;
    button.className = classes;
    button.addEventListener('click', action);
    return button;
}

function renderGallery(tile, card) {
    const photos = tilePhotos(tile);
    if (!photos.length) return;

    const frame = document.createElement('div');
    frame.className = 'relative min-h-0 w-full flex-1 overflow-hidden rounded-lg';
    const image = document.createElement('img');
    image.className = 'h-full w-full object-contain';
    image.decoding = 'async';
    if (!isEditing) image.loading = 'lazy';
    image.draggable = false;
    frame.append(image);
    card.append(frame);

    let index = 0;
    function showPhoto(step = 0, automatic = false) {
        if (step && !automatic) card.dispatchEvent(new Event('galleryadvance', { bubbles: true }));
        index = (index + step + photos.length) % photos.length;
        image.src = photos[index].dataUrl;
        image.alt = photos[index].alt;
    }
    showPhoto();
    if (isEditing || photos.length === 1) return;

    if (tile.gallery?.mode === 'auto' && !reducedMotion.matches) {
        const timer = setInterval(() => {
            if (!grid.hasAttribute('aria-busy')) showPhoto(1, true);
        }, 5000);
        photoIntervals.push(timer);
        return;
    }

    const arrow = 'absolute top-1/2 -translate-y-1/2 rounded-full bg-black/70 px-2 py-1 text-sm text-white';
    const previous = galleryButton('Previous photo', '‹', arrow + ' left-1', () => showPhoto(-1));
    const next = galleryButton('Next photo', '›', arrow + ' right-1', () => showPhoto(1));
    frame.append(previous, next);
    frame.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        showPhoto(event.key === 'ArrowLeft' ? -1 : 1);
    });

    frame.style.touchAction = 'pan-y';
    let swipe;
    frame.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' || !event.isPrimary || event.target.closest('button')) return;
        swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
        frame.setPointerCapture(event.pointerId);
    });
    frame.addEventListener('pointerup', event => {
        if (swipe?.id !== event.pointerId) return;
        const dx = event.clientX - swipe.x;
        const dy = event.clientY - swipe.y;
        swipe = undefined;
        if (Math.abs(dx) >= 35 && Math.abs(dx) > Math.abs(dy)) showPhoto(dx < 0 ? 1 : -1);
    });
    frame.addEventListener('lostpointercapture', () => { swipe = undefined; });
}

function showBackground(photo) {
    const source = photo ? photoSource(photo) : '';
    if (source === requestedBackgroundSource) return;
    requestedBackgroundSource = source;

    const show = image => {
        activeBackgroundImage = image;
        wallpaper.replaceChildren(...(image ? [image] : []));
        grid.dispatchEvent(new Event('dashboardlayoutchange'));
    };
    if (!source) {
        show(null);
        return;
    }

    if (!backgroundImages.has(source)) {
        if (backgroundImages.size >= 4) backgroundImages.delete(backgroundImages.keys().next().value);
        backgroundImages.set(source, loadDashboardBackground(source));
    }
    const background = backgroundImages.get(source);
    if (background.decoded) show(background.image);
    else background.ready.then(() => {
        if (source === requestedBackgroundSource) show(background.decoded ? background.image : null);
    });
}

function renderBackground() {
    wallpaper.style.setProperty('--wallpaper-dimming', `${appearance.backgroundDimming}%`);
    showBackground(backgrounds[0]);
    if (isEditing || reducedMotion.matches || backgrounds.length < 2) return;

    let index = 0;
    photoIntervals.push(setInterval(() => {
        if (grid.hasAttribute('aria-busy')) return;
        index = (index + 1) % backgrounds.length;
        showBackground(backgrounds[index]);
    }, 12000));
}

const photoDialog = document.createElement('dialog');
photoDialog.setAttribute('aria-labelledby', 'photoDialogTitle');
photoDialog.innerHTML = `
    <form>
        <fieldset class="space-y-4">
            <h2 id="photoDialogTitle" class="text-lg font-semibold"></h2>
            <label class="block text-sm" id="galleryModeField">
                Playback
                <select name="mode" class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
                    <option value="manual">Arrows and swipe</option>
                    <option value="auto">Rotate every 5 seconds</option>
                </select>
            </label>
            <label class="block text-sm">
                Add photos
                <input name="files" type="file" multiple accept="image/jpeg,image/png,image/webp"
                    class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
            </label>
            <ol class="space-y-3"></ol>
            <p role="alert" class="text-sm text-red-300" hidden></p>
            <div class="flex justify-end gap-2">
                <button name="cancel" type="button" class="rounded-lg px-3 py-2 text-zinc-300">Cancel</button>
                <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-white">Apply photos</button>
            </div>
        </fieldset>
    </form>
`;
ownerPanels.append(photoDialog);

const photoForm = photoDialog.querySelector('form');
const photoFields = photoForm.querySelector('fieldset');
const photoList = photoForm.querySelector('ol');
const photoFiles = photoForm.elements.files;
const photoError = photoForm.querySelector('[role="alert"]');
let photoDraft = [];
let photoTile;

function renderPhotoList() {
    photoList.replaceChildren();
    photoDraft.forEach((photo, index) => {
        const row = document.createElement('li');
        row.className = 'flex items-center gap-2';
        const preview = document.createElement('img');
        preview.src = photoSource(photo);
        preview.alt = '';
        preview.className = 'h-10 w-10 shrink-0 rounded object-cover';
        const description = document.createElement('input');
        description.maxLength = 160;
        description.placeholder = 'Description';
        description.setAttribute('aria-label', `Photo ${index + 1} description`);
        description.value = photo.alt;
        description.className = 'min-w-0 flex-1 rounded border border-zinc-600 bg-zinc-900 p-1 text-sm';
        description.addEventListener('input', () => { photo.alt = description.value; });

        const controls = 'shrink-0 px-1 text-sm';
        const move = direction => {
            const target = index + direction;
            [photoDraft[index], photoDraft[target]] = [photoDraft[target], photoDraft[index]];
            renderPhotoList();
        };
        const up = galleryButton(`Move photo ${index + 1} up`, '↑', controls, () => move(-1));
        const down = galleryButton(`Move photo ${index + 1} down`, '↓', controls, () => move(1));
        const remove = galleryButton(`Remove photo ${index + 1}`, '×', controls, () => {
            photoDraft.splice(index, 1);
            renderPhotoList();
        });
        up.disabled = index === 0;
        down.disabled = index === photoDraft.length - 1;
        row.append(preview, description, up, down, remove);
        photoList.append(row);
    });
}

function openPhotoEditor(tile = null) {
    photoTile = tile;
    photoDraft = structuredClone(tile ? tilePhotos(tile) : backgrounds);
    photoForm.reset();
    photoForm.elements.mode.value = tile?.gallery?.mode ?? 'manual';
    photoDialog.querySelector('#photoDialogTitle').textContent = tile ? 'Tile photos' : 'Site background';
    photoDialog.querySelector('#galleryModeField').style.display = tile ? '' : 'none';
    showMessage(photoError);
    renderPhotoList();
    photoDialog.showModal();
}

photoFiles.addEventListener('change', async () => {
    const files = Array.from(photoFiles.files);
    if (!files.length) return;
    const maxCount = photoTile ? tilePhotoLimits.count : maxBackgroundPhotos;
    photoFiles.value = '';
    if (photoDraft.length + files.length > maxCount) {
        showMessage(photoError, `You can use up to ${maxCount} photos here.`);
        return;
    }

    showMessage(photoError);
    photoFields.disabled = true;
    try {
        const added = [];
        for (const file of files) {
            const photo = photoTile ? { dataUrl: await resizePhoto(file, tilePhotoLimits), alt: '' } : await prepareBackground(file);
            added.push(photo);
        }
        photoDraft.push(...added);
        renderPhotoList();
    } catch (error) {
        showMessage(photoError, error.message || 'The photos could not be added.');
    } finally {
        photoFields.disabled = false;
    }
});

photoForm.elements.cancel.addEventListener('click', () => photoDialog.close());
photoDialog.addEventListener('cancel', event => {
    if (photoFields.disabled) event.preventDefault();
});
photoForm.addEventListener('submit', event => {
    event.preventDefault();
    if (photoFields.disabled) return;
    if (photoTile) {
        delete photoTile.image;
        if (photoDraft.length) {
            photoTile.gallery = { mode: photoForm.elements.mode.value, photos: photoDraft };
        } else {
            delete photoTile.gallery;
        }
    } else {
        backgrounds = photoDraft;
    }
    photoDialog.close();
    renderTiles();
});

const backgroundButton = galleryButton(
    'Background', 'Background',
    'bg-zinc-800 hover:bg-zinc-700 px-5 py-3 rounded-full text-white text-sm font-medium',
    () => openPhotoEditor(),
);
backgroundButton.hidden = true;
addButton.after(backgroundButton);

const defaultAppearance = {
    title: 'Cyrus L Coulter',
    subtitle: 'Personal Dashboard',
    showHeaderFields: true,
    tileOpacity: 100,
    backgroundDimming: 72,
    mooseCursor: true,
    cursorStyle: 'original',
    design: 'classic',
    designMode: 'dark',
    designBackground: 'dots',
};
let appearance = { ...defaultAppearance };
const pageHeader = document.getElementById('pageHeader');
const pageHeading = pageHeader.querySelector('h1');
const pageSubtitle = pageHeader.querySelector('p');
const headerEditor = document.createElement('fieldset');
headerEditor.className = 'min-w-0 space-y-2 border-0 p-0';
headerEditor.hidden = true;
headerEditor.innerHTML = `
    <legend class="sr-only">Edit page header</legend>
    <input type="text" name="title" aria-label="Page title" placeholder="Page title" maxlength="100"
        class="block w-full rounded-lg border border-zinc-600 bg-zinc-900/80 px-3 py-1 text-2xl font-bold tracking-tight text-white sm:text-4xl">
    <input type="text" name="subtitle" aria-label="Page subtitle" placeholder="Page subtitle" maxlength="160"
        class="block w-full rounded-lg border border-zinc-600 bg-zinc-900/80 px-3 py-1 text-zinc-300">
`;
pageSubtitle.after(headerEditor);

const headerTitleInput = headerEditor.querySelector('[name="title"]');
const headerSubtitleInput = headerEditor.querySelector('[name="subtitle"]');

headerEditor.addEventListener('input', event => {
    if (event.target === headerTitleInput) appearance.title = headerTitleInput.value.trim();
    if (event.target === headerSubtitleInput) appearance.subtitle = headerSubtitleInput.value.trim();
});

const finePointer = matchMedia('(any-hover: hover) and (any-pointer: fine)');
let cursorModule;
let cursorDraft;
function loadCursors() {
    return cursorModule ??= import('/cursors.js?v=1').catch(error => {
        cursorModule = undefined;
        throw error;
    });
}

async function showCursor(enabled, style) {
    const root = document.documentElement;
    const version = cursorDraft = {};
    root.toggleAttribute('data-moose-cursor', enabled);
    if (!enabled || style === 'original' || !finePointer.matches) {
        root.style.removeProperty('--site-cursor');
        return;
    }
    try {
        const { cursorImage } = await loadCursors();
        if (version === cursorDraft) root.style.setProperty('--site-cursor', `url("${cursorImage(style)}")`);
    } catch {
        if (version === cursorDraft) root.style.removeProperty('--site-cursor');
    }
}

// Design language: 'classic' is the original look, 'nothing' follows Nothing OS.
function applyDesign(settings = appearance) {
    window.applyDesignLanguage?.(settings);
    grid.dispatchEvent(new Event('dashboardlayoutchange'));
}

function renderAppearance() {
    applyDesign();
    showCursor(appearance.mooseCursor, appearance.cursorStyle);
    pageHeading.textContent = appearance.title;
    const showFields = isEditing && appearance.showHeaderFields;
    pageHeading.hidden = showFields || !appearance.title;
    pageSubtitle.textContent = appearance.subtitle;
    pageSubtitle.hidden = showFields || !appearance.subtitle;
    pageHeader.hidden = !showFields && pageHeading.hidden && pageSubtitle.hidden;

    headerEditor.hidden = !showFields;
    if (showFields) {
        headerTitleInput.value = appearance.title;
        headerSubtitleInput.value = appearance.subtitle;
    }
}

const appearanceDialog = document.createElement('dialog');
appearanceDialog.setAttribute('aria-labelledby', 'appearanceTitle');
appearanceDialog.innerHTML = `
    <form class="space-y-4">
        <h2 id="appearanceTitle" class="text-lg font-semibold">Appearance</h2>
        <label class="block text-sm">
            Name
            <input name="title" maxlength="100" type="text"
                class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
        </label>
        <label class="block text-sm">
            Subtitle
            <input name="subtitle" maxlength="160" type="text"
                class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
        </label>
        <label class="flex items-center gap-2 text-sm">
            <input name="showHeaderFields" type="checkbox">
            Show title and subtitle fields above tiles
        </label>
        <div class="space-y-1">
            <div class="flex justify-between text-sm">
                <label for="tileOpacity">Tile opacity</label>
                <output for="tileOpacity"></output>
            </div>
            <input id="tileOpacity" name="tileOpacity" type="range" min="0" max="100" class="w-full">
        </div>
        <div class="space-y-1">
            <div class="flex justify-between text-sm">
                <label for="backgroundDimming">Background dimming</label>
                <output for="backgroundDimming"></output>
            </div>
            <input id="backgroundDimming" name="backgroundDimming" type="range" min="0" max="100" class="w-full">
        </div>
        <div id="cursorPanel">
            <label class="flex items-center gap-2 text-sm">
                <input name="mooseCursor" type="checkbox">
                Custom cursor
                <span data-current aria-live="polite"></span>
            </label>
            <input type="hidden" name="cursorStyle" value="original">
            <p class="editor-note" data-cursor-note>Choose a design to turn it on. Visitors with a mouse or trackpad will see it.</p>
            <h3>Moose colors</h3>
            <div data-coats role="group" aria-label="Moose colors"></div>
            <h3>Designs</h3>
            <div data-designs role="group" aria-label="Cursor designs"></div>
        </div>
        <div class="flex justify-end gap-2">
            <button type="button" class="rounded-lg px-3 py-2 text-zinc-300">Cancel</button>
            <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-white">Apply appearance</button>
        </div>
    </form>
`;
ownerPanels.append(appearanceDialog);

const appearanceForm = appearanceDialog.querySelector('form');
const mooseCursorField = appearanceForm.elements.mooseCursor;
const cursorPanel = appearanceForm.querySelector('#cursorPanel');
const cursorStyle = appearanceForm.elements.cursorStyle;
let renderPicker;
cursorPanel.addEventListener('showpicker', async () => {
    try {
        const { mountCursors } = await loadCursors();
        renderPicker ??= mountCursors(cursorPanel, showCursor);
        if (appearanceDialog.open) renderPicker();
    } catch {
        cursorPanel.querySelector('[data-cursor-note]').textContent = 'Cursor previews unavailable. Reopen this tab to retry.';
    }
});
finePointer.addEventListener('change', () => {
    if (appearanceDialog.open && renderPicker) renderPicker();
    else showCursor(appearance.mooseCursor, appearance.cursorStyle);
});
appearanceDialog.addEventListener('close', () => {
    showCursor(appearance.mooseCursor, appearance.cursorStyle);
});

function updateAppearanceSliders() {
    for (const output of appearanceForm.querySelectorAll('output')) {
        output.value = `${appearanceForm.elements[output.htmlFor[0]].value}%`;
    }
}

appearanceForm.addEventListener('input', updateAppearanceSliders);
appearanceForm.querySelector('button[type="button"]').addEventListener('click', () => appearanceDialog.close());
appearanceForm.addEventListener('submit', event => {
    event.preventDefault();
    const fields = appearanceForm.elements;
    appearance = {
        ...appearance,
        title: fields.title.value.trim(),
        subtitle: fields.subtitle.value.trim(),
        showHeaderFields: fields.showHeaderFields.checked,
        tileOpacity: fields.tileOpacity.valueAsNumber,
        backgroundDimming: fields.backgroundDimming.valueAsNumber,
        mooseCursor: mooseCursorField.checked,
        cursorStyle: cursorStyle.value,
    };
    appearanceDialog.close();
    renderTiles();
});

const appearanceButton = galleryButton(
    'Appearance', 'Appearance', backgroundButton.className,
    () => {
        for (const [field, value] of Object.entries(appearance)) {
            const input = appearanceForm.elements[field];
            if (!input) continue;
            if (input.type === 'checkbox') input.checked = value;
            else input.value = value;
        }
        updateAppearanceSliders();
        appearanceDialog.showModal();
    },
);
appearanceButton.hidden = true;
backgroundButton.after(appearanceButton);

const searchDialog = document.getElementById('searchAppearanceDialog');
const searchForm = searchDialog.querySelector('form');
const searchTitleInput = searchForm.elements.searchTitle;
const searchDescriptionInput = searchForm.elements.searchDescription;
const searchPreviewTitle = searchDialog.querySelector('[data-search-title]');
const searchPreviewDescription = searchDialog.querySelector('[data-search-description]');

function readSearchFields() {
    return {
        title: searchTitleInput.value.trim().replace(/\s+/g, ' '),
        description: searchDescriptionInput.value.trim().replace(/\s+/g, ' '),
    };
}

function updateSearchPreview() {
    const { title, description } = readSearchFields();
    searchPreviewTitle.textContent = title;
    searchPreviewDescription.textContent = description;
}

const searchButton = galleryButton(
    'Search Appearance', 'Search Appearance', appearanceButton.className,
    () => {
        searchTitleInput.setCustomValidity('');
        searchTitleInput.value = searchAppearance.title;
        searchDescriptionInput.value = searchAppearance.description;
        updateSearchPreview();
        searchDialog.showModal();
    },
);
searchButton.hidden = true;
searchButton.setAttribute('aria-haspopup', 'dialog');
appearanceButton.after(searchButton);

const phoneScreen = matchMedia('(max-width: 767px)');
const mobileDialog = document.getElementById('mobileLayout');
const mobileForm = mobileDialog.querySelector('form');
const mobilePreview = document.getElementById('mobilePreview');
const mobileSelect = mobileForm.elements.tile;
const mobileWidth = mobileForm.elements.width;
const [earlier, later] = mobileForm.querySelectorAll('[data-move]');
const [shorter, taller] = mobileForm.querySelectorAll('[data-resize]');
let mobileDraft = [];

function mobileOrder() {
    return [...tiles].sort((a, b) => (a.mobile?.order ?? Infinity) - (b.mobile?.order ?? Infinity));
}

function displayMobileDraft(selected) {
    mobileSelect.replaceChildren();
    mobilePreview.replaceChildren();
    mobileDraft.forEach(({ tile, width, rows }, index) => {
        const label = tile.title.trim() || tile.content.trim().slice(0, 35) || `Tile ${index + 1}`;
        mobileSelect.add(new Option(`${index + 1}. ${label}${tile.hidden ? ' (hidden)' : ''}`, String(index)));
        if (tile.hidden) return;
        const button = galleryButton(label, label, '', () => {
            displayMobileDraft(index);
            mobilePreview.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
        });
        button.style.gridColumn = `span ${width}`;
        button.style.gridRow = `span ${rows}`;
        button.setAttribute('aria-pressed', String(index === selected));
        mobilePreview.append(button);
    });
    mobileSelect.selectedIndex = selected;
    const entry = mobileDraft[selected];
    mobileWidth.value = String(entry.width);
    mobileForm.elements.height.value = `${entry.rows} ${entry.rows === 1 ? 'row' : 'rows'}`;
    earlier.disabled = selected === 0;
    later.disabled = selected === mobileDraft.length - 1;
    shorter.disabled = entry.rows === 1;
    taller.disabled = entry.rows === 10000;
    mobilePreview.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
}

const mobileButton = galleryButton('Mobile Layout', 'Mobile Layout', appearanceButton.className, () => {
    mobileDraft = mobileOrder().map(tile => ({
        tile, width: tile.mobile?.width ?? Math.min(2, tile.w), rows: tile.mobile?.rows ?? Math.min(10000, tile.h),
    }));
    mobileDialog.showModal();
    displayMobileDraft(0);
});
mobileButton.hidden = true;
mobileButton.setAttribute('aria-haspopup', 'dialog');
appearanceButton.after(mobileButton);

// Design picker. Only reachable from the editor; visitors see whatever was published.
const designDialog = document.createElement('dialog');
designDialog.id = 'designDialog';
designDialog.setAttribute('aria-labelledby', 'designTitle');
designDialog.innerHTML = `
    <form class="space-y-4">
        <h2 id="designTitle" class="text-lg font-semibold">Design</h2>
        <p class="editor-note">Changes the look of the homepage. Your tiles and layout stay the same, and the office and games keep their own look.</p>
        <div class="design-choices" role="radiogroup" aria-label="Design language">
            <label class="design-choice">
                <input type="radio" name="design" value="classic">
                <span class="design-swatch design-swatch-classic" aria-hidden="true"><i></i><i></i><i></i></span>
                <span class="design-name">Classic</span>
                <span class="design-detail">Your wallpaper, solid or glass tiles</span>
            </label>
            <label class="design-choice">
                <input type="radio" name="design" value="nothing">
                <span class="design-swatch design-swatch-nothing" aria-hidden="true"><b><em></em>HELLO</b><i></i><i></i><i></i></span>
                <span class="design-name">Nothing</span>
                <span class="design-detail">Black and white, dot-matrix type, one red accent</span>
            </label>
        </div>
        <fieldset data-nothing-options class="space-y-3">
            <div class="design-segment" role="radiogroup" aria-label="Mode">
                <span>Mode</span>
                <label><input type="radio" name="designMode" value="dark"> Dark</label>
                <label><input type="radio" name="designMode" value="light"> Light</label>
            </div>
            <div class="design-segment" role="radiogroup" aria-label="Background">
                <span>Background</span>
                <label><input type="radio" name="designBackground" value="dots"> Dot grid</label>
                <label><input type="radio" name="designBackground" value="wallpaper"> Wallpaper</label>
            </div>
            <p class="editor-note">Tile colours, fonts and glass settings are set by this design. They come back if you switch to Classic.</p>
        </fieldset>
        <p class="editor-note">Visitors see it after you click Finish &amp; Save.</p>
        <div class="flex justify-end gap-2">
            <button type="button" class="rounded-lg px-3 py-2 text-zinc-300">Cancel</button>
            <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-white">Apply design</button>
        </div>
    </form>
`;
ownerPanels.append(designDialog);
const designForm = designDialog.querySelector('form');
const nothingOptions = designForm.querySelector('[data-nothing-options]');

function readDesign() {
    const fields = designForm.elements;
    return {
        design: fields.design.value === 'nothing' ? 'nothing' : 'classic',
        designMode: fields.designMode.value === 'light' ? 'light' : 'dark',
        designBackground: fields.designBackground.value === 'wallpaper' ? 'wallpaper' : 'dots',
    };
}

function previewDesign() {
    const draft = readDesign();
    nothingOptions.hidden = draft.design !== 'nothing';
    applyDesign(draft);
}

const designButton = galleryButton('Design', 'Design', appearanceButton.className, () => {
    const fields = designForm.elements;
    fields.design.value = appearance.design ?? 'classic';
    fields.designMode.value = appearance.designMode ?? 'dark';
    fields.designBackground.value = appearance.designBackground ?? 'dots';
    previewDesign();
    designDialog.showModal();
});
designButton.hidden = true;
designButton.setAttribute('aria-haspopup', 'dialog');
appearanceButton.after(designButton);

designForm.addEventListener('change', previewDesign);
designForm.querySelector('button[type="button"]').addEventListener('click', () => designDialog.close());
designForm.addEventListener('submit', event => {
    event.preventDefault();
    Object.assign(appearance, readDesign());
    designDialog.close();
});
// Cancel, Esc and Apply all land here; the page shows whatever the draft now holds.
designDialog.addEventListener('close', () => applyDesign());

mobileSelect.addEventListener('change', () => displayMobileDraft(mobileSelect.selectedIndex));
mobileWidth.addEventListener('change', () => {
    const index = mobileSelect.selectedIndex;
    mobileDraft[index].width = Number(mobileWidth.value);
    displayMobileDraft(index);
});
for (const button of [earlier, later, shorter, taller]) {
    button.addEventListener('click', () => {
        const index = mobileSelect.selectedIndex;
        if (button.dataset.move) {
            const next = index + Number(button.dataset.move);
            const [entry] = mobileDraft.splice(index, 1);
            mobileDraft.splice(next, 0, entry);
            displayMobileDraft(next);
        } else {
            mobileDraft[index].rows += Number(button.dataset.resize);
            displayMobileDraft(index);
        }
    });
}

function applyMobileLayout(reset) {
    mobileDraft.forEach(({ tile, width, rows }, order) => {
        if (reset) delete tile.mobile;
        else tile.mobile = { order, width, rows };
    });
    mobileDialog.close();
    placeTileCards();
    showMessage(status, 'Mobile layout updated. Select Finish & Save to publish.');
}
mobileForm.addEventListener('submit', event => {
    event.preventDefault();
    applyMobileLayout(false);
});
mobileForm.querySelector('[data-reset]').addEventListener('click', () => applyMobileLayout(true));
mobileForm.querySelector('[data-cancel]').addEventListener('click', () => mobileDialog.close());
mobileDialog.addEventListener('close', () => { mobileDraft = []; });

searchForm.addEventListener('input', () => {
    searchTitleInput.setCustomValidity('');
    updateSearchPreview();
});
searchForm.querySelector('[data-search-cancel]').addEventListener('click', () => searchDialog.close());
searchForm.addEventListener('submit', event => {
    event.preventDefault();
    const draft = readSearchFields();
    if (!draft.title) {
        searchTitleInput.setCustomValidity('Enter a search title.');
        searchTitleInput.reportValidity();
        return;
    }
    searchAppearance = draft;
    searchDialog.close();
});

const tileFonts = new Map([
    ['inter', ['Inter', 'sans-serif']],
    ['dm-sans', ['DM Sans', 'sans-serif']],
    ['playfair-display', ['Playfair Display', 'serif']],
    ['ibm-plex-mono', ['IBM Plex Mono', 'monospace']],
]);
const tileFontLoads = new Map();
const legacyTitleColors = {
    'text-emerald-400': '#34d399',
    'text-blue-400': '#60a5fa',
    'text-orange-400': '#fb923c',
    'text-zinc-400': '#a1a1aa',
};

function tileFontFamily(key) {
    const font = tileFonts.get(key);
    if (!font) return '';
    const [family, fallback] = font;
    const tileFamily = `Tile ${family}`;
    if (!tileFontLoads.has(key)) {
        const url = `https://fonts.googleapis.com/css2?family=${family.replaceAll(' ', '+')}:wght@400;600&display=swap`;
        const loading = fetch(url)
            .then(async response => {
                if (!response.ok) throw new Error('Font stylesheet unavailable.');
                const stylesheet = document.createElement('style');
                stylesheet.textContent = (await response.text()).replaceAll(
                    `font-family: '${family}';`, `font-family: '${tileFamily}';`,
                );
                document.head.append(stylesheet);
            })
            .catch(() => tileFontLoads.delete(key));
        tileFontLoads.set(key, loading);
    }
    return `"${tileFamily}", ${fallback}`;
}

const minTileTextSize = 10;
const maxTileTextSize = 48;

function applyTileTextStyle(title, body, style = {}) {
    title.style.fontFamily = tileFontFamily(style.titleFont);
    title.style.color = style.titleColor ?? '';
    body.style.fontFamily = tileFontFamily(style.bodyFont);
    body.style.color = style.bodyColor ?? '';
    for (const [element, size, lineHeight] of [[title, style.titleSize, '1.25'], [body, style.bodySize, '1.5']]) {
        const customSize = Number.isInteger(size) && size >= minTileTextSize && size <= maxTileTextSize;
        element.style.fontSize = customSize ? `${size}px` : '';
        element.style.lineHeight = customSize ? lineHeight : '';
    }
    for (const link of [...title.querySelectorAll('a'), ...body.querySelectorAll('a')]) {
        link.style.color = style.linkColor ?? '';
    }
}

const tileStyleDialog = document.createElement('dialog');
tileStyleDialog.setAttribute('aria-labelledby', 'tileStyleTitle');
tileStyleDialog.innerHTML = `
    <form class="space-y-4">
        <h2 id="tileStyleTitle" class="text-lg font-semibold">Tile style</h2>
        <div data-preview>
            <h3 class="mb-1 text-lg font-semibold"></h3>
            <p class="whitespace-pre-wrap text-sm text-zinc-400"></p>
        </div>
        <div class="grid grid-cols-2 gap-3">
            <label class="min-w-0 text-sm">
                Title font
                <select name="titleFont" class="mt-1 w-full rounded border border-zinc-600 bg-zinc-900 p-2"></select>
            </label>
            <label class="min-w-0 text-sm">
                Body font
                <select name="bodyFont" class="mt-1 w-full rounded border border-zinc-600 bg-zinc-900 p-2"></select>
            </label>
        </div>
        <fieldset class="space-y-2" data-sizes>
            <legend class="text-sm font-medium">Text size</legend>
        </fieldset>
        <fieldset class="space-y-2" data-colors>
            <legend class="text-sm font-medium">Colors</legend>
        </fieldset>
        <p class="editor-note" data-contrast-note>Automatic contrast may adjust these colors on the site. Turn it off in Appearance for exact colors.</p>
        <div class="flex justify-end gap-2">
            <button type="button" data-cancel class="rounded-lg px-3 py-2 text-zinc-300">Cancel</button>
            <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-white">Apply style</button>
        </div>
    </form>
`;
ownerPanels.append(tileStyleDialog);

const tileStyleForm = tileStyleDialog.querySelector('form');
const tileStylePreview = tileStyleForm.querySelector('[data-preview]');
const tileStylePreviewTitle = tileStylePreview.querySelector('h3');
const tileStylePreviewBody = tileStylePreview.querySelector('p');
let styleTile;
let textStyleDraft = {};

for (const name of ['titleFont', 'bodyFont']) {
    const select = tileStyleForm.elements[name];
    select.append(new Option('Site default', ''));
    for (const [key, [name]] of tileFonts) select.append(new Option(name, key));
    select.addEventListener('change', () => {
        if (select.value) textStyleDraft[name] = select.value;
        else delete textStyleDraft[name];
        renderStylePreview();
    });
}

const tileSizeFields = [
    ['titleSize', 'Title size', 18],
    ['bodySize', 'Body size', 14],
].map(([key, label, defaultSize]) => {
    const row = document.createElement('div');
    row.className = 'space-y-1 text-sm';
    row.innerHTML = `
        <div class="flex items-center justify-between gap-2">
            <label for="${key}">${label}</label>
            <div class="flex items-center gap-2">
                <output for="${key}"></output>
                <button type="button" class="px-1 text-blue-300" aria-label="Reset ${label.toLowerCase()}">Default</button>
            </div>
        </div>
        <input id="${key}" type="range" min="${minTileTextSize}" max="${maxTileTextSize}" class="w-full">
    `;
    const input = row.querySelector('input');
    const output = row.querySelector('output');

    function showSize(size = defaultSize) {
        input.value = size;
        output.value = `${input.value} px`;
    }

    function updateSize() {
        const size = input.valueAsNumber;
        if (size === defaultSize) delete textStyleDraft[key];
        else textStyleDraft[key] = size;
        showSize(size);
        renderStylePreview();
    }

    input.addEventListener('input', updateSize);
    row.querySelector('button').addEventListener('click', () => {
        input.value = defaultSize;
        updateSize();
    });
    tileStyleForm.querySelector('[data-sizes]').append(row);
    return { key, showSize };
});

const tileColorFields = [
    ['titleColor', 'Title color', tile => legacyTitleColors[tile.color] ?? '#a1a1aa'],
    ['bodyColor', 'Body color', () => '#a1a1aa'],
    ['linkColor', 'Link color', () => '#93c5fd'],
].map(([key, label, defaultColor]) => {
    const row = document.createElement('div');
    row.dataset.colorRow = '';
    row.innerHTML = `
        <label class="flex flex-1 items-center justify-between gap-2">
            ${label}
            <input name="${key}" type="color" class="h-8 w-12 cursor-pointer rounded bg-zinc-900">
        </label>
        <button type="button" class="px-1 text-sm text-blue-300" aria-label="Reset ${label.toLowerCase()}">Default</button>
    `;
    const input = row.querySelector('input');
    const reset = row.querySelector('button');
    input.addEventListener('input', () => {
        textStyleDraft[key] = input.value;
        renderStylePreview();
    });
    reset.addEventListener('click', () => {
        delete textStyleDraft[key];
        input.value = defaultColor(styleTile);
        editor.syncColor(input);
        renderStylePreview();
    });
    tileStyleForm.querySelector('[data-colors]').append(row);
    return { key, input, defaultColor };
});

function renderStylePreview() {
    applyTileTextStyle(tileStylePreviewTitle, tileStylePreviewBody, textStyleDraft);
}

function openTileStyle(tile) {
    styleTile = tile;
    textStyleDraft = { ...tile.textStyle };
    for (const key of ['titleFont', 'bodyFont']) {
        tileStyleForm.elements[key].value = textStyleDraft[key] ?? '';
    }
    for (const { key, showSize } of tileSizeFields) {
        showSize(textStyleDraft[key]);
    }
    for (const { key, input, defaultColor } of tileColorFields) {
        input.value = textStyleDraft[key] ?? defaultColor(tile);
        editor.syncColor(input);
    }
    tileStylePreview.style.backgroundColor = `rgb(${grid.style.getPropertyValue('--tile-tint')} / ${grid.style.getPropertyValue('--tile-fill-opacity')})`;
    tileStyleForm.querySelector('[data-contrast-note]').hidden = (appearance.autoTextContrast ?? shared.tileMaterial?.autoTextContrast) === false;
    tileStylePreviewTitle.className = `mb-1 text-lg font-semibold ${tile.color}`;
    tileStylePreviewTitle.replaceChildren();
    tileStylePreviewBody.replaceChildren();
    renderTileText(tileStylePreviewTitle, tile.title || 'Title', false);
    renderTileText(tileStylePreviewBody, tile.content || 'Body text', false);
    if (!tileStylePreview.querySelector('a')) {
        const sample = document.createElement('a');
        sample.className = 'text-blue-300 underline';
        sample.textContent = 'Link';
        tileStylePreviewBody.append(' ', sample);
    }
    renderStylePreview();
    tileStyleDialog.showModal();
}

tileStyleForm.querySelector('[data-cancel]').addEventListener('click', () => tileStyleDialog.close());
tileStyleForm.addEventListener('submit', event => {
    event.preventDefault();
    if (Object.keys(textStyleDraft).length) styleTile.textStyle = textStyleDraft;
    else delete styleTile.textStyle;
    tileStyleDialog.close();
    renderTiles();
});

const tileCards = new Map();
const maxTileRow = 10000;
const tileArrowKeys = new Map([
    ['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]],
    ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]],
]);
let tileGridWidth = 0;
let tileColumns = 1;
const originalColumns = 7;
let cancelTileGesture;

// The CSS material is ready at first paint. Lens sampling never blocks the page.
let liquidGlass;
let loadingGlass;
function updateGlass(options) {
    if (liquidGlass) return liquidGlass.update(options);
    if (!options.enabled) return;
    loadingGlass ??= import('/liquid-glass.js?v=1').then(({ createGlass }) => {
        liquidGlass = createGlass(grid, document.getElementById('glassPreview'));
        grid.dispatchEvent(new Event('dashboardlayoutchange'));
    }).catch(() => { loadingGlass = null; });
}

function placeTileCards() {
    // Older layouts were capped at 72rem. Keep them unchanged until a wide move is saved.
    const savedColumns = tiles.find(tile => tile.position?.columns)?.position.columns ?? originalColumns;
    grid.toggleAttribute('data-wide-layout', savedColumns > originalColumns);
    const { width } = grid.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(grid).columnGap);
    tileGridWidth = width;
    const mobile = phoneScreen.matches && tiles.some(tile => tile.mobile);
    const orderedCards = (mobile ? mobileOrder() : tiles).map(tile => tileCards.get(tile)).filter(Boolean);
    if (orderedCards.some((card, index) => grid.children[index] !== card)) grid.append(...orderedCards);
    grid.toggleAttribute('data-mobile-layout', mobile);
    if (mobile) {
        tileColumns = 2;
        grid.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
        for (const [tile, card] of tileCards) {
            card.style.gridColumn = `span ${tile.mobile?.width ?? Math.min(2, tile.w)}`;
            card.style.gridRow = `span ${tile.mobile?.rows ?? tile.h}`;
        }
        grid.dispatchEvent(new Event('dashboardlayoutchange'));
        return;
    }
    // Grow in pairs so the center stays fixed. The same tracks drive snapping and resizing.
    const capacity = (width + gap) / (150 + gap);
    const columns = capacity <= originalColumns ? Math.max(1, Math.floor(capacity))
        : originalColumns + 2 * Math.round((capacity - originalColumns) / 2);
    // On a smaller desktop, remove empty outer columns before falling back to auto placement.
    let first = savedColumns, last = 1;
    let automatic = false;
    for (const tile of tileCards.keys()) {
        if (!tile.position) {
            automatic = true;
            continue;
        }
        first = Math.min(first, tile.position.column);
        last = Math.max(last, tile.position.column + Math.min(tile.w, columns) - 1);
    }
    const centered = Math.floor((columns - savedColumns) / 2);
    let offset = Math.max(0, centered);
    if (columns < savedColumns && savedColumns > originalColumns && !phoneScreen.matches) {
        offset = Math.max(1 - first, Math.min(columns - last, centered));
    }
    const usePositions = last + offset <= columns;

    function arrange(count, shift, slots) {
        tileColumns = count;
        grid.style.gridTemplateColumns = `repeat(${count}, minmax(0, 1fr))`;
        for (const [tile, card] of tileCards) {
            const position = slots?.get(tile) ?? (usePositions ? tile.position : null);
            const span = Math.min(tile.w, count);
            card.style.gridColumn = position ? `${position.column + shift} / span ${span}` : `span ${span}`;
            card.style.gridRow = position ? `${position.row} / span ${tile.h}` : `span ${tile.h}`;
        }
    }
    // Resolve automatic placement in the original grid before opening the two margins.
    // Measuring here does not mutate the draft or save positions until the user moves a tile.
    let slots;
    if (offset > 0 && savedColumns === originalColumns && automatic) {
        arrange(originalColumns, 0);
        slots = measureTileGrid().slots;
    }
    arrange(columns, offset, slots);
    grid.dispatchEvent(new Event('dashboardlayoutchange'));
}

function measureTileGrid() {
    const bounds = grid.getBoundingClientRect();
    const { columnGap, rowGap, gridAutoRows } = getComputedStyle(grid);
    const gapX = parseFloat(columnGap);
    const gapY = parseFloat(rowGap);
    const stepX = (bounds.width + gapX) / tileColumns;
    const stepY = parseFloat(gridAutoRows) + gapY;
    const slots = new Map();
    let lastRow = 0;
    for (const [tile, card] of tileCards) {
        const box = card.getBoundingClientRect();
        const slot = {
            column: 1 + Math.round((box.left - bounds.left) / stepX),
            row: 1 + Math.round((box.top - bounds.top) / stepY),
            w: Math.round((box.width + gapX) / stepX),
            h: Math.round((box.height + gapY) / stepY),
        };
        slots.set(tile, slot);
        lastRow = Math.max(lastRow, slot.row + slot.h - 1);
    }
    return { bounds, gapX, gapY, stepX, stepY, slots, nextRow: Math.min(maxTileRow, lastRow + 1) };
}

function tileSpaceIsFree(slots, tile, target) {
    for (const [other, slot] of slots) {
        if (other !== tile &&
            target.column < slot.column + slot.w && target.column + target.w > slot.column &&
            target.row < slot.row + slot.h && target.row + target.h > slot.row) return false;
    }
    return true;
}

function commitTilePlacement(slots, tile, target) {
    const source = slots.get(tile);
    if (target.w !== source.w) tile.w = target.w;
    if (target.h !== source.h) tile.h = target.h;
    slots.set(tile, target);
    for (const [item, { column, row }] of slots) {
        item.position = { column, row };
        if (tileColumns > originalColumns) item.position.columns = tileColumns;
    }
    tiles.sort((a, b) => a.position.row - b.position.row || a.position.column - b.position.column);
    const focused = document.activeElement;
    grid.append(...tiles.map(item => tileCards.get(item)));
    placeTileCards();
    if (grid.contains(focused)) focused.focus({ preventScroll: true });
}

function moveTileWithKey(event, tile) {
    const direction = tileArrowKeys.get(event.key);
    if (!direction || cancelTileGesture) return;
    event.preventDefault();
    const { slots, nextRow } = measureTileGrid();
    const source = slots.get(tile);
    const [x, y] = direction;
    const target = { ...source, column: source.column + x, row: source.row + y };
    if (target.column < 1 || target.column + target.w - 1 > tileColumns ||
        target.row < 1 || target.row > nextRow || !tileSpaceIsFree(slots, tile, target)) return;
    commitTilePlacement(slots, tile, target);
}

function startTileGesture(event, tile, card, resizing = false) {
    if (event.button !== 0 || cancelTileGesture) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const { pointerId } = event;
    const { bounds, gapX, gapY, stepX, stepY, slots, nextRow } = measureTileGrid();
    const source = slots.get(tile);
    const startX = event.clientX - bounds.left;
    const startY = event.clientY - bounds.top;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const preview = document.createElement('div');
    preview.className = 'tile-drop-preview';
    preview.setAttribute('aria-hidden', 'true');
    grid.append(preview);
    grid.classList.add('tile-grid-dragging');
    if (!resizing) card.classList.add('tile-moving');
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(pointerId);

    let pointer = event;
    let target = source;
    let canDrop = true;
    function draw() {
        const current = grid.getBoundingClientRect();
        const deltaX = pointer.clientX - current.left - startX;
        const deltaY = pointer.clientY - current.top - startY;
        const x = Math.round(deltaX / stepX);
        const y = Math.round(deltaY / stepY);
        target = { ...source };
        if (resizing) {
            target.w = Math.max(1, Math.min(tileColumns - source.column + 1, source.w + x));
            target.h = Math.max(1, Math.min(maxTileRow - source.row + 1, source.h + y));
        } else {
            target.column = Math.max(1, Math.min(tileColumns - source.w + 1, source.column + x));
            target.row = Math.max(1, Math.min(nextRow, source.row + y));
            card.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
        }
        canDrop = tileSpaceIsFree(slots, tile, target);
        preview.classList.toggle('is-blocked', !canDrop);
        preview.style.left = `${(target.column - 1) * stepX}px`;
        preview.style.top = `${(target.row - 1) * stepY}px`;
        preview.style.width = `${target.w * stepX - gapX}px`;
        preview.style.height = `${target.h * stepY - gapY}px`;
    }

    function cancel() {
        controller.abort();
        cancelTileGesture = undefined;
        preview.remove();
        grid.classList.remove('tile-grid-dragging');
        card.classList.remove('tile-moving');
        card.style.transform = '';
        if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    }

    function update(move) {
        pointer = move;
        draw();
    }

    cancelTileGesture = cancel;
    draw();
    handle.addEventListener('pointermove', update, options);
    handle.addEventListener('pointerup', move => {
        update(move);
        cancel();
        const changed = target.column !== source.column || target.row !== source.row ||
            target.w !== source.w || target.h !== source.h;
        if (canDrop && changed) commitTilePlacement(slots, tile, target);
    }, options);
    handle.addEventListener('lostpointercapture', cancel, options);
    window.addEventListener('scroll', draw, options);
    window.addEventListener('keydown', key => {
        if (key.key === 'Escape') cancel();
    }, options);
}

let gridResizeFrame = 0;
new ResizeObserver(() => {
    if (gridResizeFrame) return;
    gridResizeFrame = requestAnimationFrame(() => {
        gridResizeFrame = 0;
        if (grid.getBoundingClientRect().width !== tileGridWidth) {
            cancelTileGesture?.();
            placeTileCards();
        }
    });
}).observe(grid);

const instagramProfile = 'https://www.instagram.com/cyrus_coulter/';

function instagramPostLink(value) {
    const match = /^https:\/\/(?:www\.)?instagram\.com\/(p|reel|tv)\/([\w-]{1,32})\/?(?:[?#].*)?$/i.exec(value.trim());
    return match ? 'https://www.instagram.com/' + match[1].toLowerCase() + '/' + match[2] + '/' : null;
}

function showInstagramPost(media, url, focus = false) {
    const scrollbarProbe = document.createElement('div');
    scrollbarProbe.style.cssText = 'position:absolute;width:100px;height:100px;overflow:scroll;visibility:hidden';
    document.body.append(scrollbarProbe);
    const scrollbarWidth = scrollbarProbe.offsetWidth - scrollbarProbe.clientWidth;
    scrollbarProbe.remove();

    const frame = document.createElement('iframe');
    frame.title = 'Embedded Instagram post';
    frame.referrerPolicy = 'no-referrer';
    frame.loading = focus ? 'eager' : 'lazy';
    frame.style.setProperty('--instagram-scrollbar-width', `${scrollbarWidth}px`);
    if ('credentialless' in frame) frame.credentialless = true;
    frame.src = url + 'embed/';
    media.replaceChildren(frame);
    if (focus) frame.focus();
}

let latestInstagramRequest;
function fetchLatestInstagram() {
    if (!latestInstagramRequest) {
        latestInstagramRequest = fetch('/api/instagram', { signal: AbortSignal.timeout(10000) })
            .then(response => {
                if (!response.ok) throw new Error('Instagram is temporarily unavailable.');
                return response.json();
            })
            .catch(() => {
                latestInstagramRequest = undefined;
                return null;
            });
    }
    return latestInstagramRequest;
}

async function renderInstagram(tile, card, content) {
    const floating = document.createElement('div');
    floating.className = 'instagram-card';
    const link = document.createElement('a');
    link.href = instagramProfile;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'instagram-account';
    const handle = document.createElement('span');
    handle.textContent = '@cyrus_coulter';
    link.append(handle);
    floating.append(link);
    card.append(floating);
    const manual = tile.instagram.post;
    const post = manual ? { url: manual } : (await fetchLatestInstagram())?.post;
    const url = post && instagramPostLink(post.url);
    if (!card.isConnected && !manual) return;
    if (!url) {
        if (isEditing) {
            const setup = galleryButton('Add a post link', 'Add a post link', 'instagram-show instagram-setup', () => openTileKind(tile));
            floating.prepend(setup);
        }
        return;
    }
    link.href = url;
    link.title = 'Open on Instagram';
    const action = document.createElement('span');
    action.className = 'instagram-open';
    action.textContent = 'Open post ↗';
    action.setAttribute('aria-hidden', 'true');
    link.append(action);
    floating.classList.add('instagram-card-has-post');

    const media = document.createElement('div');
    media.className = 'instagram-media';
    const show = galleryButton('Show Instagram post', 'Show post', 'instagram-show', () => showInstagramPost(media, url, true));
    media.append(show);
    floating.append(media);

    if (!isEditing && !tile.content && post.caption) content.textContent = post.caption;
    if (!isEditing && post.image === '/api/instagram?image=1') {
        const preview = document.createElement('img');
        preview.src = post.image;
        preview.alt = 'Preview of the Instagram post';
        preview.loading = 'lazy';
        preview.addEventListener('error', () => preview.remove(), { once: true });
        media.prepend(preview);
    } else if (!isEditing && 'credentialless' in HTMLIFrameElement.prototype &&
        navigator.globalPrivacyControl !== true && navigator.doNotTrack !== '1') {
        showInstagramPost(media, url);
    }
}

const tileKindDialog = document.createElement('dialog');
tileKindDialog.setAttribute('aria-labelledby', 'tileKindTitle');
tileKindDialog.innerHTML = `
    <form class="space-y-4">
        <h2 id="tileKindTitle" class="text-lg font-semibold">Add tile</h2>
        <div data-tile-type class="text-sm">
            <label for="tile-kind-type">Tile type</label>
            <select id="tile-kind-type" name="type" class="mt-1 w-full rounded bg-zinc-900 p-2">
                <option value="standard">Standard tile</option>
                <option value="instagram">Instagram post</option>
            </select>
        </div>
        <div data-instagram-options class="text-sm" hidden>
            <label for="tile-kind-post">Instagram post or reel link</label>
            <input id="tile-kind-post" name="post" type="url" maxlength="500" aria-describedby="tile-kind-help" class="mt-1 w-full rounded bg-zinc-900 p-2">
            <p id="tile-kind-help" class="mt-1 text-zinc-400">Leave blank to use the latest post from @cyrus_coulter when connected.</p>
        </div>
        <div class="flex flex-wrap justify-end gap-2">
            <button type="button" data-remove-post class="rounded px-2 py-2 text-red-300" hidden>Remove post</button>
            <button type="button" data-cancel class="rounded px-3 py-2">Cancel</button>
            <button type="submit" class="rounded bg-emerald-600 px-3 py-2 text-white">Add tile</button>
        </div>
    </form>
`;
ownerPanels.append(tileKindDialog);
const kindForm = tileKindDialog.querySelector('form');
const kindSelect = kindForm.elements.type;
const postInput = kindForm.elements.post;
const kindTitle = tileKindDialog.querySelector('h2');
const kindSubmit = kindForm.querySelector('[type="submit"]');
const removePost = kindForm.querySelector('[data-remove-post]');
let instagramTile;

function syncTileKind() {
    const showPost = kindSelect.value === 'instagram';
    postInput.disabled = !showPost;
    kindForm.querySelector('[data-instagram-options]').hidden = !showPost;
    postInput.setCustomValidity('');
}

function openTileKind(tile) {
    instagramTile = tile;
    kindForm.reset();
    kindForm.querySelector('[data-tile-type]').hidden = kindSelect.disabled = Boolean(tile);
    kindSelect.value = tile ? 'instagram' : 'standard';
    postInput.value = tile?.instagram?.post ?? '';
    kindTitle.textContent = tile ? 'Instagram post' : 'Add tile';
    kindSubmit.textContent = tile ? 'Apply post' : 'Add tile';
    removePost.hidden = !tile?.instagram;
    syncTileKind();
    tileKindDialog.showModal();
}

kindSelect.addEventListener('change', syncTileKind);
postInput.addEventListener('input', () => postInput.setCustomValidity(''));
kindForm.querySelector('[data-cancel]').addEventListener('click', () => tileKindDialog.close());
removePost.addEventListener('click', () => {
    if (!instagramTile?.instagram) return;
    delete instagramTile.instagram;
    tileKindDialog.close();
    renderTiles();
});
kindForm.addEventListener('submit', event => {
    event.preventDefault();
    const instagram = kindSelect.value === 'instagram';
    const typed = instagram ? postInput.value.trim() : '';
    const post = typed ? instagramPostLink(typed) : null;
    if (typed && !post) {
        postInput.setCustomValidity('Enter an Instagram post or reel link.');
        postInput.reportValidity();
        return;
    }

    if (instagramTile) instagramTile.instagram = post ? { post } : {};
    else {
        let id = Date.now();
        while (tiles.some(tile => tile.id === id)) id++;
        const tile = { id, title: instagram ? 'Instagram' : 'New Tile', content: instagram ? '' : 'New Content',
            w: instagram ? 2 : 1, h: instagram ? 2 : 1, color: 'text-zinc-400' };
        if (instagram) tile.instagram = post ? { post } : {};
        tiles.push(tile);
    }
    tileKindDialog.close();
    renderTiles();
});

const textDialog = document.getElementById('tileText');
const textForm = textDialog.querySelector('form');
function openTileText(tile) {
    textForm.elements.heading.value = tile.title;
    textForm.elements.body.value = tile.content;
    textForm.onsubmit = event => {
        event.preventDefault();
        tile.title = textForm.elements.heading.value;
        tile.content = textForm.elements.body.value;
        textDialog.close();
        renderTiles();
    };
    textDialog.showModal();
}
textForm.querySelector('[data-cancel]').addEventListener('click', () => textDialog.close());

function renderTiles() {
    mobileButton.hidden = !isEditing || !tiles.length;
    cancelTileGesture?.();
    liquidGlass?.reset();
    for (const timer of photoIntervals.splice(0)) clearInterval(timer);
    renderAppearance();
    renderBackground();
    const cards = document.createDocumentFragment();
    grid.classList.toggle('tile-grid-editing', isEditing);
    tileCards.clear();
    for (const tile of tiles) {
        if (tile.hidden && !isEditing) continue;
        const card = document.createElement('div');
        card.dataset.tileId = tile.id;
        card.className = isEditing ? 'tile tile-edit-mode' : 'tile';
        card.style.backgroundColor = `rgba(22, 22, 22, ${appearance.tileOpacity / 100})`;

        const title = document.createElement('h2');
        title.className = `text-lg font-semibold mb-1 ${tile.color}`;
        renderTileText(title, tile.title);

        const content = document.createElement('p');
        content.className = 'text-zinc-400 text-sm overflow-hidden whitespace-pre-wrap';
        renderTileText(content, tile.content);
        applyTileTextStyle(title, content, tile.textStyle);
        card.append(title, content);
        renderGallery(tile, card);
        if (tile.instagram) renderInstagram(tile, card, content);

        if (isEditing) {
            title.contentEditable = 'plaintext-only';
            content.contentEditable = 'plaintext-only';
            title.addEventListener('input', () => { tile.title = title.innerText; });
            content.addEventListener('input', () => { tile.content = content.innerText; });

            card.toggleAttribute('data-tile-hidden', Boolean(tile.hidden));
            const options = editor.tileButton(tile, {
                style: () => openTileStyle(tile),
                link: () => openLinkEditor(tile),
                photos: () => openPhotoEditor(tile),
                instagram: () => openTileKind(tile),
                text: () => openTileText(tile),
                visibility() {
                    if (tile.hidden) delete tile.hidden;
                    else tile.hidden = true;
                    card.toggleAttribute('data-tile-hidden', Boolean(tile.hidden));
                    options.querySelector('span').textContent = tile.hidden ? 'Hidden' : 'Edit';
                },
                remove() {
                    if (!confirm('Delete this tile from the draft?')) return;
                    tiles = tiles.filter(item => item.id !== tile.id);
                    renderTiles();
                },
            });
            const moveHandle = document.createElement('button');
            moveHandle.type = 'button';
            moveHandle.className = 'tile-move';
            moveHandle.textContent = 'Move';
            moveHandle.setAttribute('aria-label', `Move ${tile.title || 'tile'}`);
            moveHandle.title = 'Drag to move, or use the arrow keys';
            moveHandle.addEventListener('pointerdown', event => startTileGesture(event, tile, card));
            moveHandle.addEventListener('keydown', event => moveTileWithKey(event, tile));
            const editorTools = document.createElement('div');
            editorTools.className = 'tile-editor-tools';
            editorTools.append(moveHandle, options);
            card.append(editorTools);

            const resizeHandle = document.createElement('div');
            resizeHandle.className = 'resizer';
            resizeHandle.addEventListener('pointerdown', event => startTileGesture(event, tile, card, true));
            card.append(resizeHandle);
        }

        tileCards.set(tile, card);
        cards.append(card);
    }
    grid.replaceChildren(cards);
    placeTileCards();
}

function setEditing(editing) {
    isEditing = editing;
    document.body.toggleAttribute('data-editing', editing);
    if (!editing) ownerPassword = '';

    editButton.textContent = 'Edit Layout';
    if (editing) editButton.innerHTML = '<span>Finish &amp; </span>Save';
    editButton.classList.toggle('bg-emerald-600', editing);
    editButton.classList.toggle('hover:bg-emerald-500', editing);
    editButton.classList.toggle('text-white', editing);
    editButton.classList.toggle('bg-zinc-800', !editing);
    editButton.classList.toggle('hover:bg-zinc-700', !editing);
    editButton.classList.toggle('text-zinc-400', !editing);
    addButton.hidden = !editing;
    backgroundButton.hidden = !editing;
    appearanceButton.hidden = !editing;
    designButton.hidden = !editing;
    searchButton.hidden = !editing;
    importButton.hidden = !editing || legacyTiles === null;
    revertButton.hidden = !editing;
    gamesLink.hidden = !editing;
    renderTiles();
}

function openOwnerDialog() {
    prepareEditor();
    showMessage(ownerError);
    dialog.showModal();
}

ownerForm.addEventListener('submit', async event => {
    event.preventDefault();
    const password = passwordInput.value;
    if (!/^[\x21-\x7e]{32,256}$/.test(password)) {
        showMessage(ownerError, 'Enter your publishing password.');
        return;
    }

    passwordInput.disabled = true;
    unlockButton.disabled = true;
    cancelButton.disabled = true;
    showMessage(ownerError);
    try {
        const layout = await layoutRequest('POST', password);
        // Wait for the private launch cookie before revealing the editor links.
        await fetch('/api/office', { method: 'POST', headers: { Authorization: `Bearer ${password}` } }).catch(() => {});
        await prepareEditor();
        if (!editor) throw new Error('Editor could not load. Refresh and try again.');
        ownerPassword = password;
        if (!isEditing) {
            legacyTiles = readLegacyLayout();
            applySharedLayout(layout);
            setEditing(true);
        }
        showMessage(status);
        dialog.close();
    } catch (error) {
        showMessage(ownerError, error.message);
    } finally {
        passwordInput.disabled = false;
        unlockButton.disabled = false;
        cancelButton.disabled = false;
        if (dialog.open) passwordInput.focus();
    }
});

// Games and the office are only offered inside the unlocked editor. They open in a new
// tab so an unsaved layout draft is never lost. The office itself is served only to
// the session cookie issued at unlock (see api/office.mjs).

// The first time the office is opened on a browser, warn that it is heavy to run.
// "Open office" opens it from the dialog click, so the new tab is still user-initiated.
const officeLink = document.getElementById('officeLink');
// The Office pill sits just left of Confetti, whatever width Confetti renders at.
const confettiPill = document.getElementById('confettiBtn');
if (confettiPill && 'ResizeObserver' in window) {
    new ResizeObserver(() => {
        if (confettiPill.offsetWidth) document.documentElement.style.setProperty('--confetti-w', confettiPill.offsetWidth + 'px');
    }).observe(confettiPill);
}
const officeWarning = document.getElementById('officeWarning');
const officeWarningKey = 'office-performance-warning-seen';
officeLink.addEventListener('click', event => {
    let seen = false;
    try { seen = localStorage.getItem(officeWarningKey) === '1'; } catch { /* storage blocked */ }
    if (seen || !officeWarning) return;
    event.preventDefault();
    officeWarning.returnValue = '';
    officeWarning.showModal();
});
officeWarning?.addEventListener('close', () => {
    if (officeWarning.returnValue !== 'open') return;
    if (document.getElementById('officeWarningSkip').checked) {
        try { localStorage.setItem(officeWarningKey, '1'); } catch { /* storage blocked */ }
    }
    window.open(officeLink.href, '_blank');
});

dialog.addEventListener('cancel', event => {
    if (unlockButton.disabled) event.preventDefault();
});
dialog.addEventListener('close', () => { passwordInput.value = ''; });
cancelButton.addEventListener('click', () => dialog.close());

editButton.addEventListener('click', async () => {
    if (!isEditing) {
        openOwnerDialog();
        return;
    }

    cancelTileGesture?.();
    editButton.disabled = true;
    addButton.disabled = true;
    backgroundButton.disabled = true;
    appearanceButton.disabled = true;
    designButton.disabled = true;
    searchButton.disabled = true;
    mobileButton.disabled = true;
    headerEditor.disabled = true;
    importButton.disabled = true;
    revertButton.disabled = true;
    grid.inert = true;
    showMessage(status, 'Publishing layout…');
    try {
        const publishedBackgrounds = await uploadBackgrounds();
        const layout = await layoutRequest('PUT', ownerPassword, {
            tiles, backgrounds: publishedBackgrounds, appearance, searchAppearance, revision: shared.revision,
        });
        applySharedLayout(layout);
        setEditing(false);
        showMessage(status, 'Layout published. Everyone will see it.');
    } catch (error) {
        showMessage(status, error.message);
        if (error.status === 401) openOwnerDialog();
    } finally {
        editButton.disabled = false;
        addButton.disabled = false;
        backgroundButton.disabled = false;
        appearanceButton.disabled = false;
        designButton.disabled = false;
        searchButton.disabled = false;
        mobileButton.disabled = false;
        headerEditor.disabled = false;
        importButton.disabled = false;
        revertButton.disabled = false;
        grid.inert = false;
    }
});

addButton.addEventListener('click', () => openTileKind());

importButton.addEventListener('click', () => {
    if (legacyTiles !== null && confirm('Replace this editing draft with the layout saved in this browser?')) {
        tiles = structuredClone(legacyTiles);
        renderTiles();
        showMessage(status, 'Browser layout loaded. Select Finish & Save to publish it for everyone.');
    }
});

revertButton.addEventListener('click', () => {
    if (confirm('Discard all unsaved changes?')) {
        applySharedLayout(shared);
        setEditing(false);
    }
});

function mountTileAppearance({ createTileContrastRenderer, sampleBackground } = {}) {
    const defaults = {
        tileFinish: 'solid',
        tileColorSource: 'manual',
        tileColor: '#161616',
        glassOpacity: 45,
        glassBlur: 16,
        glassShine: 65,
        glassRefraction: 65,
        glassMotion: 55,
        autoTextContrast: true,
    };
    const fields = appearanceForm.elements;
    const solidOpacity = fields.tileOpacity.parentElement;
    const controls = document.getElementById('tileMaterialControls');
    solidOpacity.before(controls.content.cloneNode(true));
    const manualColor = document.getElementById('manualTileColor');
    const glassControls = document.getElementById('glassControls');
    const blurOutput = appearanceForm.querySelector('output[for="glassBlur"]');
    const paintContrast = createTileContrastRenderer?.(grid, tileCards, legacyTitleColors);

    const preview = document.getElementById('glassPreview');
    const opaque = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
    opaque.addEventListener('change', () => paintTiles(true));
    const samples = new WeakMap();

    function backgroundPhoto() {
        const image = activeBackgroundImage;
        if (!image || !sampleBackground) return null;
        if (!samples.has(image)) {
            try {
                samples.set(image, sampleBackground(image));
            } catch {
                samples.set(image, null);
            }
        }
        return samples.get(image);
    }

    function currentMaterial() {
        return { ...defaults, ...shared.tileMaterial, ...appearance };
    }

    function readMaterial() {
        return {
            tileFinish: fields.tileFinish.value,
            tileColorSource: fields.tileColorSource.value,
            tileColor: fields.tileColor.value,
            glassOpacity: fields.glassOpacity.valueAsNumber,
            glassBlur: fields.glassBlur.valueAsNumber,
            glassShine: fields.glassShine.valueAsNumber,
            glassRefraction: fields.glassRefraction.valueAsNumber,
            glassMotion: fields.glassMotion.valueAsNumber,
            autoTextContrast: fields.autoTextContrast.checked,
        };
    }

    function paintTiles(immediate = false) {
        const material = appearanceDialog.open
            ? { ...readMaterial(), tileOpacity: fields.tileOpacity.valueAsNumber }
            : currentMaterial();
        const designed = document.documentElement.dataset.design === 'nothing';
        if (designed) {
            grid.dataset.tileFinish = 'solid';
            updateGlass({ enabled: false, image: activeBackgroundImage, preview: false });
            paintContrast?.(null, immediate);
            return;
        }
        const glass = material.tileFinish === 'glass';
        const accessible = glass && opaque.matches;
        const opacity = accessible ? 1 : (glass ? material.glassOpacity : material.tileOpacity) / 100;
        const matchesPhoto = material.tileColorSource === 'background';
        const manualTint = [1, 3, 5].map(index =>
            parseInt(material.tileColor.slice(index, index + 2), 16)
        );
        const usesPhoto = matchesPhoto || (material.autoTextContrast && opacity < 1);
        const photo = usesPhoto ? backgroundPhoto() : null;
        const tint = matchesPhoto && requestedBackgroundSource ? photo?.tint ?? [22, 22, 22] : manualTint;
        const dimming = (appearanceDialog.open ? fields.backgroundDimming.valueAsNumber : appearance.backgroundDimming) / 100;
        const shine = glass && !accessible ? material.glassShine / 100 : 0;
        const blur = glass && !accessible ? material.glassBlur : 0;
        grid.dataset.tileFinish = material.tileFinish;
        for (const surface of [grid, preview]) {
            surface.style.setProperty('--tile-tint', tint.join(' '));
            surface.style.setProperty('--tile-fill-opacity', opacity);
            surface.style.setProperty('--glass-blur', blur + 'px');
            surface.style.setProperty('--glass-shine', shine);
        }
        const light = .2126 * tint[0] + .7152 * tint[1] + .0722 * tint[2];
        preview.style.color = light * opacity + 120 * (1 - opacity) > 145 ? '#101114' : '#fff';
        updateGlass({
            enabled: glass && !accessible, image: activeBackgroundImage,
            preview: appearanceDialog.open && glass, dimming, opacity, shine,
            refraction: material.glassRefraction / 100, motion: material.glassMotion / 100,
        });
        paintContrast?.(material.autoTextContrast || accessible ? {
            photo, tint, opacity, glass, dimming, blur, shine,
        } : null, immediate);
    }

    const presets = {
        regular: [45, 16, 65, 65, 55],
        clear: [15, 3, 78, 85, 60],
        frosted: [58, 28, 48, 40, 30],
    };
    const sliders = ['glassOpacity', 'glassBlur', 'glassShine', 'glassRefraction', 'glassMotion'];
    const presetButtons = glassControls.querySelectorAll('[data-preset]');
    for (const button of presetButtons) {
        button.addEventListener('click', () => {
            const values = presets[button.dataset.preset];
            sliders.forEach((key, index) => { fields[key].value = values[index]; });
            updateAppearanceSliders();
            syncControls();
        });
    }

    function syncControls() {
        const glass = fields.tileFinish.value === 'glass';
        solidOpacity.hidden = glass;
        glassControls.hidden = preview.hidden = !glass;
        for (const button of presetButtons) {
            const values = presets[button.dataset.preset];
            button.setAttribute('aria-pressed', String(sliders.every((key, i) => fields[key].valueAsNumber === values[i])));
        }
        manualColor.hidden = fields.tileColorSource.value === 'background';
        if (manualColor.hidden) editor.syncColor(fields.tileColor);
        wallpaper.style.setProperty('--wallpaper-dimming', `${fields.backgroundDimming.value}%`);
        blurOutput.value = `${fields.glassBlur.value} px`;
        paintTiles();
    }

    appearanceButton.addEventListener('click', () => {
        const material = currentMaterial();
        for (const field of Object.keys(defaults)) {
            if (fields[field].type === 'checkbox') fields[field].checked = material[field];
            else fields[field].value = material[field];
        }
        editor.syncColor(fields.tileColor);
        updateAppearanceSliders();
        syncControls();
    });
    appearanceForm.addEventListener('input', syncControls);
    appearanceForm.addEventListener('submit', () => {
        // The dashboard submits these draft settings with the layout.
        Object.assign(appearance, readMaterial());
        paintTiles();
    });
    appearanceDialog.addEventListener('close', () => {
        wallpaper.style.setProperty('--wallpaper-dimming', `${appearance.backgroundDimming}%`);
        paintTiles();
    });

    grid.addEventListener('dashboardlayoutchange', () => paintTiles());
    return paintTiles;
}

async function waitForInitialTileArtwork() {
    const photos = [];
    const fonts = [];
    for (const [tile, card] of tileCards) {
        const { top, bottom } = card.getBoundingClientRect();
        if (top >= innerHeight || bottom <= 0) continue;
        if (tilePhotos(tile).length) {
            const image = card.querySelector('img');
            image.loading = 'eager';
            photos.push(image.decode());
        }
        for (const text of card.querySelectorAll(':scope > :is(h2, p)')) {
            if (text.style.fontFamily) fonts.push(text);
        }
    }
    const textReady = fonts.length && Promise.all([...tileFontLoads.values()]).then(() => Promise.allSettled(fonts.map(element => {
        const { fontWeight, fontFamily } = getComputedStyle(element);
        return document.fonts.load(`${fontWeight} 16px ${fontFamily}`, element.textContent);
    })));
    let timer;
    await Promise.race([
        Promise.allSettled([textReady, ...photos]),
        new Promise(resolve => { timer = setTimeout(resolve, 5000); }),
    ]);
    clearTimeout(timer);
}

async function startDashboard() {
    const contrast = import('/tile-contrast.js?v=4').catch(() => undefined);
    const initial = await initialDashboard;
    if (initial) {
        applySharedLayout(initial.layout);
        if (initial.background) backgroundImages.set(initial.source, initial.background);
    } else {
        tiles = [];
        appearance.title = '';
        appearance.subtitle = '';
        showMessage(status, 'The saved layout could not be loaded. Refresh to try again.');
    }
    // The same cards provide the skeleton and the final grid, including responsive placement.
    renderTiles();
    const background = initial?.background;
    const slowWallpaper = background && setTimeout(() => {
        showMessage(status, 'The background is still loading. You can refresh to retry.');
    }, 10000);
    // Keep the skeleton while the wallpaper is downloading. Tile photos and fonts have their own limit.
    const [contrastModule] = await Promise.all([contrast, background?.ready, waitForInitialTileArtwork()]);
    clearTimeout(slowWallpaper);
    if (background) showMessage(status, background.decoded ? '' : 'The background could not be loaded. Refresh to retry.');
    mountTileAppearance(contrastModule)(true);
    document.documentElement.removeAttribute('data-layout-loading');
    document.dispatchEvent(new Event('dashboardready'));
    grid.removeAttribute('aria-busy');
    grid.inert = false;
    editButton.disabled = false;
}

editButton.disabled = true;
startDashboard();
