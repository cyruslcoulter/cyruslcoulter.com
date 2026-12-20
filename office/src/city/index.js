import { coverAtOffice } from '../weather/clouds.js';
import * as THREE from 'three';
import { buildPlan, STREET_Y, NEAR_RADIUS, MID_RADIUS, VIEW_RADIUS, hash2 } from './plan.js';
import { CityWriter, shapePoly } from './geometry.js';
import { BuildingGenerator } from './buildings.js';
import { GroundWriter, buildGround, buildWater } from './ground.js';
import { buildMovers, Aircraft } from './traffic.js';
import {
    createCityUniforms, facadeMaterial, detailMaterial, groundMaterial, waterMaterial, treeMaterial, pointLightsMaterial,
} from './materials.js';
import { loadDetail } from './detail.js';

export const CITY_LAYER = 1;
const G = STREET_Y;
const SECTORS = 16;
const sectorOf = (x, z) => Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * SECTORS) % SECTORS;
const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

/**
 * Calder, the Phase 2 metropolis. Built in the browser from a seeded plan:
 *   tiers  near (< 950 m: facade fins, balconies, rooftop plant), mid (< 3.2 km), far.
 *   sectors 16 azimuth wedges x 3 tiers per material -> frustum-culled draw calls.
 * Because the viewer never leaves the 5 x 5 m office, tiers are assigned once from
 * distance to the office: there are no runtime LOD swaps, so nothing ever pops.
 */
export class City {
    constructor() {
        this.group = new THREE.Group();
        this.group.name = 'City';
        this.uniforms = createCityUniforms();
        this.nearGroup = new THREE.Group();   // own tower close to the windows (interior pass)
        this.nearGroup.name = 'OwnTowerNear';
        this.stats = {};
        this.disposables = [];
    }

