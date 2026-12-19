'use strict';

const COLORS = [
    { front: '#a7f3d0', back: '#34d399' },
    { front: '#7dd3fc', back: '#0284c7' },
    { front: '#c4b5fd', back: '#7c3aed' },
    { front: '#fda4af', back: '#e11d48' },
    { front: '#fde68a', back: '#f59e0b' },
    { front: '#ffffff', back: '#cbd5e1' },
];

const DURATION_MS = 3200;
const FADE_START_MS = 2100;

export function mountConfettiButton(button) {
    if (!button) return;

    let canvas = null;
    let ctx = null;
    let rafId = 0;
    let particles = [];
    let lastTime = 0;
    let endAt = 0;
    let burstStart = 0;
    let waveTimer = 0;
    let width = 0;
    let height = 0;

    function resize() {
        if (!canvas || !ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function ensureCanvas() {
        if (canvas) return;
        canvas = document.createElement('canvas');
        canvas.id = 'confettiCanvas';
        canvas.setAttribute('aria-hidden', 'true');
        ctx = canvas.getContext('2d');
        document.body.appendChild(canvas);
        resize();
        window.addEventListener('resize', resize, { passive: true });
    }

    function cleanup() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        particles = [];
        window.removeEventListener('resize', resize);
        if (canvas) {
            canvas.remove();
            canvas = null;
            ctx = null;
        }
    }

    function makeParticle(x, y, vx, vy, reduced) {
        const pair = COLORS[(Math.random() * COLORS.length) | 0];
        const roll = Math.random();
        const shape = roll < 0.62 ? 'ribbon' : roll < 0.84 ? 'streamer' : 'circle';
        const size = shape === 'streamer'
            ? 10 + Math.random() * 8
            : shape === 'ribbon'
                ? 7 + Math.random() * 6
                : 3 + Math.random() * 3.5;

        return {
            x,
            y,
            vx,
            vy,
            size,
            thickness: shape === 'streamer' ? 2.5 + Math.random() * 1.5 : size * (0.45 + Math.random() * 0.25),
            shape,
            color: pair,
            rotation: Math.random() * Math.PI * 2,
            rotationSpeed: (Math.random() - 0.5) * (reduced ? 3 : 11),
            tilt: Math.random() * Math.PI * 2,
            tiltSpeed: (Math.random() - 0.5) * (reduced ? 2.5 : 10) + (Math.random() > 0.5 ? 2 : -2),
            wobblePhase: Math.random() * Math.PI * 2,
            wobbleSpeed: 2.2 + Math.random() * 2.8,
            wobbleAmp: reduced ? 12 : 28 + Math.random() * 38,
            drag: shape === 'circle' ? 0.985 : 0.972 - Math.random() * 0.012,
            gravity: reduced ? 180 + Math.random() * 90 : 420 + Math.random() * 240,
            spawnedAt: performance.now(),
        };
    }

    function fireCornerCannon(originX, originY, angleDeg, spreadDeg, count, speedMin, speedMax, reduced) {
        const baseRad = (angleDeg * Math.PI) / 180;
        const spreadRad = (spreadDeg * Math.PI) / 180;
        for (let i = 0; i < count; i++) {
            const angle = baseRad + (Math.random() - 0.5) * spreadRad;
            const speed = speedMin + Math.random() * (speedMax - speedMin);
            particles.push(
                makeParticle(
                    originX,
                    originY,
                    Math.cos(angle) * speed,
                    Math.sin(angle) * speed,
                    reduced,
                ),
            );
        }
    }

    function fireTopShower(count, reduced) {
        for (let i = 0; i < count; i++) {
            const x = width * (0.05 + Math.random() * 0.9);
            const y = -12 - Math.random() * 50;
            const vx = (Math.random() - 0.5) * (reduced ? 60 : 170);
            const vy = (reduced ? 80 : 140) + Math.random() * (reduced ? 80 : 210);
            particles.push(makeParticle(x, y, vx, vy, reduced));
        }
    }

    function launch() {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        ensureCanvas();

        const now = performance.now();
        burstStart = now;
        endAt = now + (reduced ? 2200 : DURATION_MS);
        waveTimer = 1;

        const baseSpeed = Math.max(540, Math.min(980, Math.hypot(width, height) * 0.62));
        if (reduced) {
            fireTopShower(36, true);
        } else {
            // Left and right lower cannons shooting up and inward across the viewport.
            fireCornerCannon(0, height * 0.88, -56, 36, 48, baseSpeed * 0.58, baseSpeed * 1.05, false);
            fireCornerCannon(width, height * 0.88, -124, 36, 48, baseSpeed * 0.58, baseSpeed * 1.05, false);
            // Center pop right above the lower button area for immediate tactile feedback.
            const rect = button.getBoundingClientRect();
            fireCornerCannon(
                rect.left + rect.width / 2,
                rect.top,
                -90,
                68,
                32,
                360,
                690,
                false,
            );
        }

        // Tactile spring pop on the button itself.
        button.classList.remove('is-popping');
        void button.offsetWidth;
        button.classList.add('is-popping');

        if (!rafId) {
            lastTime = now;
            rafId = requestAnimationFrame(frame);
        }
    }

    function drawParticle(p, alpha) {
        const cosTilt = Math.cos(p.tilt);
        const isFront = cosTilt >= 0;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = isFront ? p.color.front : p.color.back;

        if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
            ctx.fill();
        } else if (p.shape === 'streamer') {
            const scaleY = 0.25 + Math.abs(cosTilt) * 0.75;
            ctx.scale(1, scaleY);
            ctx.fillRect(-p.size * 0.5, -p.thickness * 0.5, p.size, p.thickness);
        } else {
            const scaleY = 0.12 + Math.abs(cosTilt) * 0.88;
            ctx.scale(1, scaleY);
            ctx.fillRect(-p.size * 0.5, -p.thickness * 0.5, p.size, p.thickness);
        }

        ctx.restore();
    }

    function frame(now) {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const elapsed = now - burstStart;
        const remaining = endAt - now;

        // Secondary celebratory wave shortly after the opening cannons.
        if (!reduced && waveTimer === 1 && elapsed > 360) {
            waveTimer = 2;
            fireTopShower(52, false);
        }

        const fadeWindow = Math.max(400, (endAt - burstStart) - FADE_START_MS);
        const globalAlpha = remaining < fadeWindow
            ? Math.max(0, remaining / fadeWindow)
            : 1;

        ctx.clearRect(0, 0, width, height);

        const next = [];
        const dragStep = Math.pow(60, -1);
        for (let i = 0; i < particles.length; i++) {
            const p = particles[i];
            const drag = Math.pow(p.drag, dt / dragStep);
            p.vx *= drag;
            p.vy = p.vy * drag + p.gravity * dt;

            p.wobblePhase += p.wobbleSpeed * dt;
            const flutter = Math.sin(p.wobblePhase) * p.wobbleAmp;

            p.x += (p.vx + flutter) * dt;
            p.y += p.vy * dt;
            p.rotation += p.rotationSpeed * dt;
            p.tilt += p.tiltSpeed * dt;

            if (p.y > height + 40 && p.vy > 0) continue;
            drawParticle(p, globalAlpha);
            next.push(p);
        }
        particles = next;

        if (remaining > 0 && particles.length > 0) {
            rafId = requestAnimationFrame(frame);
        } else {
            cleanup();
        }
    }

    button.addEventListener('click', launch);
}
