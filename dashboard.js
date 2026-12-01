'use strict';

const defaultTiles = [
    { id: 1, title: 'Banking', content: 'Financial Center Consultant II', w: 1, h: 1, color: 'text-emerald-400' },
    { id: 2, title: 'System Specs', content: 'i7-14700K | RTX 4070 Ti Super', w: 2, h: 1, color: 'text-blue-400' },
    { id: 3, title: 'Current Focus', content: 'Optimizing Minecraft 1.21.11 and Baritone.', w: 3, h: 1, color: 'text-orange-400' },
];

const grid = document.getElementById('grid');
const editButton = document.getElementById('editBtn');
const addButton = document.getElementById('addBtn');
const importButton = document.getElementById('importBtn');
const revertButton = document.getElementById('revertBtn');
const status = document.getElementById('layoutStatus');
const dialog = document.getElementById('ownerDialog');
const ownerForm = document.getElementById('ownerForm');
const passwordInput = document.getElementById('ownerPassword');
const ownerError = document.getElementById('ownerError');
const unlockButton = document.getElementById('unlockBtn');
const cancelButton = document.getElementById('cancelOwner');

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

function renderTileText(element, text) {
    if (isEditing) {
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

const linkDialog = document.createElement('dialog');
linkDialog.setAttribute('aria-labelledby', 'tileLinkTitle');
linkDialog.style.cssText = 'width:min(24rem,calc(100% - 2rem));background:#18181b;color:#ededed;border:1px solid #3f3f46;border-radius:1rem;padding:1.25rem';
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
document.body.append(linkDialog);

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

const maxImageDataLength = 96 * 1024;
const allowedImageTypes = ['image/jpeg', 'image/png', 'image/webp'];

async function resizeTileImage(file) {
    if (!allowedImageTypes.includes(file.type)) {
        throw new Error('Choose a JPG, PNG, or WebP image.');
    }
    if (file.size > 25 * 1024 * 1024) {
        throw new Error('Choose an image smaller than 25 MB.');
    }

    const bitmap = await createImageBitmap(file).catch(() => {
        throw new Error('This image could not be opened. Try a different file.');
    });
    try {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser could not prepare the image.');

        const longestEdge = Math.max(bitmap.width, bitmap.height);
        for (const edge of [960, 720, 540, 405, 300, 224, 160]) {
            const scale = Math.min(1, edge / longestEdge);
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/webp', 0.82);
            if (dataUrl.startsWith('data:image/') && dataUrl.length <= maxImageDataLength) return dataUrl;
        }
        throw new Error('This image could not be compressed enough. Try a smaller image.');
    } finally {
        bitmap.close();
    }
}

const imageDialog = document.createElement('dialog');
imageDialog.setAttribute('aria-labelledby', 'tileImageTitle');
imageDialog.style.cssText = linkDialog.style.cssText;
imageDialog.innerHTML = `
    <form>
        <fieldset class="space-y-4">
            <h2 id="tileImageTitle" class="text-lg font-semibold">Tile image</h2>
            <label class="block text-sm">
                Image file
                <input name="file" type="file" accept="image/jpeg,image/png,image/webp"
                    class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
            </label>
            <label class="block text-sm">
                Image description (optional)
                <input name="description" maxlength="160" type="text"
                    class="mt-1 w-full rounded-lg border border-zinc-600 bg-zinc-900 p-2">
            </label>
            <p role="alert" class="text-sm text-red-300" hidden></p>
            <div class="flex flex-wrap justify-end gap-2">
                <button name="remove" type="button" class="rounded-lg px-3 py-2 text-red-300">Remove image</button>
                <button name="cancel" type="button" class="rounded-lg px-3 py-2 text-zinc-300">Cancel</button>
                <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-white">Apply image</button>
            </div>
        </fieldset>
    </form>
`;
document.body.append(imageDialog);

const imageForm = imageDialog.querySelector('form');
const imageFields = imageForm.querySelector('fieldset');
const imageFile = imageForm.elements.file;
const imageDescription = imageForm.elements.description;
const removeImageButton = imageForm.elements.remove;
const imageError = imageForm.querySelector('[role="alert"]');
let imageTile;

function openImageEditor(tile) {
    imageTile = tile;
    imageForm.reset();
    imageFile.required = !tile.image;
    imageDescription.value = tile.image?.alt ?? '';
    removeImageButton.hidden = !tile.image;
    showMessage(imageError);
    imageDialog.showModal();
}

imageForm.elements.cancel.addEventListener('click', () => imageDialog.close());
imageDialog.addEventListener('cancel', event => {
    if (imageFields.disabled) event.preventDefault();
});
removeImageButton.addEventListener('click', () => {
    delete imageTile.image;
    imageDialog.close();
    renderTiles();
});

imageForm.addEventListener('submit', async event => {
    event.preventDefault();
    const file = imageFile.files[0];
    const alt = imageDescription.value.trim();
    imageFields.disabled = true;
    showMessage(imageError);
    try {
        const dataUrl = file ? await resizeTileImage(file) : imageTile.image.dataUrl;
        imageTile.image = { dataUrl, alt };
        imageDialog.close();
        renderTiles();
    } catch (error) {
        showMessage(imageError, error.message || 'This image could not be added.');
    } finally {
        imageFields.disabled = false;
    }
});

function renderTiles() {
    grid.replaceChildren();
    for (const tile of tiles) {
        const card = document.createElement('div');
        card.className = isEditing ? 'tile tile-edit-mode' : 'tile';
        card.style.gridColumn = `span ${tile.w}`;
        card.style.gridRow = `span ${tile.h}`;

        const title = document.createElement('h2');
        title.className = `text-lg font-semibold mb-1 ${tile.color}`;
        renderTileText(title, tile.title);

        const content = document.createElement('p');
        content.className = 'text-zinc-400 text-sm overflow-hidden whitespace-pre-wrap';
        renderTileText(content, tile.content);
        card.append(title, content);
        if (tile.image) {
            const image = document.createElement('img');
            image.src = tile.image.dataUrl;
            image.alt = tile.image.alt;
            image.className = 'min-h-0 w-full flex-1 rounded-lg object-contain';
            card.append(image);
        }

        if (isEditing) {
            title.contentEditable = 'plaintext-only';
            content.contentEditable = 'plaintext-only';
            title.addEventListener('input', () => { tile.title = title.innerText; });
            content.addEventListener('input', () => { tile.content = content.innerText; });

            const linkButton = document.createElement('button');
            linkButton.type = 'button';
            linkButton.className = 'text-xs text-blue-300 underline';
            linkButton.textContent = 'Link';
            linkButton.addEventListener('click', () => openLinkEditor(tile));
            const imageButton = document.createElement('button');
            imageButton.type = 'button';
            imageButton.className = linkButton.className;
            imageButton.textContent = 'Image';
            imageButton.addEventListener('click', () => openImageEditor(tile));

            const tileActions = document.createElement('div');
            tileActions.className = 'absolute bottom-2 left-4 flex gap-3';
            tileActions.append(linkButton, imageButton);
            card.append(tileActions);

            const resizeHandle = document.createElement('div');
            resizeHandle.className = 'resizer';
            resizeHandle.addEventListener('pointerdown', event => resizeTile(event, tile, card));
            card.append(resizeHandle);

            const removeButton = document.createElement('button');
            removeButton.type = 'button';
            removeButton.className = 'absolute top-2 right-2 text-zinc-600 hover:text-red-500 text-xs';
            removeButton.textContent = '✕';
            removeButton.setAttribute('aria-label', `Remove ${tile.title || 'tile'}`);
            removeButton.addEventListener('click', () => {
                tiles = tiles.filter(item => item.id !== tile.id);
                renderTiles();
            });
            card.append(removeButton);
        }

        grid.append(card);
    }
}

function resizeTile(event, tile, card) {
    if (event.button !== 0) return;

    event.preventDefault();
    const handle = event.currentTarget;
    const { clientX: startX, clientY: startY } = event;
    const { w: startWidth, h: startHeight } = tile;
    handle.setPointerCapture(event.pointerId);

    function resize(move) {
        tile.w = Math.max(1, startWidth + Math.round((move.clientX - startX) / 160));
        tile.h = Math.max(1, startHeight + Math.round((move.clientY - startY) / 160));
        card.style.gridColumn = `span ${tile.w}`;
        card.style.gridRow = `span ${tile.h}`;
    }

    handle.addEventListener('pointermove', resize);
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', resize), { once: true });
}

function setEditing(editing) {
    isEditing = editing;
    if (!editing) ownerPassword = '';

    editButton.textContent = editing ? 'Finish & Save' : 'Edit Layout';
    editButton.classList.toggle('bg-emerald-600', editing);
    editButton.classList.toggle('hover:bg-emerald-500', editing);
    editButton.classList.toggle('text-white', editing);
    editButton.classList.toggle('bg-zinc-800', !editing);
    editButton.classList.toggle('hover:bg-zinc-700', !editing);
    editButton.classList.toggle('text-zinc-400', !editing);
    addButton.hidden = !editing;
    importButton.hidden = !editing || legacyTiles === null;
    revertButton.hidden = !editing;
    renderTiles();
}

function openOwnerDialog() {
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

    editButton.disabled = true;
    addButton.disabled = true;
    importButton.disabled = true;
    revertButton.disabled = true;
    grid.inert = true;
    showMessage(status, 'Publishing layout…');
    try {
        const layout = await layoutRequest('PUT', ownerPassword, { tiles, revision: shared.revision });
        applySharedLayout(layout);
        setEditing(false);
        showMessage(status, 'Layout published. Everyone will see it.');
    } catch (error) {
        showMessage(status, error.message);
        if (error.status === 401) openOwnerDialog();
    } finally {
        editButton.disabled = false;
        addButton.disabled = false;
        importButton.disabled = false;
        revertButton.disabled = false;
        grid.inert = false;
    }
});

addButton.addEventListener('click', () => {
    let id = Date.now();
    while (tiles.some(tile => tile.id === id)) id++;
    tiles.push({ id, title: 'New Tile', content: 'New Content', w: 1, h: 1, color: 'text-zinc-400' });
    renderTiles();
});

importButton.addEventListener('click', () => {
    if (legacyTiles !== null && confirm('Replace this editing draft with the layout saved in this browser?')) {
        tiles = structuredClone(legacyTiles);
        renderTiles();
        showMessage(status, 'Browser layout loaded. Select Finish & Save to publish it for everyone.');
    }
});

revertButton.addEventListener('click', () => {
    if (confirm('Discard all unsaved changes?')) {
        tiles = structuredClone(shared.tiles ?? defaultTiles);
        setEditing(false);
        showMessage(status);
    }
});

editButton.disabled = true;
layoutRequest()
    .then(applySharedLayout)
    .catch(() => showMessage(status, 'The shared layout is temporarily unavailable. Showing the default layout.'))
    .finally(() => {
        renderTiles();
        editButton.disabled = false;
    });
