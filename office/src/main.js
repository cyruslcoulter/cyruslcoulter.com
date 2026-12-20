import { Metrics } from './engine/metrics.js';
import { streamSuite } from './world/stream.js';
import { StudioLights } from './world/studio-lighting.js';
import * as THREE from 'three';
import { OfficeRenderer } from './engine/renderer.js';
import { Assets, disposeTree } from './engine/assets.js';
import { createMaterials, bindModelMaterials, applyBoxProjection } from './engine/materials.js';
import { FirstPersonController } from './engine/controls.js';
import { buildArchitecture } from './world/architecture.js';
import { Exterior } from './world/exterior.js';
import { DisplaySystem } from './world/displays.js';
import { loadFurnishings } from './world/furnishings.js';
import { Environment } from './weather/environment.js';
import { Ambience } from './weather/audio.js';
import { City, CITY_LAYER } from './city/index.js';
import { OfficeUI } from './ui/overlay.js';
import { DISPLAY, ROOM, QUALITY, QUALITY_ORDER } from './config.js';
import { Sfx } from './engine/sfx.js';
import { InteractionSystem } from './engine/interactions.js';
import { HiddenRoom, VESTIBULE } from './world/hidden-room.js';
import { addSunBlockers } from './world/sun-blockers.js';
import { ReflectionWatcher } from './world/reflections.js';
import { DecorKit, furnishOffice, OFFICE_DECOR } from './world/decor.js';
import { buildDeskButton } from './world/desk-button.js';
import { buildKeypad, updateKeypadLeds, KEYS } from './world/keypad.js';
import { ScreenMode } from './screens/screen-mode.js';
import { Computer } from './screens/computer.js';
import { WallHost } from './screens/wall.js';
import { GamesScreen } from './screens/games.js';
import { WebOverlay } from './screens/web-overlay.js';
import { readPrefs, writePrefs, saveSession, takeSession } from './state.js';
import { LightingRig } from './world/lighting.js';

/**
 * Boot the office into `root`. Returns a handle with dispose(). The module is only
 * ever imported by /office.html on desktop browsers, so nothing here loads elsewhere.
 */