    async build(onProgress = () => {}) {
        const t0 = performance.now();
        const u = this.uniforms;
        // Scanned surface detail downloads while the city is generated (never throws).
        const detailReady = loadDetail(u);
        const plan = buildPlan();
        this.plan = plan;
        onProgress(0.1, 'Planning streets');
        await yieldFrame();

        const writer = new CityWriter(sectorOf);
        const out = { aviation: [], trees: [], roofGardens: [], cranes: [], lobbies: [], crowns: [], lights: [] };
        const gen = new BuildingGenerator(writer, out);
        gen.landmarks();
        plan.blocks.sort((a, b) => a.dist - b.dist);
        for (let i = 0; i < plan.blocks.length; i++) {
            gen.block(plan.blocks[i]);
            if (i % 800 === 0) { onProgress(0.1 + 0.45 * i / plan.blocks.length, 'Raising the skyline'); await yieldFrame(); }
        }
        const nearWriter = new CityWriter(() => 0);
        nearWriter.begin(0, 0, 0, 'facade');
        writer.begin(0, -20, -10, 'facade');
        gen.ownTower(nearWriter, writer);
        this.cranes(out.cranes, writer);
        this.stats.buildings = gen.count;

        onProgress(0.6, 'Laying streets and parks');
        await yieldFrame();
        const gw = new GroundWriter(sectorOf);
        buildGround(plan, gw, writer, out);
        for (const [x, y, z, poly] of out.roofGardens) {
            if (Math.hypot(x, z) > MID_RADIUS) continue;
            for (let k = 0; k < 5; k++) {
                const p = poly[k % poly.length];
                const tx = x + (p[0] - x) * 0.6 * hash2(k, 1, x | 0), tz = z + (p[1] - z) * 0.6 * hash2(k, 2, z | 0);
                out.trees.push([tx, y, tz, 0.6, 0.05, 0.09, 0.035]);
            }
        }

        // Materials (environment maps are attached once the probes exist).
        this.materials = {
            facade: facadeMaterial(u, null), detail: detailMaterial(u, null), ground: groundMaterial(u),
            water: waterMaterial(u, null), trees: treeMaterial(u), points: pointLightsMaterial(u),
        };
        this.materials.ground.side = THREE.DoubleSide;
        this.materials.detail.side = THREE.DoubleSide;

        onProgress(0.7, 'Assembling the city');
        await yieldFrame();
        let tris = 0;
        const toHalf = (f32) => { const h = new Uint16Array(f32.length); for (let i = 0; i < f32.length; i++) h[i] = THREE.DataUtils.toHalfFloat(f32[i]); return h; };
        const bucketGeometry = (b) => {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(b.pos.view().slice(), 3));
            geo.setAttribute('aC', new THREE.BufferAttribute(b.c.view().slice(), 4, true));
            if (b.withFacade) {
                geo.setAttribute('aF', new THREE.BufferAttribute(b.f.view().slice(), 4));
                geo.setAttribute('aP', new THREE.Float16BufferAttribute(toHalf(b.p.view()), 4));
            }
            geo.setIndex(new THREE.BufferAttribute(b.idx.view().slice(), 1));
            geo.computeBoundingSphere();
            releaseAfterUpload(geo);
            return geo;
        };
        let bytes = 0;
        for (const [key, b] of writer.buckets) {
            if (!b.count) continue;
            const [tier, sector, matName] = key.split(':');
            const geo = bucketGeometry(b);
            const mesh = new THREE.Mesh(geo, this.materials[matName]);
            mesh.name = `city:${matName}:t${tier}:s${sector}`;
            mesh.matrixAutoUpdate = false;
            this.group.add(mesh);
            tris += b.triangles;
            for (const a of Object.values(geo.attributes)) bytes += a.array.byteLength;
            bytes += geo.index.array.byteLength;
        }
        writer.buckets.clear();
        for (const [key, b] of gw.buckets) {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
            geo.setAttribute('aG', new THREE.Float32BufferAttribute(b.g, 4));
            geo.computeBoundingSphere();
            releaseAfterUpload(geo);
            const mesh = new THREE.Mesh(geo, this.materials.ground);
            mesh.name = 'city:ground:' + key;
            mesh.matrixAutoUpdate = false;
            this.group.add(mesh);
            tris += b.pos.length / 9;
            bytes += b.pos.length * 4 + b.g.length * 4;
        }
        gw.buckets.clear();
        // Own tower near the office: drawn in the interior pass (fine depth range).
        {
            const b = nearWriter.buckets.values().next().value;
            const geo = bucketGeometry(b);
            const mesh = new THREE.Mesh(geo, this.materials.facade);
            mesh.name = 'OwnTowerFacade';
            this.nearGroup.add(mesh);
        }

        // Water.
        {
            const geo = new THREE.BufferGeometry();
            const pos = buildWater();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            const nrm = new Float32Array(pos.length);
            for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
            geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
            geo.computeBoundingSphere();
            const water = new THREE.Mesh(geo, this.materials.water);
            water.name = 'city:water';
            this.water = water;
            this.group.add(water);
        }

