const endpoint = '/api/messages';
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

async function messageRequest(path = '', options = {}) {
    const response = await fetch(endpoint + path, { ...options, cache: 'no-store', redirect: 'error' });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
        const error = new Error(data?.error || 'Messaging is temporarily unavailable. Try again.');
        error.status = response.status;
        throw error;
    }
    return data;
}

export function mountMessageForm(button, dialog) {
    const form = dialog.querySelector('form');
    const fields = form.querySelector('fieldset');
    const { name, email, message, website } = form.elements;
    const close = dialog.querySelector('[data-message-close]');
    const count = dialog.querySelector('[data-message-count]');
    const status = dialog.querySelector('[data-message-status]');
    let sending = false;
    let draft = '';
    let id;

    function updateCount() {
        count.textContent = `${message.value.length.toLocaleString()} / 2,000`;
    }

    button.addEventListener('click', () => {
        status.textContent = '';
        dialog.showModal();
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => {
        if (sending) event.preventDefault();
    });
    message.addEventListener('input', () => {
        message.setCustomValidity('');
        updateCount();
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (sending) return;
        if (!message.value.trim()) {
            message.setCustomValidity('Enter a message.');
            message.reportValidity();
            return;
        }
        const content = { name: name.value.trim(), email: email.value.trim(), message: message.value.trim(), website: website.value };
        const key = JSON.stringify(content);
        if (key !== draft) {
            draft = key;
            id = crypto.randomUUID();
        }
        sending = fields.disabled = close.disabled = true;
        status.textContent = 'Sending…';
        try {
            await messageRequest('', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, ...content }),
                signal: AbortSignal.timeout(12000),
            });
            form.reset();
            draft = '';
            updateCount();
            status.textContent = 'Message sent.';
        } catch (error) {
            status.textContent = error.name === 'TimeoutError'
                ? 'The send could not be confirmed. Try sending again.'
                : error.message;
        } finally {
            sending = fields.disabled = close.disabled = false;
        }
    });
}

function textElement(tag, text, className = '') {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
}

function mountInbox(root, onUnauthorized) {
    root.innerHTML = `
        <div class="analytics-toolbar">
            <label>Show
                <select data-inbox-filter>
                    <option value="all">All messages</option>
                    <option value="unread">Unread</option>
                </select>
            </label>
            <button type="button" data-inbox-refresh>Refresh messages</button>
            <p data-inbox-unread></p>
        </div>
        <p class="analytics-status" role="status" data-inbox-status></p>
        <div class="message-list" data-inbox-list></div>
        <div class="analytics-toolbar analytics-pagination" data-inbox-pagination hidden>
            <button type="button" data-inbox-previous>Previous messages</button>
            <p data-inbox-page></p>
            <button type="button" data-inbox-next>Next messages</button>
        </div>
    `;
    const get = key => root.querySelector(`[data-inbox-${key}]`);
    const filter = get('filter');
    const refresh = get('refresh');
    const previous = get('previous');
    const next = get('next');
    const status = get('status');
    const list = get('list');
    let password = '';
    let pending;
    let offset = 0;
    let pageSize = 20;
    let total = 0;

    function cardButton(label, action) {
        const button = textElement('button', label);
        button.type = 'button';
        button.addEventListener('click', action);
        return button;
    }

    function renderMessage(entry) {
        const card = document.createElement('article');
        card.className = 'analytics-card message-card';
        const header = document.createElement('header');
        const sender = textElement('h3', entry.name || 'Anonymous');
        const time = textElement('time', timeFormat.format(new Date(entry.time)));
        time.dateTime = entry.time;
        header.append(sender, time);
        if (entry.unread) header.append(textElement('span', 'Unread', 'message-unread'));

        const message = textElement('p', entry.message, 'message-content');
        const actions = document.createElement('div');
        actions.className = 'analytics-toolbar message-actions';
        if (entry.email) {
            const address = textElement('p', entry.email, 'message-email');
            const reply = textElement('a', 'Reply by email', 'message-reply');
            reply.href = 'mailto:' + encodeURIComponent(entry.email).replace('%40', '@');
            card.append(header, address, message);
            actions.append(reply);
        } else {
            card.append(header, message);
        }
        const mark = cardButton(entry.unread ? 'Mark as read' : 'Mark as unread', () => load(offset, {
            method: 'PATCH', body: JSON.stringify({ id: entry.id, unread: !entry.unread }),
        }));
        const remove = cardButton('Delete', () => {
            if (confirm('Delete this message permanently?')) {
                load(offset, { method: 'DELETE', path: '?id=' + encodeURIComponent(entry.id) });
            }
        });
        actions.append(mark, remove);
        card.append(actions);
        return card;
    }

    function updateButtons() {
        const busy = Boolean(pending);
        filter.disabled = refresh.disabled = busy;
        previous.disabled = busy || offset === 0;
        next.disabled = busy || offset + pageSize >= total;
        for (const button of list.querySelectorAll('button')) button.disabled = busy;
    }

    function close() {
        pending?.abort();
        pending = null;
        password = '';
        list.replaceChildren();
        get('unread').textContent = status.textContent = '';
        get('pagination').hidden = true;
        updateButtons();
    }

    async function load(start = 0, change) {
        if (!password) return;
        pending?.abort();
        const controller = new AbortController();
        pending = controller;
        updateButtons();
        status.textContent = change ? 'Updating message…' : 'Loading messages…';
        const options = {
            headers: { Authorization: 'Bearer ' + password, 'Content-Type': 'application/json' },
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        };
        try {
            if (change) await messageRequest(change.path, { ...options, method: change.method, body: change.body });
            const params = new URLSearchParams({ filter: filter.value, offset: start });
            const data = await messageRequest('?' + params, options);
            if (pending !== controller) return;
            offset = data.offset;
            pageSize = data.pageSize;
            total = data.total;
            list.replaceChildren(...data.messages.map(renderMessage));
            status.textContent = total ? '' : filter.value === 'unread' ? 'No unread messages.' : 'No messages yet.';
            get('unread').textContent = `${data.unread} unread`;
            get('pagination').hidden = total <= pageSize;
            get('page').textContent = total ? `${offset + 1}–${offset + data.messages.length} of ${total}` : '';
        } catch (error) {
            if (pending !== controller) return;
            if (error.status === 401) {
                onUnauthorized();
                return;
            }
            status.textContent = error.name === 'TimeoutError' ? 'The inbox could not be reached. Try Refresh messages.' : error.message;
        } finally {
            if (pending === controller) {
                pending = null;
                updateButtons();
                if (change) refresh.focus();
            }
        }
    }

    filter.addEventListener('change', () => load());
    refresh.addEventListener('click', () => load());
    previous.addEventListener('click', () => load(offset - pageSize));
    next.addEventListener('click', () => load(offset + pageSize));

    return {
        open(value) {
            close();
            password = value;
            filter.value = 'all';
            load();
        },
        close,
    };
}

