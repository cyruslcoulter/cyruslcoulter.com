// Solar hours, metres above street level, m/s, degrees C. Independent streams
// keep the forecast identical across graphics tiers and audio preferences.
export const WEIGHTS = Object.freeze({ clear: 30, partly: 25, overcast: 20, rain: 12, storm: 6, fog: 5, snow: 2 });
export const LABELS = { clear: 'Clear', partly: 'Partly cloudy', overcast: 'Overcast', rain: 'Rain', storm: 'Thunderstorm', fog: 'Fog', snow: 'Snow' };
export const TIMES = { day: 10.5, evening: 19.6, night: 21.75 };
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
export function stream(seed) {
    let x = seed >>> 0;
    return () => {
        let t = x = (x + 0x6D2B79F5) >>> 0;
        t = Math.imul(t ^ t >>> 15, 1 | t);
        t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
export function selectWeather(draw, weights = WEIGHTS) {
    let n = draw * Object.values(weights).reduce((a,b) => a + b, 0);
    for (const [key, value] of Object.entries(weights)) if ((n -= value) < 0) return key;
    return 'clear';
}
const clamp = x => Math.max(0, Math.min(1, x));
const mix = (a, b, x) => a + (b - a) * x;
const smooth = x => x * x * (3 - 2 * x);
const wrap = h => (h % 24 + 24) % 24;
// min/max cloud, cloud base (m), wind, precipitation, dry visual range (km), humidity
const profiles = {
    clear:    [.01,.18, 2600,6000, 1,7, 0,0, 40,95, .25,.52],
    partly:   [.31,.69, 1200,3100, 2,12, 0,0, 24,60, .42,.7],
    overcast: [.8,1, 620,1700, 2,11, 0,0, 11,30, .68,.87],
    rain:     [.78,1, 430,1200, 3,13, .18,.91, 6,21, .83,.97],
    storm:    [.94,1, 390,860, 10,23, .72,1, 4,11, .9,.99],
    fog:      [.37,.94, 420,1400, .2,3, 0,0, .45,2.4, .97,1],
    snow:     [.74,1, 490,1400, 1,10, .16,.88, 3,14, .82,.99],
};
export class Weather {
    constructor(seed = randomSeed(), type, hours) { this.reset(seed, type, hours); }
    reset(seed = randomSeed(), type, hours) {
        this.seed = seed >>> 0;
        const rand = stream(this.seed);
        const chosen = selectWeather(rand());
        this.type = Object.hasOwn(profiles, type) ? type : chosen;
        const start = rand() * 24;
        this.hours = Number.isFinite(hours) ? wrap(hours) : start;
        this.rate = 1;
        this.elapsed = 0;
        this.heading = rand() * Math.PI * 2;
        this.offset = [rand()*20000, rand()*20000];
        this.low = this.type === 'fog' && rand() < .42;
        this.declination = this.type === 'snow' ? -22 + rand()*12 : this.type === 'storm' ? 10 + rand()*12 : -6 + rand()*28;
        this.baseTemp = this.type === 'snow' ? -8 + rand()*6 : 12 + .43 * this.declination + rand()*5;
        this.manual = {};
        this.interval = 125 + rand()*150;
        this.events = stream(seed ^ 0xad0036);
        this.strike = null;
        this.next = 18 + this.events()*54;
        this.from = this.sample(0);
        this.initialBase = this.from.base;
        this.to = this.sample(1);
        this.segment = 0;
        this.wet = this.from.rain**.6;
        this.snow = this.from.flakes * .75;
        this.state = {};
        return this.step(0);
    }
    sample(i) {
        const r = stream(this.seed + 79 + i * 3571);
        const p = profiles[this.type];
        const pair = k => mix(p[k],p[k+1],r());
        const intensity = pair(6);
        const cloud = Math.min(1, pair(0) + intensity*.04);
        const height = pair(2);
        // Preserve the layer altitude across forecast knots to avoid racing shadows.
        const base = i===0 ? height : mix(this.initialBase,height,.07);
        return { cloud, base, wind: pair(4),
            angle: this.heading + (r()-.5)*1.1, rain: this.type === 'snow' ? 0 : intensity,
            flakes: this.type === 'snow' ? intensity : 0, range: pair(8), humidity: pair(10),
            deck: this.low ? -145 + 90*r() : 0, fog: this.type === 'fog' && !this.low ? .35 + .6*r() : 0 };
    }
    adjust(key, value) {
        if (key === 'hours') this.hours = wrap(value);
        else if (key === 'rate') this.rate = value;
        else this.manual[key] = value;
        return this.step(0);
    }
    step(dt, reduced = true, onThunder) {
        this.elapsed += dt;
        this.hours = wrap(this.hours + dt * this.rate / 3600);
        const s = this.state;
        const t = this.elapsed / this.interval, i = Math.floor(t);
        if (i !== this.segment) {
            this.from = this.sample(i);
            this.to = this.sample(i+1);
            this.segment = i;
        }
        for (const k in this.from) s[k] = mix(this.from[k], this.to[k], smooth(t-i));
        Object.assign(s, { seed: this.seed, type: this.type, hours: this.hours, rate: this.rate,
            declination: this.declination, elapsed: this.elapsed, light: 1, reduced }, this.manual);
        s.temperature = this.baseTemp + (this.type === 'snow' ? 1 : 4)*Math.cos((s.hours-15)*Math.PI/12) - 2*s.rain;
        s.wx = s.wind*Math.cos(s.angle);
        s.wz = s.wind*Math.sin(s.angle);
        this.offset[0] += dt*s.wx*1.25;
        this.offset[1] += dt*s.wz*1.25;
        s.offset = this.offset;
        s.visibilityKm = 1 / (1 / (this.low ? 19 : this.type === 'fog' ? 11 : s.range) + 1.9*s.fog + .19*s.rain**2 + .45*s.flakes**2);
        s.diffuse = (1 - .48*s.cloud**2) * (1 - .36*s.rain - .15*s.fog) * (s.type==='storm' ? .54 : 1);
        s.sun = (1 - .97*s.cloud**2.4) * (1 - .9*s.rain) * (1 - .9*s.flakes) * (1 - clamp(s.fog*1.6));
        this.wet = mix(this.wet, s.rain**.6, 1 - Math.exp(-dt/(s.rain ? 32 : 240)));
        this.snow = mix(this.snow, s.flakes ? .48+.52*s.flakes : 0, 1 - Math.exp(-dt/(s.flakes ? 200 : 500)));
        s.wet = this.wet;
        s.snow = this.snow;
        s.season = clamp(s.snow*1.5);
        s.flash = 0;
        if (this.type === 'storm' && this.elapsed >= this.next) {
            const d = 1600 + 5100*this.events(), az = this.events()*Math.PI/2;
            this.strike = { at: this.elapsed, distance: d, x: Math.sin(az), z: -Math.cos(az),
                delay: d/(331.3+.606*s.temperature) };
            this.next = this.elapsed + 40 + this.events()*110;
            onThunder?.(this.strike);
        }
        if (this.strike && !reduced) {
            const age = this.elapsed - this.strike.at;
            s.flash = .12 * smooth(clamp(age/.38)) * Math.exp(-Math.max(0,age-.38)*2.5);
        }
        return s;
    }
}
