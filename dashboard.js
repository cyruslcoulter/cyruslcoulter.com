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
