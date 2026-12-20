/**
 * Keeps the reflection probes in step with the rooms. The probes are captured
 * snapshots, so without this the glass kept showing whatever the room looked like when
 * it was captured: lights that are now off, a door that has since closed, a screen that
 * is dark. Watches what the probes can see and, once a change settles, recaptures the
 * affected probe across a few frames.
 */
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

export class ReflectionWatcher {
    constructor({ lighting, hiddenRoom, environment, displays }) {
        Object.assign(this, { lighting, hiddenRoom, environment, displays });
        this.office = null;     // state the office probe shows
        this.studio = null;     // state the studio + hall probes show
        this.baked = null;
        this.quiet = 0;
        this.busy = false;
    }

    /** What the glass can see: every light level, both doors, every screen. */
    state() {
        const parts = [];
        for (const [name, c] of this.lighting.circuits) if (name !== 'sun' && name !== 'skylight') parts.push(c.target.toFixed(2));
        const h = this.hiddenRoom;
        parts.push(h.first.target, h.second.target);
        for (const d of this.displays.displays.values()) parts.push(d.power);
        if (h.ready) {
            for (const d of [...h.panels, h.wall.display]) parts.push(d.power);
            parts.push(JSON.stringify(h.lights.tones?.map((t) => [t.level, t.a, t.b])));
        }
        return parts.join('|');
    }

    settled() {
        for (const c of this.lighting.circuits.values()) if (Math.abs(c.level - c.target) > 0.002) return false;
        const h = this.hiddenRoom;
        if (h.first.p !== h.first.target || h.second.p !== h.second.target) return false;
        for (const d of this.displays.displays.values()) if (d.level !== d.power) return false;
        return true;
    }

    update(dt) {
        if (this.busy) return;
        const env = this.environment;
        if (!env.baked) return;
        const now = this.state();
        // A full bake (daylight or weather shift) already captured the office as it is;
        // the studio probe has no sky of its own to follow, so it is recaptured then.
        if (env.baked !== this.baked) {
            if (this.baked) this.studio = null;
            this.baked = env.baked;
            this.office = now;
        }
        // The suite captures its own probes as it streams in.
        if (this.hiddenRoom.ready && !this.studioSeen) { this.studioSeen = true; this.studio = now; }
        const office = now !== this.office, studio = this.hiddenRoom.ready && now !== this.studio;
        if (!(office || studio) || !this.settled()) { this.quiet = 0; return; }
        this.quiet += dt;
        if (this.quiet < 0.25) return;
        this.quiet = 0;
        this.busy = true;
        this.refresh(now, office, studio).finally(() => { this.busy = false; });
    }

    async refresh(now, office, studio) {
        try {
            if (office && await this.environment.refreshInterior(frame)) this.office = now;
            if (studio && this.hiddenRoom.refreshProbes) { await this.hiddenRoom.refreshProbes(); this.studio = now; }
        } catch (e) {
            if (e?.message !== 'Room closed') console.warn('office: reflection refresh failed', e);
        }
    }
}
