const pageColor = [10, 10, 10];
const white = [255, 255, 255];
const glassEdgeColor = [185, 219, 255];
const contrastTarget = 4.5;
const textPoints = [[.15, .3], [.85, .3], [.5, .5], [.15, .7], [.85, .7]];

function photoTint(data) {
    let weightSum = 0;
    const channels = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
        const high = Math.max(data[i], data[i + 1], data[i + 2]);
        const low = Math.min(data[i], data[i + 1], data[i + 2]);
        if (high < 24 || data[i + 3] < 32) continue;
        const weight = (high - low + 12) * data[i + 3];
        weightSum += weight;
        for (let channel = 0; channel < 3; channel++) {
            channels[channel] += data[i + channel] * weight;
        }
    }
    if (!weightSum) return null;
    const average = channels.map(value => value / weightSum);
    const scale = Math.min(1, 85 / Math.max(...average));
    return average.map(value => Math.round(value * scale));
}

export function sampleBackground(image) {
    const scale = Math.min(1, 160 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    const width = canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    return { data, width, height, aspect: image.naturalWidth / image.naturalHeight, tint: photoTint(data) };
}

function mix(background, foreground, opacity) {
    return background.map((channel, index) => channel * (1 - opacity) + foreground[index] * opacity);
}

function weightedChannels(channels) {
    return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
}

function luminance(rgb) {
    return weightedChannels(rgb.map(channel => {
        const srgb = channel / 255;
        return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4;
    }));
}

function contrast(first, second) {
    return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
}

function colorLuminance(hex) {
    const value = Number.parseInt(hex.slice(1), 16);
    return luminance([value >> 16 & 255, value >> 8 & 255, value & 255]);
}

function wallpaperSampler({ photo, dimming, blur, glass }, width, height) {
    if (!photo) return () => pageColor;

    // Match the centered, viewport-fixed cover image on the dashboard.
    const drawnWidth = Math.max(width, height * photo.aspect);
    const drawnHeight = drawnWidth / photo.aspect;
    const left = (width - drawnWidth) / 2;
    const top = (height - drawnHeight) / 2;
    const offsets = blur ? [[0, 0], [blur, 0], [-blur, 0], [0, blur], [0, -blur]] : [[0, 0]];

    return (x, y) => {
        const channels = [0, 0, 0];
        for (const [dx, dy] of offsets) {
            const column = Math.max(0, Math.min(photo.width - 1, Math.floor((x + dx - left) * photo.width / drawnWidth)));
            const row = Math.max(0, Math.min(photo.height - 1, Math.floor((y + dy - top) * photo.height / drawnHeight)));
            const index = 4 * (row * photo.width + column);
            const opacity = photo.data[index + 3] / 255 * (1 - dimming);
            for (let channel = 0; channel < 3; channel++) {
                channels[channel] += pageColor[channel] * (1 - opacity) + photo.data[index + channel] * opacity;
            }
        }
        const color = channels.map(value => value / offsets.length);
        if (!glass) return color;
        const gray = weightedChannels(color);
        return color.map(value => Math.max(0, Math.min(255, gray + (value - gray) * 1.45)));
    };
}

function tileSampler(tile, state, sampleWallpaper) {
    const angle = 145 * Math.PI / 180;
    const xDirection = Math.sin(angle);
    const yDirection = -Math.cos(angle);
    const gradientLength = tile.width * xDirection + tile.height * yDirection;
    const centerX = tile.left + tile.width / 2;
    const centerY = tile.top + tile.height / 2;

    return (x, y) => {
        const fill = state.opacity === 1 ? state.tint : mix(sampleWallpaper(x, y), state.tint, state.opacity);
        if (!state.shine) return luminance(fill);
        const position = .5 + ((x - centerX) * xDirection + (y - centerY) * yDirection) / gradientLength;
        if (position < .42) return luminance(mix(fill, white, state.shine * .28 * (1 - position / .42)));
        if (position > .62) return luminance(mix(fill, glassEdgeColor, state.shine * .13 * (position - .62) / .38));
        return luminance(fill);
    };
}

function textBackgrounds(range, element, tile, width, height, sampleTile) {
    const bounds = element.getBoundingClientRect();
    range.selectNodeContents(element);
    const backgrounds = [];
    for (const rect of range.getClientRects()) {
        const left = Math.max(0, tile.left, bounds.left, rect.left);
        const right = Math.min(width, tile.right, bounds.right, rect.right);
        const top = Math.max(0, tile.top, bounds.top, rect.top);
        const bottom = Math.min(height, tile.bottom, bounds.bottom, rect.bottom);
        if (left >= right || top >= bottom) continue;
        for (const [x, y] of textPoints) {
            backgrounds.push(sampleTile(left + x * (right - left), top + y * (bottom - top)));
        }
    }
    return backgrounds;
}

function chooseTextStyle(preferred, fallback, backgrounds) {
    const customColor = typeof preferred === 'string' && /^#[a-f0-9]{6}$/i.test(preferred) ? preferred : '';
    const original = colorLuminance(customColor || fallback);
    if (backgrounds.every(level => contrast(original, level) >= contrastTarget)) {
        return { color: customColor, shadow: '' };
    }

    let lightest = 0;
    let darkest = 1;
    for (const level of backgrounds) {
        lightest = Math.max(lightest, level);
        darkest = Math.min(darkest, level);
    }
    const light = contrast(1, lightest);
    const dark = contrast(0, darkest);
    const lighter = light >= dark;
    const edge = lighter ? '#000' : '#fff';
    return {
        color: lighter ? '#fff' : '#000',
        shadow: Math.max(light, dark) < contrastTarget ? `0 0 2px ${edge}, 0 1px 3px ${edge}` : '',
    };
}

export function createTileContrastRenderer(grid, cards, titleColors) {
    const range = document.createRange();
    const privacy = document.getElementById('privacyLink');
    let backdrop;
    let state;
    let frame = null;

    function textElements(tile, card) {
        const style = tile.textStyle ?? {};
        const title = card.querySelector('h2');
        const body = card.querySelector('p');
        return [
            [title, style.titleColor, titleColors[tile.color] || '#a1a1aa'],
            [body, style.bodyColor, '#a1a1aa'],
            ...[...title.querySelectorAll('a'), ...body.querySelectorAll('a')]
                .map(link => [link, style.linkColor, '#93c5fd']),
        ];
    }

    function render() {
        frame = null;
        const { clientWidth: width, clientHeight: height } = document.documentElement;
        if (privacy && backdrop) {
            const bounds = privacy.getBoundingClientRect();
            if (bounds.bottom > 0 && bounds.top < height) {
                // Sample the bare wallpaper, independent of tile tint, blur and contrast settings.
                const sample = wallpaperSampler(backdrop, width, height);
                const levels = textBackgrounds(range, privacy, bounds, width, height,
                    (x, y) => luminance(sample(x, y)));
                const { color, shadow } = chooseTextStyle('#b4b4bb', '#ffffff', levels);
                privacy.style.setProperty('--privacy-ink', color);
                privacy.toggleAttribute('data-mixed', Boolean(shadow));
                privacy.style.textShadow = shadow;
            }
        }
        if (!state) return;
        const sampleWallpaper = wallpaperSampler(state, width, height);
        const changes = [];
        for (const [tile, card] of cards) {
            const bounds = card.getBoundingClientRect();
            if (bounds.right <= 0 || bounds.bottom <= 0 || bounds.left >= width || bounds.top >= height) continue;
            const sampleTile = tileSampler(bounds, state, sampleWallpaper);
            for (const [element, preferred, fallback] of textElements(tile, card)) {
                const backgrounds = textBackgrounds(range, element, bounds, width, height, sampleTile);
                changes.push([element, chooseTextStyle(preferred, fallback, backgrounds)]);
            }
        }
        for (const [element, { color, shadow }] of changes) {
            element.style.color = color;
            element.style.textShadow = shadow || (element.localName === 'a' ? 'none' : '');
        }
    }

    function schedule() {
        if ((state || backdrop) && frame === null) frame = requestAnimationFrame(render);
    }

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    grid.addEventListener('input', schedule);
    document.fonts.addEventListener('loadingdone', schedule);
    return (material, immediate = false, background) => {
        backdrop = background;
        if (!material && state) {
            if (frame !== null) cancelAnimationFrame(frame);
            frame = null;
            for (const [tile, card] of cards) {
                for (const [element, color] of textElements(tile, card)) {
                    element.style.color = color ?? '';
                    element.style.textShadow = '';
                }
            }
        }
        state = material;
        if ((state || backdrop) && immediate) {
            if (frame !== null) cancelAnimationFrame(frame);
            render();
            return;
        }
        schedule();
    };
}