        // Trees.
        onProgress(0.8, 'Planting trees');
        await yieldFrame();
        {
            const crown = new THREE.IcosahedronGeometry(1, 0);
            const p = crown.attributes.position;
            for (let i = 0; i < p.count; i++) {
                const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
                const n = 1 + 0.18 * Math.sin(x * 5.1 + z * 3.7) * Math.cos(y * 4.3);
                p.setXYZ(i, x * 3.2 * n, y * 3.6 * n + 6.2, z * 3.2 * n);
            }
            crown.computeVertexNormals();
            const trunk = new THREE.CylinderGeometry(0.22, 0.3, 4, 5, 1, true);
            trunk.translate(0, 2, 0);
            const geo = mergeSimple([crown, trunk]);
            crown.dispose(); trunk.dispose();
            const trees = out.trees.slice(0, 60000);
            const mesh = new THREE.InstancedMesh(geo, this.materials.trees, trees.length);
            const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
            trees.forEach(([x, y, z, s, r, g, b], i) => {
                q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash2(x | 0, z | 0) * 6.28);
                m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * (0.85 + 0.3 * hash2(z | 0, x | 0)), s));
                mesh.setMatrixAt(i, m4);
                mesh.setColorAt(i, c.setRGB(r, g, b));
            });
            mesh.computeBoundingSphere();
            mesh.name = 'city:trees';
            this.group.add(mesh);
            this.stats.trees = trees.length;
            tris += trees.length * geo.index.count / 3;
        }

        // Movers: traffic, trains, boats.
        onProgress(0.86, 'Starting traffic');
        await yieldFrame();
        this.movers = buildMovers(plan, u);
        this.group.add(this.movers);
        this.stats.vehicles = this.movers.userData.count;

        // Point lights: street lights, signals, aviation obstruction lights.
        {
            const L = out.lights.filter((l) => Math.hypot(l[0], l[2]) < VIEW_RADIUS);
            for (const [x, y, z, slow] of out.aviation) L.push([x, y, z, slow ? 1 : 0, hash2(x | 0, z | 0), 1.1, 1, 0.08, 0.04, 1]);
            for (const c of out.cranes) L.push([c.x, c.top + 1, c.z, 1, 0.3, 1.0, 1, 0.08, 0.04, 1]);
            const pos = new Float32Array(L.length * 3), col = new Float32Array(L.length * 3), mode = new Float32Array(L.length * 4);
            L.forEach((l, i) => { pos.set(l.slice(0, 3), i * 3); mode.set([l[3], l[4], l[5], l[9]], i * 4); col.set(l.slice(6, 9), i * 3); });
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
            geo.setAttribute('aMode', new THREE.BufferAttribute(mode, 4));
            geo.computeBoundingSphere();
            const points = new THREE.Points(geo, this.materials.points);
            points.name = 'city:lights';
            points.frustumCulled = false;
            this.points = points;
            this.group.add(points);
            this.stats.pointLights = L.length;
        }
        this.aircraft = new Aircraft(u, this.materials.points);
        this.group.add(this.aircraft.group);

        this.group.traverse((o) => o.layers.set(CITY_LAYER));
        this.stats.triangles = Math.round(tris);
        this.stats.geometryMB = +(bytes / 1e6).toFixed(1);
        this.stats.meshes = this.group.children.length;
        this.stats.detailTextures = await detailReady;
        this.stats.buildMs = Math.round(performance.now() - t0);
        onProgress(1, 'City ready');
        return this;
    }

    cranes(list, w) {
        for (const c of list) {
            const tier = Math.hypot(c.x, c.z) < NEAR_RADIUS ? 0 : 1;
            w.begin(tier, c.x, c.z, 'detail').set({ color: [0.78, 0.6, 0.08], refl: 0.3 });
            w.box(c.x, c.z, 1.1, 1.1, c.base, c.top);
            const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
            w.box(c.x + cs * 22, c.z + sn * 22, 30, 0.8, c.top, c.top + 2.2, c.yaw);
            w.box(c.x - cs * 9, c.z - sn * 9, 8, 1.1, c.top, c.top + 1.6, c.yaw);
            w.set({ color: [0.3, 0.3, 0.3] });
            w.box(c.x - cs * 15, c.z - sn * 15, 2, 1.6, c.top - 2.5, c.top, c.yaw);
            w.set({ color: [0.85, 0.85, 0.82] });
            w.box(c.x + cs * 2, c.z + sn * 2, 1.2, 1.2, c.top - 3, c.top, c.yaw);
            w.box(c.x, c.z, 0.5, 0.5, c.top + 2.2, c.top + 9);
            void shapePoly;
        }
    }

    /** Bake the sun's shadow over the city once (re-bake when the sun moves far). */
    bakeShadows(renderer, sunDir, size = 4096) {
        const extent = 3400;
        if (!this.shadowTarget) {
            this.shadowTarget = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
            this.shadowTarget.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
            this.shadowTarget.texture.generateMipmaps = false;
        }
        const cam = new THREE.OrthographicCamera(-extent, extent, extent, -extent, 10, 12000);
        const centre = new THREE.Vector3(700, G, -900);
        cam.position.copy(centre).addScaledVector(sunDir, 5500);
        cam.lookAt(centre);
        cam.updateMatrixWorld();
        cam.layers.set(CITY_LAYER);
        const hidden = [this.movers, this.points, this.aircraft.group, this.water];
        hidden.forEach((o) => { o.visible = false; });
        const scene = new THREE.Scene();
        const parent = this.group.parent;
        scene.add(this.group);
        scene.add(this.nearGroup.clone());
        scene.overrideMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
        const prevTarget = renderer.getRenderTarget();
        renderer.setRenderTarget(this.shadowTarget);
        renderer.clear();
        renderer.render(scene, cam);
        renderer.setRenderTarget(prevTarget);
        scene.overrideMaterial.dispose();
        parent?.add(this.group);
        hidden.forEach((o) => { o.visible = true; });
        const u = this.uniforms;
        u.uCityShadow.value = this.shadowTarget.depthTexture;
        u.uCityShadowMatrix.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        u.uCityShadowOn.value = 1;
    }

    setEnvMaps(cityEnv) {
        for (const k of ['facade', 'detail', 'water']) {
            this.materials[k].envMap = cityEnv;
            this.materials[k].needsUpdate = true;
        }
    }

    update(dt) {
        this.uniforms.uTime.value += dt;
        this.aircraft.update(dt);
    }

    /** Temporarily expose the city to layer 0 cameras (reflection probe capture). */
    showToProbes(on) {
        this.group.traverse((o) => { if (on) o.layers.enable(0); else o.layers.disable(0); });
    }

    dispose() {
        this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        this.nearGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        Object.values(this.materials || {}).forEach((m) => m.dispose());
        this.movers?.userData.texture.dispose();
        this.aircraft?.dispose();
        this.uniforms.uField.value.dispose();
        this.uniforms.uDetCol.value?.dispose();
        this.uniforms.uDetData.value?.dispose();
        this.shadowTarget?.depthTexture?.dispose();
        this.shadowTarget?.dispose();
        this.group.removeFromParent();
        this.nearGroup.removeFromParent();
    }
}

