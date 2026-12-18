/**
 * Small synthesised mechanical sounds (switch clicks, latch, pivot motor, display
 * relay). They share the ambience's AudioContext and master volume, are positioned in
 * the room, and allocate nodes only for the duration of each sound.
 */
export class Sfx {
    space(p,first,second) {
        this.hall=p.x< -2.7 && p.x> -4.5;
        this.listenerX=p.x;
        this.doors=[first,second];
    }

    carriage(pos) {
        const c=this.ctx;
        if(!c)return;
        const roll=this.noise(2.91), hum=c.createOscillator(), filter=c.createBiquadFilter();
        const motor=c.createGain(),wheel=c.createGain(),pan=c.createPanner(),occlusion=c.createBiquadFilter();
        pan.refDistance=1; pan.rolloffFactor=.85;
        hum.type='triangle'; filter.type='bandpass';filter.frequency.value=1320;
        wheel.gain.value=motor.gain.value=0;
        roll.loop=true;roll.connect(filter).connect(wheel).connect(pan);
        hum.connect(motor).connect(pan);
        pan.connect(occlusion).connect(this.amb.master);
        const echo=c.createDelay(),wet=c.createGain();
        echo.delayTime.value=.037;wet.gain.value=0;
        occlusion.connect(echo).connect(wet).connect(this.amb.master);
        roll.start();hum.start();
        return {
            move:(v,speed,rate,p)=>{
                const t=c.currentTime;
                const damp=(param,value)=>param.setTargetAtTime(value,t,.032);
                const between=x=>(v.x-x)*(this.listenerX-x)<0;
                const shut=between(-2.7)?1-this.doors[0]:between(-4.5)?1-this.doors[1]:0;
                damp(occlusion.frequency,6800-6100*shut);
                damp(wet.gain,this.hall?.23:0);
                damp(hum.frequency,86+speed*76);
                damp(motor.gain,.039*speed*(1-.56*shut));
                const sliding=rate*(p>.2?Math.sin((p-.2)*Math.PI/.8):0);
                damp(wheel.gain,.057*sliding*(1-.56*shut));
                damp(roll.playbackRate,.55+sliding);
                pan.setPosition(v.x,1.85,v.z);
            },
            stop:()=>{
                for (const g of [motor,wheel]) g.gain.setTargetAtTime(0,c.currentTime,.02);
                hum.stop(c.currentTime+.12);roll.stop(c.currentTime+.12);
            },
        };
    }
    constructor(ambience) { this.amb = ambience; }

    get ctx() { return this.amb.ctx && this.amb.active ? this.amb.ctx : null; }

    out(pos, gain = 1) {
        const c = this.ctx;
        const p = c.createPanner();
        p.panningModel = 'HRTF';
        p.distanceModel = 'inverse';
        p.refDistance = 1;
        p.rolloffFactor = 0.8;
        p.positionX.value = pos.x; p.positionY.value = pos.y ?? 1.2; p.positionZ.value = pos.z;
        const g = c.createGain();
        const crosses=x=>(this.listenerX-x)*(pos.x-x)<0;
        const shut=crosses(-2.7)?1-this.doors[0]:crosses(-4.5)?1-this.doors[1]:0;
        g.gain.value=gain*(1-.62*shut);
        const filter=c.createBiquadFilter();
        filter.type='lowpass';filter.frequency.value=14500-13600*shut;
        g.connect(filter).connect(p).connect(this.amb.master);
        if(this.hall){
            for(const [delay,value] of [[.018,.19],[.036,.11],[.057,.065]]){
                const tap=c.createDelay(.08),amp=c.createGain();
                tap.delayTime.value=delay;amp.gain.value=value;
                p.connect(tap).connect(amp).connect(this.amb.master);
            }
        }
        return g;
    }

    noise(duration) {
        const c = this.ctx;
        const b = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * duration)), c.sampleRate);
        const a = b.getChannelData(0);
        for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
        const s = c.createBufferSource();
        s.buffer = b;
        return s;
    }

    /** Short filtered transient. */
    tick(pos, { freq = 3200, q = 4, peak = 0.5, decay = 0.025, delay = 0 } = {}) {
        const c = this.ctx;
        if (!c) return;
        const t = c.currentTime + delay;
        const s = this.noise(decay * 4), f = c.createBiquadFilter(), g = c.createGain();
        f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
        s.connect(f).connect(g).connect(this.out(pos));
        s.start(t);
        s.stop(t + decay * 4);
    }

    /** Wall-keypad button: soft two-part click. */
    click(pos) {
        this.tick(pos, { freq: 4200, peak: 0.35, decay: 0.018 });
        this.tick(pos, { freq: 1800, peak: 0.2, decay: 0.03, delay: 0.035 });
    }

    /** Touch-latch release (or engage, when closing). */
    latch(pos, closing = false) {
        this.tick(pos, { freq: closing ? 1400 : 2200, peak: 0.55, decay: 0.03 });
        this.tick(pos, { freq: 900, q: 2, peak: 0.4, decay: 0.06, delay: closing ? 0.05 : 0.09 });
    }

    /** End stop of the pivot: a dull wooden bump. */
    thunk(pos) { this.tick(pos, { freq: 260, q: 1.2, peak: 0.6, decay: 0.12 }); }

    /** Concealed pivot motor: a soft filtered hum with a slight pitch rise. */
    motor(pos, duration) {
        const c = this.ctx;
        if (!c) return;
        const t = c.currentTime;
        const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(92, t);
        o.frequency.linearRampToValueAtTime(118, t + duration * 0.5);
        o.frequency.linearRampToValueAtTime(96, t + duration);
        f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 0.7;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.05, t + 0.25);
        g.gain.setValueAtTime(0.05, t + duration - 0.3);
        g.gain.linearRampToValueAtTime(0, t + duration);
        o.connect(f).connect(g).connect(this.out(pos));
        o.start(t);
        o.stop(t + duration + 0.05);
        const hiss = this.noise(duration), hf = c.createBiquadFilter(), hg = c.createGain();
        hf.type = 'bandpass'; hf.frequency.value = 2600; hf.Q.value = 0.6;
        hg.gain.setValueAtTime(0, t); hg.gain.linearRampToValueAtTime(0.012, t + 0.3); hg.gain.linearRampToValueAtTime(0, t + duration);
        hiss.connect(hf).connect(hg).connect(this.out(pos));
        hiss.start(t);
    }

    /** Display power relay. */
    relay(pos, on) { this.tick(pos, { freq: on ? 5200 : 3600, peak: 0.18, decay: 0.012 }); }
}
