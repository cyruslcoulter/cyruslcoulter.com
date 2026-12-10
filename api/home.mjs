import { readFile } from 'node:fs/promises';
import { loadLayout } from './layout.mjs';
import { defaultSearchAppearance, normalizeSearchAppearance } from '../lib/search-appearance.mjs';

const template = readFile(new URL('../index.html', import.meta.url), 'utf8');
const maxLayoutSnapshotBytes = 16 * 1024;

function escapeHtml(text) {
    return text.replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
}

export async function GET() {
    const layout = await loadLayout().catch(() => null);
    const { title, description } = normalizeSearchAppearance(layout?.searchAppearance) ?? defaultSearchAppearance;
    let html = (await template)
        .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`)
        .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${escapeHtml(description)}">`);

    if (layout) {
        // Reuse the public layout on startup without turning a large photo library into inline HTML.
        const json = JSON.stringify(layout).replaceAll('<', '\\u003c');
        if (Buffer.byteLength(json) <= maxLayoutSnapshotBytes) {
            html = html.replace('<!-- Layout snapshot -->', () =>
                `<script id="layoutSnapshot" type="application/json">${json}</script>`
            );
        }
    }

    return new Response(html, {
        status: layout ? 200 : 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
}

export async function HEAD() {
    const { status, headers } = await GET();
    return new Response(null, { status, headers });
}
