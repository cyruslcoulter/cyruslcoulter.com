import * as THREE from 'three';
import { CITY_LAYER, CityEnvironment } from '../city/index.js';
import { EnvironmentProbes } from '../world/environment.js';
import { ROOM, STUDIO } from '../config.js';
import { Weather, TIMES } from './model.js';
import { WindowWater } from './glass.js';
import { Precipitation } from './precipitation.js';

// Visible quantities crossfaded when the owner changes the weather.
const BLEND = ['cloud','base','wind','rain','flakes','range','humidity','deck','fog','temperature','visibilityKm','diffuse','sun'];

export class Environment {
    constructor({ office, scene, camera, city, exterior, lighting, displays, glass, audio, params, reduced }) {
        Object.assign(this,{office,scene,camera,city,exterior,lighting,displays,glass,audio,reduced});
        this.cityEnv = new CityEnvironment(city,{lighting,exterior});
        const time = params.get('time'), seed = params.get('seed');
        this.model = new Weather(/^\d+$/.test(seed) ? Number(seed) : undefined,params.get('weather'),
            Object.hasOwn(TIMES,time) ? TIMES[time] : time ? Number(time) : undefined);
        this.probes = new EnvironmentProbes(office.renderer,scene);
        this.water = new WindowWater(scene);
        this.particles = new Precipitation(scene,CITY_LAYER);
        this.forward = new THREE.Vector3();
        this.shadow = new THREE.Vector3();
        this.elapsed = 0;
        this.blend = null;          // smooth owner changes (see transition)
        this.hourTween = null;
        this.tint = 0;              // electrochromic glazing, 0 clear .. 1 dark
        this.invalidate(true);
        this.update(0,true);
    }

    get state() { return this.model.state; }

    invalidate(immediate = false) {
        this.due = performance.now() + (immediate ? 0 : 450);
    }
    setTime(time) {
        const hours = Object.hasOwn(TIMES,time) ? TIMES[time] : Number(time);
        if (Number.isFinite(hours)) this.change('hours',hours);
    }
    change(key,value) {
        const m = this.model;
        const reset = ['type','seed','random'].includes(key);
        if (reset) {
            const wet = m.wet, snow = m.snow;
            if (key==='type') {
                m.reset(m.seed,value,m.hours);
                m.wet = wet;
                m.snow = snow;
            } else m.reset(key==='seed' ? value : undefined);
            this.audio.cancelThunder();
        } else if (key==='reduced') this.reduced = value;
        else {
            if (key==='rain' && value) m.adjust('flakes',0);
            if (key==='flakes' && value) m.adjust('rain',0);
            m.adjust(key,value);
        }
        if (key!=='rate' && key!=='reduced') this.invalidate();
        this.update(0,reset);
    }

    /**
     * Owner changes from the workstation: blend instead of cutting. Weather type and
     * random conditions crossfade the visible quantities over a few seconds (the
     * forecast itself switches at once underneath); time of day eases along the
     * shortest way round the clock. Lighting probes re-bake once it settles.
     */
    transition(key, value, seconds = 4) {
        const m = this.model;
        if (key === 'hours') {
            let to = ((value % 24) + 24) % 24, from = m.hours;
            if (to - from > 12) to -= 24; else if (from - to > 12) to += 24;
            this.hourTween = { from, to, t: 0, seconds: Math.max(1.5, Math.abs(to - from) * 0.6) };
            return;
        }
        const snap = {};
        for (const k of BLEND) snap[k] = this.state[k];
        if (key === 'type') { const wet = m.wet, snow = m.snow; m.reset(m.seed, value, m.hours); m.wet = wet; m.snow = snow; }
        else if (key === 'random') { const wet = m.wet, snow = m.snow, hours = value ?? m.hours; m.reset(undefined, undefined, hours); m.wet = wet; m.snow = snow; }
        else { this.change(key, value); return; }
        this.audio.cancelThunder();
        this.blend = { snap, t: 0, seconds };
        this.invalidate();
    }

    /** Target time of day (the end of an in-progress transition). */
    targetHours() { return this.hourTween ? ((this.hourTween.to % 24) + 24) % 24 : this.model.hours; }

    flatClouds(fn) {
        const sky = this.exterior.sky.material.uniforms.uCloudOn, on = sky.value;
        sky.value = 0;
        try { return fn(); } finally { sky.value = on; }
    }

    /** Hidden while capturing the interior probe (see EnvironmentProbes.build). */
    probeHidden() { return [this.water.mesh, ...[...this.lighting.circuits.values()].flatMap(c=>c.emissives)]; }

    /** Refresh the office probe for a change inside the room; a full bake supersedes it. */
    async refreshInterior(next, extra = {}) {
        if (!this.baked) return false;
        const sky = this.exterior.sky.material.uniforms.uCloudOn;
        let saved = 0;
        const env = await this.probes.refreshRoom({ next, size:this.office.quality.probeSize,
            outdoor:[this.city.group,this.exterior.group], hide:this.probeHidden(),
            before:()=>{ saved = sky.value; sky.value = 0; }, after:()=>{ sky.value = saved; }, ...extra });
        if (env) this.glass.envMap = env;
        return !!env;
    }

