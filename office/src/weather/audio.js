import * as THREE from 'three';
import { RUG,STUDIO } from '../config.js';

export function onRug(x,z) {
    const [cx,cz,w,d]=STUDIO.rug;
    if(Math.abs(x-cx)<w/2&&Math.abs(z-cz)<d/2)return true;
    return Math.abs(x-RUG.centre[0]) <= RUG.width/2 && Math.abs(z-RUG.centre[1]) <= RUG.depth/2;
}

// Entirely synthesized. Decorrelated noise sources with independent lengths,
// filtered through the room and glass. No network loads or autoplay.
export class Ambience {
    constructor(volume) {
        this.volume = volume;
        this.last = new THREE.Vector3();
        this.front = new THREE.Vector3();
        this.up = new THREE.Vector3();
        this.distance = 0;
        this.active = false;
        this.pending = new Set();
    }
    start() {
        if (!window.AudioContext) return;
        try {
            if (!this.ctx) this.init();
            this.ctx.resume().catch(()=>{});
            this.active = true;
            this.tracking = false;
            this.setVolume(this.volume);
        } catch { this.dispose(); }
    }
    init() {
        const c = this.ctx = new AudioContext();
        this.master = c.createGain();
        this.master.gain.value = 0;
        this.master.connect(c.destination);
        this.buffers = [6.17,8.93,11.37].map(duration=>{
            const b = c.createBuffer(1, Math.floor(c.sampleRate*duration), c.sampleRate);
            const a = b.getChannelData(0);
            for (let i=0;i<a.length;i++) a[i]=Math.random()*2-1;
            return b;
        });
        this.hvac = this.bed([-.9,3,1.7],215,0);
        this.traffic = this.bed([3,-3,-3],355,2);
        this.wind = this.bed([2.8,2,-2.5],530,1);
        this.north = this.bed([-.7,1.1,-2.46],2350,2);
        this.east = this.bed([2.76,1.3,.9],2020,0);
        this.plane = this.bed([4,3,-4],145,1);
    }
    voice(pos, freq, i, rate=1) {
        const c=this.ctx, source=c.createBufferSource(), filter=c.createBiquadFilter();
        source.buffer=this.buffers[i];
        source.playbackRate.value=rate;
        filter.type='lowpass';
        filter.frequency.value=freq;
        filter.Q.value=-3;
        const pan=c.createPanner();
        pan.distanceModel='inverse';
        pan.refDistance=1.35;
        pan.rolloffFactor=.74;
        pan.setPosition(...pos);
        const gain=c.createGain();
        gain.gain.value=0;
        source.connect(filter).connect(gain).connect(pan).connect(this.master);
        return { source, gain:gain.gain, filter, pan };
    }
    bed(pos, freq, i) {
        const v=this.voice(pos,freq,i,.85+Math.random()*.32);
        v.source.loop=true;
        v.source.start(0,Math.random()*4);
        return v;
    }
    setVolume(volume) {
        this.volume=volume;
        if (this.ctx) this.master.gain.setTargetAtTime(this.active ? volume : 0,this.ctx.currentTime,.04);
    }
    transient(pos,frequency,peak,attack,duration,delay=0,thunder=false) {
        const c=this.ctx;
        const v=this.voice(pos,frequency,Math.floor(Math.random()*3),.78+Math.random()*.32);
        const start=c.currentTime+delay;
        v.gain.setValueAtTime(0,start);
        v.gain.linearRampToValueAtTime(peak,start+attack);
        v.gain.exponentialRampToValueAtTime(.00001,start+duration);
        if (thunder) this.pending.add(v.source);
        v.source.onended=()=>this.pending.delete(v.source);
        v.source.start(start,Math.random());
        v.source.stop(start+duration);
    }
    thunder(e) {
        if (!this.active) return;
        // Virtual source beyond the facade. Propagation time comes from
        // physical distance, with additional paths for the rolling tail.
        const gain=1900/e.distance;
        const pos=[e.x*5,2,e.z*5];
        for (const [delay,hz,level] of [[0,190,.62],[.36,98,1.1],[1.32,73,.88],[2.17,64,.49]]) {
            this.transient(pos,hz*(.6+.4*gain),level*gain,.16+delay*.12,4+delay,e.delay+delay,true);
        }
    }
    cancelThunder() {
        for (const v of this.pending) v.stop();
        this.pending.clear();
    }
    step(p) {
        const soft=onRug(p.x,p.z), foot=[p.x,.06,p.z], g=.85+Math.random()*.28;
        this.transient(foot,soft?120:205,(soft?.12:.24)*g,.012,.19);
        this.transient(foot,soft?780:2140,(soft?.025:.052)*g,.005,soft?.17:.105,.034);
        if (!soft) this.transient(foot,485,.03,.009,.24,.068);
    }
    update(camera,s,planes,enabled) {
        if (!this.active || !enabled) return;
        const p=camera.position, c=this.ctx, now=c.currentTime, t=s.elapsed;
        const aim=camera.getWorldDirection(this.front);
        this.up.set(0,1,0).applyQuaternion(camera.quaternion);
        c.listener.setPosition(p.x,p.y,p.z);
        c.listener.setOrientation(aim.x,aim.y,aim.z,this.up.x,this.up.y,this.up.z);
        if (this.tracking) {
            this.distance+=Math.min(.2,Math.hypot(p.x-this.last.x,p.z-this.last.z));
            if (this.distance>.69) { this.step(p); this.distance-=.69; }
        }
        this.tracking=true;
        this.last.copy(p);
        if (now<this.nextMix) return;
        this.nextMix=now+.085;
        const set=(bed,level)=>bed.gain.setTargetAtTime(level,now,.32);
        set(this.hvac,.115+.01*Math.sin(.17*t));
        set(this.traffic,(.12+.036*Math.sin(.11*t))*(1-.62*s.night)*(1-.53*s.fog));
        set(this.wind,(.019+.008*s.wind)*(1+.18*Math.sin(.47*t)+.1*Math.sin(.75*t)));
        const rain=s.rain**.78;
        set(this.north,rain*(.085+.037*Math.tanh(s.wz*.13)));
        set(this.east,rain*(.085-.037*Math.tanh(s.wx*.13)));
        if (rain && now>=(this.tapAt||0)) {
            const pos=Math.random()<.5 ? [Math.random()*5-2.5,1+Math.random(),-2.43] : [2.73,.6+2*Math.random(),Math.random()*4-2];
            this.transient(pos,960+Math.random()*1850,.007+Math.random()*.021,.002,.034+Math.random()*.07);
            this.tapAt=now+(.018+Math.random()*.27)/rain;
        }
        const near=planes.reduce((a,b)=>a.pos.lengthSq()<b.pos.lengthSq()?a:b).pos;
        const dist=Math.max(1,near.length());
        this.plane.pan.setPosition(6*near.x/dist,6*near.y/dist,6*near.z/dist);
        set(this.plane,.24*Math.max(0,1-dist/5800)**2);
    }
    pause() {
        this.active=false;
        if (this.ctx) {
            this.setVolume(this.volume);
            this.ctx.suspend().catch(()=>{});
        }
    }
    dispose() {
        this.active=false;
        this.cancelThunder();
        this.ctx?.close().catch(()=>{});
        this.ctx=null;
        this.buffers=null;
    }
}
