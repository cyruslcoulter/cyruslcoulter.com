import * as THREE from 'three';
import { OfficeRenderer } from './engine/renderer.js';
import { Assets, disposeTree } from './engine/assets.js';
import { createMaterials, bindModelMaterials, applyBoxProjection } from './engine/materials.js';
import { FirstPersonController } from './engine/controls.js';
import { buildArchitecture } from './world/architecture.js';
import { LightingRig } from './world/lighting.js';
import { Exterior } from './world/exterior.js';
import { DisplaySystem } from './world/displays.js';
import { loadFurnishings } from './world/furnishings.js';
import { Environment } from './weather/environment.js';
import { Ambience } from './weather/audio.js';
import { City, CITY_LAYER } from './city/index.js';
import { OfficeUI } from './ui/overlay.js';
import { DISPLAY, ROOM, QUALITY, QUALITY_ORDER } from './config.js';

const PREFS_KEY = 'office-prefs';

function readPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; }
}
function writePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

/**
 * Boot the office into `root`. Returns a handle with dispose(). The module is only
 * ever imported by /office.html on desktop browsers, so nothing here loads elsewhere.
 */
export async function startOffice(root, { onLeave } = {}) {
    const ui = new OfficeUI(root);
    const params = new URLSearchParams(location.search);
    const prefs = readPrefs();
    const quality = QUALITY[params.get('quality')] ? params.get('quality') : prefs.quality || 'high';
    const canvas = document.createElement('canvas');
    canvas.className = 'o-canvas';
    root.prepend(canvas);

    let office;
    try {
        office = new OfficeRenderer(canvas, quality);
    } catch (err) {
        ui.fail('This browser could not start WebGL2. Try a current desktop Chrome, Edge or Firefox.');
        throw err;
    }
    const renderer = office.renderer;
    const scene = new THREE.Scene();
    scene.name = 'Office';
    const camera = new THREE.PerspectiveCamera(62, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.05, 160);
    // The city renders in its own depth range (see OfficeRenderer.setupPipeline).
    const cityCamera = new THREE.PerspectiveCamera(62, camera.aspect, 6, 40000);
    cityCamera.layers.set(CITY_LAYER);

    const assets = new Assets(renderer, (p) => ui.progress(0.1 + p * 0.7, 'Loading materials and furniture'));
    assets.setAnisotropy(office.quality.anisotropy);
    ui.progress(0.05, 'Loading materials');
    await assets.init();
    const m = createMaterials(assets);

    const hardware = await assets.model('hardware');
    bindModelMaterials(hardware, m);
    const arch = buildArchitecture(m, hardware);
    scene.add(arch.group);
    const lighting = new LightingRig(scene, arch.anchors, office.quality);
    const exterior = new Exterior(scene, lighting.sunDirection);
    exterior.group.traverse((o) => o.layers.set(CITY_LAYER));

    const displays = new DisplaySystem();
    const furnishings = await loadFurnishings(assets, m, scene, displays, arch.colliders, arch.anchors);
    ui.progress(0.82, 'Preparing displays');
    await displays.loadLandingBackground();
    // Light spill from the wall display, tinted by what it shows.
    const wall = displays.get('wall');
    if (wall) {
        const spill = new THREE.RectAreaLight(wall.averageColor(), wall.nits / 200 * 0.5, DISPLAY.activeWidth, DISPLAY.activeHeight);
        spill.position.set(DISPLAY.centreX, DISPLAY.centreY, ROOM.maxZ - 0.02);
        spill.lookAt(DISPLAY.centreX, DISPLAY.centreY, 0);
        lighting.addExternal('display', spill);
    }

    // Wait until every texture has arrived before capturing the probes.
    await Promise.race([assets.whenIdle(), new Promise((r) => setTimeout(r, 20000))]);

    // Interior reflections use the room box for parallax correction.
    {
        const mats = [];
        for (const root of [arch.group, furnishings.group]) root.traverse((o) => { if (o.isMesh) mats.push(...[o.material].flat()); });
        applyBoxProjection(mats, {
            min: new THREE.Vector3(ROOM.minX, 0, ROOM.minZ), max: new THREE.Vector3(ROOM.maxX, ROOM.height + 0.17, ROOM.maxZ),
            probe: new THREE.Vector3(0, 1.45, -0.2),
        });
    }

    // Phase 2: the metropolis, generated in the browser from a seeded plan.
    const city = new City();
    await city.build((p, label) => ui.progress(0.84 + p * 0.1, label));
    scene.add(city.group, city.nearGroup);
    ui.progress(0.95, 'Lighting the room');
    office.setupPipeline(scene, camera, cityCamera);
    office.resize();
    const audio = new Ambience(prefs.volume ?? .5);
    const environment = new Environment({ office,scene,camera,city,exterior,lighting,displays,
        glass:m.glass,audio,params,reduced:prefs.reduced ?? true });
    renderer.compile(scene, camera);
    renderer.compile(scene, cityCamera);

    const controls = new FirstPersonController(camera, canvas, arch.colliders);
    controls.sensitivity = 0.0021 * (prefs.sensitivity || 1);
    controls.on('interact', () => interact());

    // E: contextual interaction. Phase 1 registers no actions; interactive objects
    // (concealed door, display, computer) declare userData.interactive and later
    // phases add handlers here.
    const handlers = new Map();
    const raycaster = new THREE.Raycaster();
    raycaster.far = 2.2;
    function interact() {
        raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
        const hits = raycaster.intersectObjects([arch.group, furnishings.group], true);
        for (const h of hits) {
            let o = h.object;
            while (o && !o.userData?.interactive) o = o.parent;
            if (o) { handlers.get(o.userData.interactive)?.(o, h); return; }
            if (!h.object.material?.transparent) return;
        }
    }

    // --------------------------------------------------------- frame loop
    const clock = new THREE.Timer();
    let raf = 0, disposed = false, frames = 0, acc = 0, idle = 0;
    let measuring = { until: 0, samples: [] };
    const stats = params.has('stats');
    if (stats) ui.stats.hidden = false;
    const state = { fps: 0, frameMs: 0 };
    window.__office = {
        state, scene, camera, cityCamera, renderer, controls, lighting, displays, arch, city, environment,
        setTime: (name) => environment.setTime(name),
        dispose: () => dispose(),
        quality: () => office.qualityName,
        // Used by automated QA to render a specific viewpoint deterministically.
        renderNow: () => { controls.apply(0); environment.update(0); office.render(0.016); },
    };

    function frame() {
        raf = requestAnimationFrame(frame);
        clock.update();
        const delta = clock.getDelta();
        if (document.hidden) return;
        idle += delta;
        if (!controls.enabled && idle < .45 && state.rendered) return;
        const frameTime = idle;
        const dt = Math.min(.5,idle);
        idle = 0;
        state.rendered = true;
        controls.update(dt);
        city.update(dt);
        environment.update(controls.enabled ? dt : Math.min(dt,.45));
        audio.update(camera,environment.state,city.aircraft.planes,controls.enabled);
        office.render(dt);
        frames++;
        acc += frameTime;
        if (acc >= 0.5) {
            state.fps = frames / acc;
            state.frameMs = 1000 / state.fps;
            if (stats) {
                const i = renderer.info.render;
                ui.stats.textContent = `${state.fps.toFixed(0)} fps · ${i.calls} draws · ${(i.triangles / 1000).toFixed(0)}k tris · ${office.qualityName}`;
            }
            ui.setPerf(`${state.fps.toFixed(0)} fps at ${office.qualityName}`);
            frames = 0; acc = 0;
        }
        if (measuring.until && controls.enabled) {
            measuring.samples.push(frameTime);
            if (performance.now() > measuring.until) autoTune();
        }

    }

    // Adaptive quality: after entering, sample ~4 s of frames; if the median is
    // below 50 fps step down one tier (only when the visitor has not chosen one).
    function autoTune() {
        const s = measuring.samples.sort((a, b) => a - b);
        const median = s[Math.floor(s.length / 2)] || 0;
        measuring = { until: 0, samples: [] };
        if (prefs.quality || params.get('quality')) return;
        if (median > 1 / 50) {
            const i = QUALITY_ORDER.indexOf(office.qualityName);
            if (i > 0) {
                setQuality(QUALITY_ORDER[i - 1], false);
                measuring = { until: performance.now() + 4000, samples: [] };
            }
        }
    }

    function setQuality(name, remember = true) {
        if (!office.setQuality(name)) return;
        const q = office.quality;
        assets.setAnisotropy(q.anisotropy);
        lighting.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
        lighting.sun.shadow.map?.dispose();
        lighting.sun.shadow.map = null;
        lighting.sun.shadow.needsUpdate = true;
        environment.invalidate();
        ui.setQuality(name);
        if (remember) { prefs.quality = name; writePrefs(prefs); }
    }

    ui.bind({
        quality: office.qualityName,
        sensitivity: prefs.sensitivity || 1,
        onEnter: () => { controls.lock(); audio.start(); },
        onQuality: (q) => setQuality(q),
        onSensitivity: (v) => { controls.sensitivity = 0.0021 * v; prefs.sensitivity = v; writePrefs(prefs); },
        environment, volume: prefs.volume ?? .5,
        onVolume: (v) => { audio.setVolume(v); prefs.volume = v; writePrefs(prefs); },
        onReduced: (v) => { environment.change('reduced',v); prefs.reduced = v; writePrefs(prefs); },
    });
    let entered = false;
    controls.on('lockchange', (locked) => {
        if (locked) {
            ui.hideMenu();
            if (!entered) { entered = true; measuring = { until: performance.now() + 4500, samples: [] }; }
        } else { audio.pause(); ui.showMenu(false); }

    });

    const visibility = () => {
        if (document.hidden) audio.pause();
        else if (controls.enabled) audio.start();
    };
    document.addEventListener('visibilitychange',visibility);
    const onResize = () => office.resize();
    window.addEventListener('resize', onResize);
    ui.progress(1, 'Ready');
    ui.showMenu(true);
    frame();

    function dispose() {
        if (disposed) return;
        disposed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', onResize);
        controls.dispose();
        document.removeEventListener('visibilitychange',visibility);
        window.removeEventListener('pagehide',dispose);
        environment.dispose();
        city.dispose();
        lighting.dispose();
        exterior.dispose();
        displays.dispose();
        disposeTree(scene);
        assets.dispose();
        for (const p of office.composer?.passes || []) p.dispose?.();
        office.composer?.dispose();
        office.composer = null;
        // Report what is still resident before the context is released (QA).
        window.__officeReleased = { ...renderer.info.memory };
        office.dispose();
        // Detach menu listeners and their references to the simulation.
        ui.dispose();
        canvas.remove();
        delete window.__office;
        onLeave?.();
    }
    window.addEventListener('pagehide', dispose, { once: true });
    root.querySelector('[data-leave]').addEventListener('click', event => {
        // Explicit navigation also works when the anchor is detached on disposal.
        event.preventDefault();
        dispose();
        if (!onLeave) location.assign('/');
    });
    return { dispose, scene, camera, controls };
}
