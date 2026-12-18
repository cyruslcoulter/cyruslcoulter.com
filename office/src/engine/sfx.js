/**
 * Small synthesised mechanical sounds (switch clicks, latch, pivot motor, display
 * relay). They share the ambience's AudioContext and master volume, are positioned in
 * the room, and allocate nodes only for the duration of each sound.
 */
export class Sfx {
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
        g.gain.value = gain;
        g.connect(p).connect(this.amb.master);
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