    bake(s) {
        const {city, lighting, exterior, scene, office} = this;
        // Start each probe pair with the same sky contribution, independent
        // of the last time inspected with the owner menu.
        this.glass.envMap = null;
        city.setEnvMaps(null);
        scene.environment = null;
        const sun = lighting.sunDirection;
        if (s.night<.99 && sun.y>.01 && this.shadow.distanceToSquared(sun)>.0004) {
            city.bakeShadows(office.renderer,sun,office.quality.shadowMap>=4096 ? 4096 : 2048);
            this.shadow.copy(sun);
        }
        city.uniforms.uCityShadowOn.value = Number(s.night<.99 && sun.y>.01 && !!city.shadowTarget);
        // Rebuild only after owner edits settle or a material shift in daylight.
        // Keep the old probe alive through the new capture.
        // Cube captures cannot read the screen-space volumetric result: flat deck there.
        this.flatClouds(() => this.probes.build({ size:office.quality.probeSize, bounces:2, outdoor:[city.group,exterior.group], city,
            cityProbeAt:new THREE.Vector3(650,-170,-900),
            hide:this.probeHidden() }));
        this.glass.envMap = this.probes.roomEnv;
        this.baked = { energy:s.energy, night:s.night, time:this.elapsed, sun:sun.clone() };
        this.due = null;
        scene.environmentIntensity = 1;
    }

    update(dt, reset = false) {
        this.elapsed += dt;
        const {model,city,office,lighting,glass,scene} = this;
        if (this.hourTween) {
            const h = this.hourTween;
            h.t = Math.min(1, h.t + dt / h.seconds);
            const e = h.t * h.t * (3 - 2 * h.t);
            model.adjust('hours', h.from + (h.to - h.from) * e);
            this.invalidate();
            if (h.t >= 1) this.hourTween = null;
        }
        const s = model.step(dt,this.reduced,e=>this.audio.thunder(e));
        if (this.blend) {
            const b = this.blend;
            b.t = Math.min(1, b.t + dt / b.seconds);
            const e = b.t * b.t * (3 - 2 * b.t);
            for (const k of BLEND) if (Number.isFinite(b.snap[k])) s[k] = b.snap[k] + (s[k] - b.snap[k]) * e;
            if (b.t >= 1) this.blend = null;
        }
        if (this.tint > 0) s.light *= 1 - .55*this.tint;
        this.cityEnv.setConditions(s,model.strike);
        const b = this.baked;
        const changed = b && (Math.abs(s.energy-b.energy)>.13 || Math.abs(s.night-b.night)>.13 ||
            (s.night<.98 && b.sun.distanceToSquared(lighting.sunDirection)>.013));
        // A large shift (night to day, a storm rolling in) re-bakes at once: the gain
        // below can only stretch the old probe so far, and stretched night probes put
        // the moon in a daytime screen.
        const big = b && (Math.abs(s.energy-b.energy)>.35 || Math.abs(s.night-b.night)>.4);
        if (!b || (this.due!==null && performance.now()>=this.due) ||
            (this.due===null && changed && (big || this.elapsed-b.time>45))) this.bake(s);
        else if (this.due===null && s.night<.98 && lighting.sunDirection.y>.01 &&
            this.shadow.distanceToSquared(lighting.sunDirection)>.0004) {
            city.bakeShadows(office.renderer,lighting.sunDirection,office.quality.shadowMap>=4096?4096:2048);
            this.shadow.copy(lighting.sunDirection);
        }
        city.uniforms.uCityShadowOn.value = Number(!!city.shadowTarget && s.night<.98 && lighting.sunDirection.y>.01);
        const gain = THREE.MathUtils.clamp((.42+s.energy)/(.42+this.baked.energy),.23,2.2);
        scene.environmentIntensity = gain;
        city.materials.facade.envMapIntensity = gain;
        city.materials.water.envMapIntensity = gain*1.2;
        // Electrochromic tint darkens and cools the glazing (applied after weather).
        const tint = this.tint;
        glass.opacity = .15 + .18*s.night + .033*s.wet + tint*(.5 - .1*s.night);
        this.glassBase ??= glass.color.clone();
        glass.color.copy(this.glassBase).multiplyScalar(1 - .45*tint);
        glass.roughness = .018+.026*s.wet;
        glass.envMapIntensity = gain*(1.6+4.6*s.night);
        this.water.update(s,dt,office.qualityName,office.cityCopy,reset);
        this.particles.update(s,office.qualityName);
        this.adapt(dt,reset);
    }

    // Estimate the bright fraction of the central field without a GPU readback.
    // The vertical angle to the slab changes as the viewer approaches a window.
    adapt(dt,reset=false) {
        const {camera,office,state:s} = this, p = camera.position;
        const v = camera.getWorldDirection(this.forward);
        const width = Math.max(.55,p.x<-4.48?p.z-STUDIO.minZ:Math.min(ROOM.maxX-p.x,p.z-ROOM.minZ));
        const glass = THREE.MathUtils.smoothstep(p.x<-4.48?-v.z:Math.max(v.x,-v.z),-.42,.86)
            * (1-THREE.MathUtils.smoothstep(Math.abs(v.y),.27,Math.min(1,.65+1/width)));
        const target = 1.12+.21*s.night+.13*(1-s.diffuse)-.39*s.energy*glass;
        const r = office.renderer;
        r.toneMappingExposure = reset ? target : THREE.MathUtils.damp(r.toneMappingExposure,target,
            target<r.toneMappingExposure ? 2.7 : 1.28,dt);
        this.displays.setAdaptation(r.toneMappingExposure);
    }

    dispose() {
        this.water.dispose();
        this.particles.dispose();
        this.probes.dispose();
        this.audio.dispose();
    }
}
