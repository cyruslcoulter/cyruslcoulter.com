import { CanvasScreen, THEME } from './canvas-ui.js';

export const GAMES = [
    { id: 'arcade', name: 'Arcade', detail: 'Classic games, played in the browser', href: '/arcade.html', accent: '#d9c7a3' },
    { id: 'solstice', name: 'Solstice', detail: 'First-person arena', href: '/solstice.html', accent: '#a9b8c9' },
];

/**
 * The vestibule screen: a quiet launcher for the existing games. Launching checks the
 * owner session first (the games are behind the same gate as the office), saves the
 * office state for this tab, and navigates. The games themselves are unchanged.
 */
export class GamesScreen {
    constructor({ onLaunch }) {
        this.onLaunch = onLaunch;
        this.message = '';
        this.busy = null;
        this.screen = new CanvasScreen(1920, 1080, (ui) => this.draw(ui));
        this.screen.cursor = true;
    }

    get texture() { return this.screen.texture; }

    async launch(game) {
        if (this.busy) return;
        this.busy = game.id;
        this.message = '';
        this.screen.invalidate();
        let ok = false;
        try {
            const res = await fetch(game.href, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
            ok = res.ok;
        } catch { /* offline */ }
        if (!ok) {
            this.busy = null;
            this.message = 'Your owner session has ended. Unlock Edit Layout on the site, then open the office again.';
            this.screen.invalidate();
            return;
        }
        this.onLaunch(game);
    }

    draw(ui) {
        const { w, h } = ui;
        const g = ui.ctx;
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#121213');
        bg.addColorStop(1, '#09090a');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
        ui.text('GAMES', 140, 190, { size: 30, weight: 600, color: THEME.faint });
        const cw = (w - 280 - 60) / 2, ch = 520, y = 260;
        GAMES.forEach((game, i) => {
            const x = 140 + i * (cw + 60);
            const hover = ui.region('game:' + game.id, x, y, cw, ch, { onClick: () => this.launch(game) });
            ui.rect(x, y, cw, ch, hover ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.035)', 16, hover ? 'rgba(255,255,255,0.22)' : THEME.line);
            ui.rect(x + 56, y + 70, 64, 4, game.accent);
            ui.text(game.name, x + 56, y + 190, { size: 92, weight: 600 });
            ui.text(game.detail, x + 56, y + 260, { size: 32, color: THEME.dim });
            ui.text(this.busy === game.id ? 'Opening…' : 'Play  →', x + 56, y + ch - 70, { size: 34, weight: 500, color: hover ? THEME.text : THEME.dim });
        });
        if (this.message) ui.text(this.message, 140, h - 150, { size: 30, color: '#e0b8a4' });
        ui.text('Click a game to play · E or click away to step back · the games return you here', 140, h - 80, { size: 26, color: THEME.faint });
    }

    update() { return this.screen.render(); }
    dispose() { this.screen.dispose(); }
}