export async function startOffice(root, { onLeave } = {}) {
    const ui = new OfficeUI(root);
    const params = new URLSearchParams(location.search);
    const prefs = readPrefs();
    const restored = takeSession();      // set only when a game sends the owner back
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
    // Kept deliberately low: it reads at night on the floor and desk, never as bloom.
    const wall = displays.get('wall');
    let spill = null;
    if (wall) {
        spill = new THREE.RectAreaLight(displays.averageColor(), 0, DISPLAY.activeWidth, DISPLAY.activeHeight);
        spill.position.set(DISPLAY.centreX, DISPLAY.centreY, ROOM.maxZ - 0.02);
        spill.lookAt(DISPLAY.centreX, DISPLAY.centreY, 0);
        lighting.addExternal('display', spill);
    }
    const tintSpill = () => spill?.color.copy(displays.averageColor());
    const offWallpaper = displays.wallpaper.onChange(tintSpill);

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
    const sfx = new Sfx(audio);
    // Phase 4: concealed door, vestibule and the lighting keypad.
    const hiddenRoom = new HiddenRoom({ m, arch, colliders: arch.colliders, lighting, sfx, tv: furnishings.tv, displays });
    // Solid wall mass and roof slab for the sun's shadow map (see sun-blockers.js).
    addSunBlockers(scene);
    scene.add(hiddenRoom.group);
    hiddenRoom.lights=lighting.studio=new StudioLights(lighting);
    const keypad = buildKeypad(m);
    scene.add(keypad);
    const environment = new Environment({ office,scene,camera,city,exterior,lighting,displays,
        glass:m.glass,audio,params,reduced:prefs.reduced ?? true });
    renderer.compile(scene, camera);
    renderer.compile(scene, cityCamera);

    const controls = new FirstPersonController(camera, canvas, arch.colliders);
    controls.sensitivity = 0.0021 * (prefs.sensitivity || 1);

    // ------------------------------------------------ Phase 4: interaction
    const screenMode = new ScreenMode({ camera, canvas, controls });
    const wallHost = new WallHost(displays);
    const lastLevel = new Map();
    const tintState = { target: 0 };
    const sync = (q, v, prop = 'value') => { const el = root.querySelector(q); if (el) el[prop] = v; };
    const zoneNames = [['cove', 'Perimeter cove'], ['spots', 'Recessed spots'], ['slats', 'Walnut slat ceiling'], ['desk', 'Desk lighting']];
    const os = {
        room:1, suite:hiddenRoom, environment, wallpaper: displays.wallpaper, wall: wallHost,
        wallpaperImage: () => displays.wallpaper.texture?.image,
        lighting: {
            zones: zoneNames,
            get: (id) => lighting.level(id),
            set: (id, v) => { lighting.setLevel(id, v); if (v > 0.01) lastLevel.set(id, v); },
            tint: () => tintState.target,
            setTint: (v) => { tintState.target = THREE.MathUtils.clamp(v, 0, 1); environment.invalidate(); },
            all: (v) => LightingRig.ZONES.forEach((z) => os.lighting.set(z, v)),
        },
        displays: {
            list: [['monitor-right', 'Primary monitor'], ['monitor-left', 'Second monitor'], ['wall', 'Wall display'], ['vestibule', 'Games screen']],
            get: (id) => displays.get(id),
            power: (id, on) => {
                displays.get(id)?.setPower(on);
                // Switching off the screen you are using ends the session at the desk.
                if (!on && screenMode.active?.mesh === displays.get(id)?.mesh) setTimeout(() => {if(screenMode.active?.mesh===displays.get(id)?.mesh)screenMode.exit(false);}, 350);
            },
        },
        weather: {
            setType: (v) => environment.transition('type', v),
            setHours: (h) => environment.transition('hours', h),
            randomize: () => environment.transition('random', Math.random() * 24),
            targetHours: () => environment.targetHours(),
        },
        audio: {
            volume: () => prefs.volume ?? .5,
            setVolume: (v) => { audio.setVolume(v); prefs.volume = v; writePrefs(prefs); sync('[data-volume]', v); },
        },
        graphics: {
            quality: () => office.qualityName,
            setQuality: (q) => setQuality(q),
            reduced: () => environment.reduced,
            setReduced: (v) => { environment.change('reduced', v); prefs.reduced = v; writePrefs(prefs); sync('[data-reduced]', v, 'checked'); },
            sensitivity: () => prefs.sensitivity || 1,
            setSensitivity: (v) => { controls.sensitivity = 0.0021 * v; prefs.sensitivity = v; writePrefs(prefs); sync('[data-sensitivity]', v); },
        },
        site: {
            openTab: () => window.open('/', '_blank', 'noopener'),
            exit: () => leave(),
        },
        system: {
            info: () => {
                const i = renderer.info.render;
                return [
                    ['Frame rate', `${state.fps.toFixed(0)} fps`], ['Quality', office.qualityName],
                    ['Draw calls', String(i.calls)], ['Triangles', `${(i.triangles / 1000).toFixed(0)}k`],
                    ['Viewport', `${canvas.width} × ${canvas.height}`], ['Graphics API', 'WebGL 2'],
                    ['Owner session', 'Active'], ['Build', 'Offices 1 + 2'],
                ];
            },
        },
    };

    // The workstation runs on the primary (right) monitor; the left one keeps the wallpaper.
    const computer = new Computer(os);
    const primary = displays.get('monitor-right');
    if (primary) { primary.app = 'computer'; primary.setSource(computer.texture, { fit: false }); }
    const offComputerWallpaper = displays.wallpaper.onChange(() => computer.screen.invalidate());

    const games = new GamesScreen({
        onLaunch: (game) => {
            saveSession(snapshot());
            leave(game.href, false);
        },
    });
    hiddenRoom.display?.setSource(games.texture, { fit: false });

    const deskButton = buildDeskButton();
    scene.add(deskButton.group);
    const interactions = new InteractionSystem(camera, [arch.group, furnishings.group, hiddenRoom.group, keypad, deskButton.group], ui);
    // Concealed door: opened from the office only by the black button on the desk.
    // From the far side the door panel itself still opens and closes it.
    const door = interactions.add({
        id: 'concealed-door', objects: [arch.concealedDoor], distance: 1.7,
        prompt: () => {
            const inside = controls.position.x < VESTIBULE.wallInner;
            if (!inside) return null;
            return hiddenRoom.isOpen ? 'Close door' : 'Open door';
        },
        action: () => hiddenRoom.operate(),
    });
    door.enabled = () => hiddenRoom.ready;
    interactions.add({
        id: 'desk-button', objects: [deskButton.group], distance: 1.4,
        prompt: () => 'Press',
        action: () => {
            deskButton.press();
            sfx.tick(deskButton.position, { freq: 2400, peak: 0.25, decay: 0.018 });
            hiddenRoom.operate();
        },
    });
    // Wall display: E browses the live website on it (turning it on if needed), Q is power.
    const web = new WebOverlay(root, { onEscape: () => screenMode.exit(false) });
    interactions.add({
        id: 'wall-display', objects: [furnishings.tv], distance: 3.4,
        prompt: () => (wall?.on ? 'Browse website' : 'Turn on display'),
        altPrompt: () => (wall?.on ? 'Turn off' : null),
        action: () => {
            if (!wall) return;
            if (!wall.on) { wall.setPower(true); return; }
            browseWall();
        },
        alt: () => wall?.toggle(),
    });
    // Both offices' wall displays browse the same way: the host shows the site's
    // loading tiles, then the live page lays over the panel once the camera arrives.
    function browseWall(display = wall, host = wallHost) {
        host.run('website');
        ui.setFocusMode(true);
        // Square-on to the panel, at a distance where it fills most of the view.
        screenMode.enter(display.mesh, null, { distance: 1.75 * DISPLAY.scale, fov: 44, overlay: web });
    }
    const monitorObjects = ['MonitorLeft', 'MonitorRight'].map((n) => furnishings.desk.getObjectByName(n)).filter(Boolean);
    interactions.add({
        id: 'computer', objects: monitorObjects, distance: 1.6,
        prompt: () => 'Use computer',
        action: () => useComputer(),
    });
    keypad.userData.buttons.forEach((button, i) => {
        const key = KEYS[i];
        const isTint = key.id === 'tint';
        const get = () => (isTint ? tintState.target : lighting.level(key.id));
        const set = (v) => (isTint ? os.lighting.setTint(v) : os.lighting.set(key.id, v));
        interactions.add({
            id: 'key:' + key.id, objects: [button, keypad.userData.leds[i]], distance: 1.4,
            prompt: () => {
                const v = get();
                if (isTint) return `${v > 0.01 ? 'Clear' : 'Tint'} glass${v > 0.01 ? ` · ${Math.round(v * 100)}%` : ''} · scroll to adjust`;
                return `Turn ${v > 0.01 ? 'off' : 'on'} ${key.name}${v > 0.01 ? ` · ${Math.round(v * 100)}%` : ''} · scroll to dim`;
            },
            action: () => {
                const on = get() > 0.01;
                sfx.relay(keypad.position, !on);
                set(on ? 0 : (lastLevel.get(key.id) ?? 1));
            },
            wheel: (dy) => {
                const v = THREE.MathUtils.clamp(get() - Math.sign(dy) * 0.1, 0, 1);
                set(Math.round(v * 10) / 10);
                sfx.tick(keypad.position, { freq: 4200, peak: 0.08, decay: 0.008 });
            },
        });
    });
    if (hiddenRoom.tv) interactions.add({
        id: 'games', objects: [hiddenRoom.tv], distance: 2.4,
        prompt: () => 'Play games',
        action: () => {
            hiddenRoom.display?.setPower(true);
            ui.setFocusMode(true);
            screenMode.enter(hiddenRoom.screenMesh, games.screen, { distance: .83, fov: 44 });
        },
    });

    // Up close the eye adapts to the screen in use, as it would at a real desk.
    function focusDisplays() {
        for (const d of displays.displays.values()) {
            const f = screenMode.using && screenMode.active.mesh === d.mesh ? 1 + 0.9 * screenMode.t : 1;
            if (Math.abs(d.focus - f) > 1e-3) { d.focus = f; d.apply(); }
        }
    }

    function useComputer() {
        if (!primary) return;
        primary.setPower(true);
        computer.screen.invalidate();
        ui.setFocusMode(true);
        screenMode.enter(primary.mesh, computer.screen, { distance: 0.6, fov: 40 });
    }
    screenMode.on('exit', (relocked) => {
        ui.setFocusMode(false);
        if (!relocked && !controls.enabled) { audio.pause(); ui.showMenu(false); }
    });
    const onKey = (e) => {
        if (!screenMode.using) return;
        if (e.code === 'Escape') screenMode.exit(false);
        // Only once fully arrived: the same E press that started using a screen also
        // reaches this listener, and must not immediately step back out.
        else if (e.code === 'KeyE' && !e.repeat && screenMode.ready) screenMode.exit(true);
    };
    document.addEventListener('keydown', onKey);
    controls.on('interact', () => interactions.activate());
    const onAlt = (e) => { if (e.code === 'KeyQ' && !e.repeat && controls.enabled && !screenMode.using) interactions.alternate(); };
    document.addEventListener('keydown', onAlt);
    const onWheel = (e) => { if (controls.enabled && !screenMode.using && interactions.wheel(e.deltaY)) e.preventDefault(); };
    document.addEventListener('wheel', onWheel, { passive: false });

    /** Everything restored when a game sends the owner back (sessionStorage only). */
    function snapshot() {
        const p = screenMode.using ? screenMode.from.pos : camera.position;
        const w = environment.model;
        return {
            player: { x: controls.position.x, z: controls.position.z, yaw: controls.yaw, pitch: controls.pitch, y: p.y },
            weather: { seed: w.seed, type: w.type, hours: environment.targetHours(), manual: w.manual },
            lights: Object.fromEntries(LightingRig.ZONES.map((z) => [z, lighting.level(z)])),
            tint: tintState.target, door: hiddenRoom.phase === 'open', studioDoor:hiddenRoom.second.isOpen,
            displays: Object.fromEntries([...displays.displays.values()].map((d) => [d.id, { power: d.power, brightness: d.brightness }])),
            wall: wallHost.mode, wall2:hiddenRoom.wall?.mode,
        };
    }
    function restore(s) {
        if (s.player) {
            Object.assign(controls.position, { x: s.player.x, z: s.player.z });
            controls.yaw = s.player.yaw;
            controls.pitch = s.player.pitch;
        }
        if (s.door) hiddenRoom.setOpen(true);
        if (s.studioDoor) hiddenRoom.second.setOpen(true);
        controls.resolve();
        controls.apply(0);
        if (s.weather) {
            const w = environment.model;
            w.reset(s.weather.seed, s.weather.type, s.weather.hours);
            w.manual = { ...(s.weather.manual || {}) };
            environment.update(0, true);
            environment.invalidate(true);
        }
        for (const [z, v] of Object.entries(s.lights || {})) lighting.setLevel(z, v, true);
        tintState.target = environment.tint = s.tint || 0;
        for (const [id, d] of Object.entries(s.displays || {})) {
            const disp = displays.get(id);
            if (!disp) continue;
            disp.setOwnerBrightness(d.brightness);
            disp.power = disp.level = d.power;
            disp.apply();
        }
        if (s.wall && s.wall !== 'wallpaper') wallHost.run(s.wall);
    }
    if (restored) restore(restored);

    // --------------------------------------------------------- frame loop
    const reflections = new ReflectionWatcher({ lighting, hiddenRoom, environment, displays });
    const clock = new THREE.Timer();
    let raf = 0, disposed = false, frames = 0, acc = 0, idle = 0;
    let measuring = { until: 0, samples: [] };
    const stats = params.has('stats');
    const metrics=stats?new Metrics(renderer):null;
    if (stats) ui.stats.hidden = false;
    const state = { fps: 0, frameMs: 0 };
    window.__office = {
        reflections, metrics,state, scene, camera, cityCamera, renderer, controls, lighting, displays, arch, city, environment,
        interactions, screenMode, hiddenRoom, computer, games, wallHost, os, keypad, ui,
        useComputer: () => useComputer(), deskButton, snapshot: () => snapshot(), browseWall: (...a) => browseWall(...a), web,
        setTime: (name) => environment.setTime(name),
        dispose: () => dispose(),
        quality: () => office.qualityName,
        // QA: render the city from any point (stops the live loop so the view holds).
        unfreeze: () => { state.qaFrozen = false; },
        renderFrom: (p, t) => {
            state.qaFrozen = true;
            camera.position.set(p[0], p[1], p[2]);
            hiddenRoom.update(0,camera.position);hiddenRoom.step?.(.016,camera.position);
            camera.lookAt(t[0], t[1], t[2]);
            camera.updateMatrixWorld();
            environment.update(0);
            office.render(0.016);
        },
        // Used by automated QA to render a specific viewpoint deterministically.
        renderNow: (dt = 0) => {
            if (screenMode.using) screenMode.update(dt); else controls.apply(0);
            lighting.update(dt || 10); displays.update(dt || 10); focusDisplays(); hiddenRoom.update(dt || 10, controls.position);
            environment.tint = tintState.target;
            computer.update(0, true); games.update(); wallHost.update(0);
            environment.update(dt); hiddenRoom.step?.(dt,controls.position); office.render(0.016);
        },
    };

    function frame() {
        raf = requestAnimationFrame(frame);
        clock.update();
        const delta = clock.getDelta();
        if (document.hidden || state.qaFrozen) return;
        idle += delta;
        // The pause screen keeps rendering at full rate: the room stays live behind it.
        const frameTime = idle;
        const dt = Math.min(.5,idle);
        idle = 0;
        state.rendered = true;
        if (screenMode.using) screenMode.update(dt);
        else controls.update(dt);
        city.update(dt);
        lighting.update(dt);
        environment.tint = THREE.MathUtils.damp(environment.tint, tintState.target, 1.6, dt);
        environment.update(dt);
        hiddenRoom.update(dt, controls.position);
        deskButton.update(dt);
        hiddenRoom.step?.(dt,controls.position);
        if(hiddenRoom.first.speed||hiddenRoom.second.speed)lighting.sun.shadow.needsUpdate=true;
        displays.update(dt);
        focusDisplays();
        reflections.update(dt);
        if (spill && wall) {
            const show = wall.texture ? wall.level * (0.25 + 0.75 * wall.brightness) * wall.gain : 0;
            spill.intensity = wall.nits / 200 * 0.5 * show;
        }
        updateKeypadLeds(keypad, (id) => (id === 'tint' ? tintState.target : lighting.level(id)));
        wallHost.update(dt);
        computer.update(dt, screenMode.using && screenMode.active?.screen === computer.screen);
        games.update();
        interactions.update(dt, controls.enabled && !screenMode.using);
        audio.update(camera,environment.state,city.aircraft.planes,controls.enabled);
        metrics?.begin(hiddenRoom,frameTime);
        office.render(dt);
        metrics?.end();
        frames++;
        acc += frameTime;
        if (acc >= 0.5) {
            state.fps = frames / acc;
            state.frameMs = 1000 / state.fps;
            if (stats) {
                const i = renderer.info.render;
                ui.stats.textContent = `${state.fps.toFixed(0)} fps · ${i.calls} draws · ${(i.triangles / 1000).toFixed(0)}k tris · ${metrics.label} · ${office.qualityName} · stream >33 ms ${hiddenRoom.stream?.over33??0} · door >33 ms ${metrics.opening.over33}`;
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
        onEnter: () => { enterFullscreen(); controls.lock(); audio.start(); },
        volume: prefs.volume ?? .5,
        onQuality: (q) => setQuality(q),
        onSensitivity: (v) => { controls.sensitivity = 0.0021 * v; prefs.sensitivity = v; writePrefs(prefs); computer.screen.invalidate(); },
        environment,
        onVolume: (v) => { audio.setVolume(v); prefs.volume = v; writePrefs(prefs); computer.screen.invalidate(); },
        onReduced: (v) => { environment.change('reduced',v); prefs.reduced = v; writePrefs(prefs); computer.screen.invalidate(); },
    });
    let entered = false, unlockedAt = 0;
    controls.on('lockchange', (locked) => {
        if (locked) {
            ui.hideMenu();
            ui.awaitClick(false);
            if (!entered) { entered = true; measuring = { until: performance.now() + 4500, samples: [] }; }
        } else if (!screenMode.using) { unlockedAt = performance.now(); audio.pause(); ui.showMenu(false); }
    });

    // Esc on the pause menu closes it again. Browsers only grant pointer lock to a
    // click (an Esc press does not count), so if the lock is refused the menu still
    // closes and the next click anywhere on the view resumes looking around.
    function resume() {
        ui.hideMenu();
        audio.start();
        controls.setSoft(true);
        controls.lock();
    }
    // Full screen with the Escape key captured (Keyboard Lock, Chromium): Esc then
    // reaches the page instead of the browser dropping the mouse lock, so the office
    // releases and re-takes the lock itself and Esc toggles pause cleanly.
    let escCaptured = false;
    function enterFullscreen() {
        if (prefs.fullscreen === false) return;
        const capture = () => navigator.keyboard?.lock?.(['Escape']).then(() => { escCaptured = true; }, () => {});
        if (document.fullscreenElement) { capture(); return; }
        document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(capture, () => {});
    }
    const onFullscreen = () => { if (!document.fullscreenElement) escCaptured = false; };
    document.addEventListener('fullscreenchange', onFullscreen);
    const fsBox = root.querySelector('[data-fullscreen]');
    fsBox.checked = prefs.fullscreen !== false;
    fsBox.addEventListener('change', () => {
        prefs.fullscreen = fsBox.checked;
        writePrefs(prefs);
        if (!fsBox.checked && document.fullscreenElement) { navigator.keyboard?.unlock?.(); document.exitFullscreen().catch(() => {}); }
    });

    const onPauseKey = (e) => {
        if (e.code !== 'Escape' || e.repeat || screenMode.using) return;
        if (controls.locked) {
            // Only reachable when Esc is captured: pause by releasing the lock ourselves.
            e.preventDefault();
            controls.unlock();
            return;
        }
        // Esc while walking without the lock pauses, as it does when locked.
        if (controls.soft && !controls.locked) {
            e.preventDefault();
            controls.setSoft(false);
            unlockedAt = performance.now();
            audio.pause();
            ui.showMenu(false);
            return;
        }
        if (controls.enabled || ui.menu.hidden || !ui.paused) return;
        // The Esc that released the pointer must not also close the menu it opened.
        if (performance.now() - unlockedAt < 350) return;
        e.preventDefault();
        resume();
    };
    document.addEventListener('keydown', onPauseKey);
    const onViewClick = () => {
        if (!controls.locked && !screenMode.using && ui.menu.hidden && ui.loading.hidden) { ui.awaitClick(false); controls.lock(); audio.start(); }
    };
    canvas.addEventListener('click', onViewClick);

    const visibility = () => {
        if (document.hidden) audio.pause();
        else if (controls.enabled) audio.start();
    };
    document.addEventListener('visibilitychange',visibility);
    const onResize = () => office.resize();
    window.addEventListener('resize', onResize);
    ui.progress(1, 'Ready');
    ui.showMenu(!restored);
    frame();
    assets.manager.onProgress=undefined;
    // Office 1's decor streams in after the room is shown; the shelves and plants
    // appear once compiled, then the probe is recaptured with them in it.
    const decor = new DecorKit(assets);
    const officeDecor = (async () => {
        const tick = () => new Promise((r) => requestAnimationFrame(r));
        await decor.load(OFFICE_DECOR, tick);
        const group = furnishOffice(decor, m, arch.colliders);
        const engine = new Set(Object.values(m)), own = new Set();
        group.traverse((o) => { if (o.isMesh && !engine.has(o.material)) own.add(o.material); });
        applyBoxProjection([...own], {
            min: new THREE.Vector3(ROOM.minX, 0, ROOM.minZ), max: new THREE.Vector3(ROOM.maxX, ROOM.height + 0.17, ROOM.maxZ),
            probe: new THREE.Vector3(0, 1.45, -0.2),
        });
        if (renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(group, camera, scene);
        scene.add(group);
        reflections.office = null;
        return group;
    })().catch((e) => console.warn('office: decor unavailable', e));
    if (window.__office) window.__office.decorReady = officeDecor;
    streamSuite({assets,renderer,scene,camera,hiddenRoom,interactions,m,office,environment,decor,colliders:arch.colliders,
        controls,lighting,furnishings,os,displays,ui,screenMode,sfx,browse:browseWall,restoreSuite(){
            if(!restored)return;
            for(const d of [...hiddenRoom.panels,hiddenRoom.wall.display]){
                const saved=restored.displays?.[d.id];
                if(saved){d.power=d.level=saved.power;d.setOwnerBrightness(saved.brightness);}
            }
            if(restored.wall2)hiddenRoom.wall.run(restored.wall2);
        }},()=>disposed);

    function dispose(notify = true) {
        if (disposed) return;
        disposed = true;
        metrics?.dispose();
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('keydown', onKey);
        document.removeEventListener('keydown', onAlt);
        document.removeEventListener('keydown', onPauseKey);
        document.removeEventListener('fullscreenchange', onFullscreen);
        if (escCaptured) navigator.keyboard?.unlock?.();
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        canvas.removeEventListener('click', onViewClick);
        web.dispose();
        document.removeEventListener('wheel', onWheel);
        offWallpaper();
        offComputerWallpaper();
        interactions.dispose();
        screenMode.dispose();
        computer.dispose();
        games.dispose();
        wallHost.dispose();
        hiddenRoom.dispose();
        deskButton.dispose();
        keypad.userData.textures.forEach((t) => t.dispose());
        keypad.userData.materials.forEach((mat) => mat.dispose());
        keypad.userData.geometries.forEach((g) => g.dispose());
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
        if (notify) onLeave?.();
    }
    window.addEventListener('pagehide', dispose, { once: true });
    function leave(href = '/', notify = true) {
        dispose(notify);
        if (!onLeave || !notify) location.assign(href);
    }
    root.querySelector('[data-leave]').addEventListener('click', event => {
        // Explicit navigation also works when the anchor is detached on disposal.
        event.preventDefault();
        leave();
    });
    return { dispose, scene, camera, controls };
}
