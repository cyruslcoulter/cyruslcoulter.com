import { CanvasScreen, THEME, wrapLines } from './canvas-ui.js';

/**
 * The wall display as an application host.
 *
 * An app is a plain object registered with `host.register(app)`:
 *   { id, name, create(host) -> { texture, update?(dt) -> void, dispose() } }
 * The host shows one app at a time on the 98-inch panel; "wallpaper" is the built-in
 * default (the site background via DisplaySystem). New content types (photography,
 * media, visualisations, games) are added by registering apps — no changes to the
 * room, the display or the host are needed.
 */
export class WallHost {
    constructor(displays, id = 'wall') {
        this.displays = displays;
        this.id = id;
        this.apps = new Map();
        this.active = null;      // { id, instance }
        this.register({ id: 'wallpaper', name: 'Wallpaper', create: () => null });
        this.register(websiteApp(displays));
    }

    get display() { return this.displays.get(this.id); }
    get mode() { return this.active?.id ?? 'wallpaper'; }

    register(app) { this.apps.set(app.id, app); }

    run(id) {
        if (id === this.mode) return;
        this.active?.instance?.dispose?.();
        this.active = null;
        const app = this.apps.get(id);
        if (!app || id === 'wallpaper') { this.displays.showWallpaper(this.id); return; }
        const instance = app.create(this);
        this.active = { id, instance };
        const d = this.display;
        d.app = id;
        d.setSource(instance.texture, { gain: 1, fit: false });
        d.setPower(true);
        d.emit();
    }

    /** Return to the default wallpaper. */
    reset() { this.run('wallpaper'); }

    update(dt) { this.active?.instance?.update?.(dt); }

    dispose() { this.active?.instance?.dispose?.(); this.active = null; }
}

import { measureSite, layoutSignature } from './site-geometry.js';

// Desktop layout width the live overlay uses too (WebOverlay), so the picture on the
// wall and the live page line up tile for tile.
export const SITE_WIDTH = 1600;

/**
 * The idle picture of the website on the wall (the live, clickable page takes over
 * while browsing; see WebOverlay). It shows the homepage's own loading state: the
 * placeholder tiles the site draws while it loads, at exactly the positions and sizes
 * of the real tiles. Those are measured from the real page laid out at desktop width,
 * and measured again whenever the published layout changes (tiles added, removed,
 * resized or moved), so the wall always matches the site.
 */
function websiteApp(displays) {
    let geometry = null, signature = null, measuring = null;
    return {
        id: 'website',
        name: 'Website',
        get geometry() { return geometry; },
        create(host) {
            if(host.id==='wall-2')return publishedSite(displays.wallpaper);
            const screen = new CanvasScreen(2560, 1440, (ui) => drawSkeleton(ui, displays.wallpaper, geometry));
            const remeasure = (layout = displays.wallpaper.layout) => {
                const sig = layoutSignature(layout);
                if (sig === signature || measuring) return;
                measuring = measureSite(SITE_WIDTH, SITE_WIDTH * 9 / 16)
                    .then((g) => { geometry = g; signature = sig; screen.invalidate(); })
                    .catch(() => { /* keep the last good geometry; retried on the next layout poll */ })
                    .finally(() => { measuring = null; });
            };
            const off = displays.wallpaper.onChange(() => screen.invalidate());
            displays.wallpaper.emitLayout = (layout) => remeasure(layout);
            remeasure();
            screen.render();
            return {
                texture: screen.texture,
                update() { screen.render(); },
                dispose() { off(); displays.wallpaper.emitLayout = null; screen.dispose(); },
            };
        },
    };
}

/** The site's loading cards: #161616 fill, #262626 hairline, 1.5rem radius, two bars. */
function drawSkeleton(ui, wallpaper, geometry) {
    const { w, h } = ui;
    const g = ui.ctx;
    const img = wallpaper.texture?.image;
    ui.rect(0, 0, w, h, '#0a0a0a');
    if (img?.width > 16) ui.cover(img, 0, 0, w, h, wallpaper.dimming);
    if (!geometry) return;
    const k = w / geometry.width;           // CSS px -> canvas px
    const rem = 16 * k;
    for (const t of geometry.tiles) {
        const x = t.x * k, y = t.y * k, tw = t.w * k, th = t.h * k;
        if (y > h || x > w || y + th < 0) continue;
        g.beginPath();
        g.roundRect(x + 0.5 * k, y + 0.5 * k, tw - k, th - k, Math.min(t.radius * k, th / 2));
        g.fillStyle = '#161616';
        g.fill();
        g.lineWidth = k;
        g.strokeStyle = '#262626';
        g.stroke();
        // Title bar and the line under it (the ::after bar and its box-shadow).
        const bw = tw * 0.42, bh = 0.65 * rem, bx = x + 1.5 * rem, by = y + 1.65 * rem;
        ui.rect(bx, by + 1.1 * rem, bw, bh, '#202020', bh / 2);
        ui.rect(bx, by, bw, bh, '#292929', bh / 2);
    }
}

// A passive version for in-world reading. Never execute site markup or
// embed a second copy of the authenticated editor in an office display.
function publishedSite(wallpaper) {
    let offset=0;
    const screen=new CanvasScreen(2048,1152,ui=>{
        const {appearance={},tiles=[]}=wallpaper.layout||{};
        ui.cover(wallpaper.texture?.image,0,0,ui.w,ui.h,.48);
        ui.text(appearance.title||'Cyrus L Coulter',100,133,{size:70,weight:600});
        ui.text(appearance.subtitle||'',102,205,{size:36});
        const visible=tiles.filter(t=>!t.hidden);
        const max=Math.max(0,Math.ceil(visible.length/3)-3);
        offset=Math.min(offset,max);
        visible.slice(offset*3,offset*3+9).forEach((t,i)=>{
            const x=100+(i%3)*625,y=259+Math.floor(i/3)*270;
            ui.rect(x,y,598,246,'rgba(14,16,21,.86)',22,THEME.line);
            ui.text(String(t.title||t.label||''),x+34,y+65,{size:34,weight:600,maxWidth:530});
            ui.font(26,400);
            wrapLines(ui.ctx,String(t.body||t.text||t.content||''),526).slice(0,4).forEach((line,j)=>
                ui.text(line,x+34,y+116+j*33,{size:26,color:THEME.dim,maxWidth:526}));
        });
        if(max){
            ui.text('Scroll to read more',104,1115,{size:24});
            ui.region('page',0,0,ui.w,ui.h,{onWheel:d=>{offset=Math.max(0,Math.min(max,offset+Math.sign(d)));screen.invalidate();}});
        }
    });
    const off=wallpaper.onChange(()=>screen.invalidate());
    screen.render();
    return {screen,texture:screen.texture,update:()=>screen.render(),dispose(){off();screen.dispose();}};
}
