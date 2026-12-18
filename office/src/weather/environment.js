import * as THREE from 'three';
import { CITY_LAYER, CityEnvironment } from '../city/index.js';
import { EnvironmentProbes } from '../world/environment.js';
import { ROOM } from '../config.js';
import { Weather, TIMES } from './model.js';
import { WindowWater } from './glass.js';
import { Precipitation } from './precipitation.js';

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
        this.probes.build({ size:office.quality.probeSize, bounces:2, outdoor:[city.group,exterior.group], city,
            cityProbeAt:new THREE.Vector3(650,-170,-900),
            hide:[this.water.mesh, ...[...lighting.circuits.values()].flatMap(c=>c.emissives)] });
        this.glass.envMap = this.probes.roomEnv;
        this.baked = { energy:s.energy, night:s.night, time:this.elapsed, sun:sun.clone() };
        this.due = null;
        scene.environmentIntensity = 1;
    }

    update(dt, reset = false) {
        this.elapsed += dt;
        const {model,city,office,lighting,glass,scene} = this;
        const s = model.step(dt,this.reduced,e=>this.audio.thunder(e));
        this.cityEnv.setConditions(s,model.strike);
        const b = this.baked;
        const changed = b && (Math.abs(s.energy-b.energy)>.13 || Math.abs(s.night-b.night)>.13 ||
            (s.night<.98 && b.sun.distanceToSquared(lighting.sunDirection)>.013));
        if (!b || (this.due!==null && performance.now()>=this.due) ||
            (this.due===null && changed && this.elapsed-b.time>45)) this.bake(s);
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
        glass.opacity = .15 + .18*s.night + .033*s.wet;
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
        const width = Math.max(.55,Math.min(ROOM.maxX-p.x,p.z-ROOM.minZ));
        const glass = THREE.MathUtils.smoothstep(Math.max(v.x,-v.z),-.42,.86)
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