/** Static city geometry: drop the CPU copy once it is on the GPU (~90 MB of JS heap). */
function releaseAfterUpload(geo) {
    const free = function () { this.array = null; };
    for (const a of Object.values(geo.attributes)) a.onUpload(free);
    geo.index?.onUpload(free);
}

function mergeSimple(list) {
    const pos = [], nrm = [], idx = [];
    let off = 0;
    for (const g of list) {
        pos.push(...g.attributes.position.array);
        nrm.push(...g.attributes.normal.array);
        const n = g.attributes.position.count;
        if (g.index) idx.push(...Array.from(g.index.array, (i) => i + off));
        else for (let i = 0; i < n; i++) idx.push(i + off);
        off += n;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setIndex(idx);
    return geo;
}

/**
 * Landmark crown colours for a date, in the spirit of the Empire State Building's
 * lighting calendar: signature white unless a holiday is on. Three tiers (top to
 * bottom in repeating bands).
 */
export function crownColors(date) {
    const m = date.getMonth() + 1, d = date.getDate();
    const thanksgiving = m === 11 && date.getDay() === 4 && d >= 22 && d <= 28;
    if ((m === 12 && d === 31) || (m === 1 && d === 1)) return [0xffd27a, 0xffffff, 0xffd27a];   // New Year: gold
    if (m === 12) return [0xff2a1e, 0x23d14a, 0xffffff];                                         // December: red, green
    if (m === 2 && d === 14) return [0xff2050, 0xff8fb8, 0xff2050];                              // Valentine's
    if (m === 3 && d === 17) return [0x24d24a, 0x24d24a, 0xffffff];                              // St Patrick's
    if (m === 7 && d === 4) return [0xff2a2a, 0xffffff, 0x2a52ff];                               // Independence Day
    if (m === 10 && d >= 25) return [0xff7a12, 0x8b3dff, 0xff7a12];                              // Halloween
    if (thanksgiving) return [0xff8a1a, 0xffc04a, 0xc84a12];                                     // Thanksgiving
    return [0xf4f6ff, 0xf4f6ff, 0xf4f6ff];                                                       // signature white
}

// One solar clock and one light field for all city materials, the sky and room.
export class CityEnvironment {
    constructor(city, { lighting, exterior }) {
        Object.assign(this, { city, lighting, exterior });
        const u = city?.uniforms;
        if (u?.uCrownA) {
            const [a, b, c] = crownColors(new Date());
            u.uCrownA.value.set(a); u.uCrownB.value.set(b); u.uCrownC.value.set(c);
        }
    }

    sunFor(hours, declination = 18) {
        const rad = Math.PI / 180, d = rad*declination, lat = rad*42, a = rad*(hours-12)*15;
        const x = -Math.sin(a)*Math.cos(d);
        const y = Math.sin(lat)*Math.sin(d)+Math.cos(lat)*Math.cos(d)*Math.cos(a);
        const z = Math.sin(lat)*Math.cos(d)*Math.cos(a)-Math.cos(lat)*Math.sin(d);
        return new THREE.Vector3(x,y,z);
    }

    setConditions(s, strike) {
        const u = this.city.uniforms, f = THREE.MathUtils.smoothstep;
        this.state = s;
        const h = s.hours, sun = this.sunFor(h,s.declination);
        const night = f(-sun.y,-.035,.145), low = 1-f(sun.y,.01,.35);
        const twilight = low*(1-night);
        s.night = u.uNight.value = night;
        s.energy = (.46+.54*f(sun.y,-.07,.38)) * (1-night) * s.diffuse * s.light;
        u.uSunDir.value.copy(sun);
        u.uCloud.value = s.cloud;
        u.uBase.value = s.base - 300;
        u.uDrift.value.fromArray(s.offset);
        u.uWind.value.set(s.wx,s.wz);
        u.uLocal.value = coverAtOffice(u,sun);
        u.uDeck.value = s.deck;
        u.uWet.value = s.wet;
        u.uRain.value = s.rain;
        u.uSnow.value = s.snow;
        u.uSeason.value = s.season;
        u.uReduced.value = Number(s.reduced);
        u.uHazeDensity.value = 3.912 / (s.visibilityKm * 1000);
        u.uHazeHeight.value = s.fog ? 600 : 1250;
        u.uHazeColor.value.setRGB(1.02+.15*twilight,1.18-.24*twilight,1.42-.51*twilight)
            .multiplyScalar(s.energy+s.flash*.55).lerp(new THREE.Color(.039,.042,.064),night);
        u.uSunHazeColor.value.setRGB(2.2,1.9-.59*low,1.45-.85*low).multiplyScalar(s.energy)
            .lerp(u.uHazeColor.value,1-s.sun);
        const shift = (a,b,c,d) => f(h,a,b)*(1-f(h,c,d));
        // Offices empty through the evening; cleaning crews work about 7-11 pm, and by
        // midnight only security, stairwells and a few late tenants are lit.
        u.uOccOffice.value = .07 + .81*shift(6.5,9,17,20.5)+.16*shift(19,20,22.5,24.5);
        if (u.uClean) u.uClean.value = shift(18.5,19.5,22.5,23.5);
        u.uOccRes.value = .09 + .26*shift(5,7,8,10)+.17*shift(8,10,16,18)+.56*shift(16,19,21.5,24);
        u.uTraffic.value = .22 + .78*shift(4,7,19,24);
        u.uDayInterior.value = .028+.02*(1-s.energy);
        this.lighting.setSunDirection(night >= .999 ? sun.clone().negate() : sun);
        this.lighting.setDaylight(s,sun.y,u.uLocal.value);
        this.exterior.setConditions(s,u,strike);
    }
}
