const account = 'cyrus_coulter';
const graph = 'https://graph.instagram.com/v27.0/';
const publicHeaders = { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600', 'X-Content-Type-Options': 'nosniff' };
let cached;
let pending;

export function normalizeInstagramPost(value) {
    if (typeof value !== 'string' || value.length > 500) return null;
    const match = /^https:\/\/(?:www\.)?instagram\.com\/(p|reel|tv)\/([\w-]{1,32})\/?(?:[?#].*)?$/i.exec(value.trim());
    return match ? 'https://www.instagram.com/' + match[1].toLowerCase() + '/' + match[2] + '/' : null;
}

function instagramImage(value) {
    try {
        const url = new URL(value);
        if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
            /(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/i.test(url.hostname)) return url;
    } catch {
        // A post can be available without a thumbnail.
    }
    return null;
}

async function graphRequest(path, token, fields, limit) {
    const url = new URL(path, graph);
    url.searchParams.set('fields', fields);
    url.searchParams.set('access_token', token);
    if (limit) url.searchParams.set('limit', limit);
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4000), cache: 'no-store' });
    if (!response.ok) throw new Error('Instagram is unavailable');
    return response.json();
}

async function readLatest(token) {
    const identity = await graphRequest('me', token, 'user_id,username');
    const { user_id: id, username } = identity.data?.[0] ?? identity;
    if (username?.toLowerCase() !== account || typeof id !== 'string' || !/^\d+$/.test(id)) {
        throw new Error('Instagram account differs from the configured account');
    }
    const { data } = await graphRequest(id + '/media', token, 'permalink,timestamp,caption,media_type,media_url,thumbnail_url', 20);
    const posts = (Array.isArray(data) ? data : []).map(post => ({
        url: normalizeInstagramPost(post.permalink),
        time: Date.parse(post.timestamp),
        caption: typeof post.caption === 'string' ? post.caption.slice(0, 220) : '',
        image: instagramImage(post.media_type === 'VIDEO' ? post.thumbnail_url : post.media_url),
    })).filter(post => post.url && Number.isFinite(post.time));
    return posts.sort((a, b) => b.time - a.time)[0] ?? null;
}

async function latest(token) {
    if (cached?.token === token && cached.until > Date.now()) return cached.post;
    if (pending?.token === token) return pending.result;
    const task = { token, result: readLatest(token) };
    pending = task;
    try {
        const post = await task.result;
        cached = { token, post, until: Date.now() + 300000 };
        return post;
    } finally {
        if (pending === task) pending = undefined;
    }
}

export async function GET(request) {
    const token = process.env.INSTAGRAM_ACCESS_TOKEN;
    const image = new URL(request.url).searchParams.has('image');
    if (!token) {
        return image ? new Response(null, { status: 404 }) : Response.json({ connected: false }, { headers: publicHeaders });
    }
    try {
        const post = await latest(token);
        if (!image) return Response.json({
            connected: true,
            post: post ? { url: post.url, caption: post.caption, image: post.image ? '/api/instagram?image=1' : null } : null,
        }, { headers: publicHeaders });
        if (!post?.image) return new Response(null, { status: 404 });
        const photo = await fetch(post.image, { redirect: 'error', signal: AbortSignal.timeout(5000) });
        const type = photo.headers.get('content-type');
        const maxBytes = 3 * 1024 * 1024;
        if (!photo.ok || !/^image\/(?:jpeg|png|webp|avif)$/i.test(type ?? '') ||
            Number(photo.headers.get('content-length')) > maxBytes) return new Response(null, { status: 404 });
        const bytes = await photo.arrayBuffer();
        if (bytes.byteLength > maxBytes) return new Response(null, { status: 404 });
        return new Response(bytes, { headers: { ...publicHeaders, 'Content-Type': type } });
    } catch {
        return image ? new Response(null, { status: 503 }) :
            Response.json({ connected: true, post: null }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
}