export function mountVisitorLog(root, { onLock, onUnauthorized = onLock, ownerVerified = false } = {}) {
    root.classList.add('visitor-dashboard');
    root.innerHTML = `
        <div class="visitor-log-sections" role="group" aria-label="Visitor log sections" data-log-sections hidden>
            <button type="button" data-log-visits aria-pressed="true">Analytics</button>
            <button type="button" data-log-messages aria-pressed="false">Messages</button>
        </div>
        <div data-analytics-panel></div>
        <section aria-label="Messages" data-inbox-panel hidden></section>
    `;
    const sections = root.querySelector('[data-log-sections]');
    const visitsButton = root.querySelector('[data-log-visits]');
    const messagesButton = root.querySelector('[data-log-messages]');
    const visitsPanel = root.querySelector('[data-analytics-panel]');
    const inboxPanel = root.querySelector('[data-inbox-panel]');
    let session;

    let analytics;
    const inbox = mountInbox(inboxPanel, () => {
        close();
        onUnauthorized?.();
    });

    function select(messages) {
        visitsButton.setAttribute('aria-pressed', String(!messages));
        messagesButton.setAttribute('aria-pressed', String(messages));
        visitsPanel.hidden = messages;
        inboxPanel.hidden = !messages;
        if (messages) inbox.open(session.password);
        else inbox.close();
    }

    function close() {
        session = null;
        sections.hidden = true;
        select(false);
        analytics?.close();
    }

    visitsButton.addEventListener('click', () => select(false));
    messagesButton.addEventListener('click', () => {
        if (session && inboxPanel.hidden) select(true);
    });

    return {
        async open(password) {
            close();
            const opened = session = { password };
            if (ownerVerified) sections.hidden = false;
            if (!analytics) {
                visitsPanel.textContent = 'Loading visitor analytics…';
                try {
                    const { mountVisitorAnalytics } = await import('./visitor-analytics.js?v=2');
                    if (session !== opened) return false;
                    analytics = mountVisitorAnalytics(visitsPanel, {
                        onLock: () => { close(); onLock?.(); },
                        onUnauthorized: () => { close(); onUnauthorized?.(); },
                    });
                } catch {
                    if (session === opened) visitsPanel.textContent = 'Could not load analytics. Try reopening the log.';
                    return false;
                }
            }
            const loaded = await analytics.open(password);
            if (session !== opened) return false;
            if (loaded) sections.hidden = false;
            return loaded;
        },
        close,
    };
}
