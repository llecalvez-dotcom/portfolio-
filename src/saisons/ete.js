// ── Été : hautes herbes et lucioles ──────────────────────────────────
// Les lucioles clignotent, viennent tourner autour de la souris quand elle est calme
// et se dispersent quand le geste est vif. Certaines se reposent sur les herbes.
import { M, TOUR, borne, hasard, nombre } from './commun.js';
import { Herbes } from './herbes.js';

class Prairie extends Herbes {
    reglages() {
        return { hMin: 9, hMax: this.pied ? 36 : 29, pas: 4.2, fleurs: 0, petales: null,
            teintes: [['#26382f', '#7f9a74'], ['#2c3a2c', '#a9a873'], ['#1f3230', '#5f8479']] };
    }
}

// La nuit, les halos s'additionnent ; sur la page blanche, ils se posent, plus dorés
const LUEURS = {
    nuit: ['rgba(255, 244, 205, 1)', 'rgba(255, 226, 140, 0.95)', 'rgba(244, 205, 105, 0.3)', 'rgba(230, 190, 90, 0)'],
    jour: ['rgba(214, 138, 10, 1)', 'rgba(236, 166, 30, 0.95)', 'rgba(246, 190, 70, 0.32)', 'rgba(250, 205, 100, 0)'],
};
let lucioles = [], halos = null;
function lueur([coeur, anneau, voile, bord]) { // halo pré-dessiné : bien moins coûteux qu'une ombre par luciole
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, coeur); g.addColorStop(0.09, anneau);
    g.addColorStop(0.24, voile); g.addColorStop(1, bord);
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return c;
}
const brinLibre = () => {
    const b = M.bords.filter((o) => o.visible && o.haut > 90 && o.brins.length);
    if (!b.length) return null;
    const o = b[Math.floor(Math.random() * b.length)];
    return { b: o, f: o.brins[Math.floor(Math.random() * o.brins.length)] };
};

export default {
    Bord: Prairie,
    semer() {
        halos ||= { nuit: lueur(LUEURS.nuit), jour: lueur(LUEURS.jour) };
        lucioles = Array.from({ length: nombre(60000, 8, 24) }, () => ({
            x: Math.random() * M.L, y: hasard(0.15, 1) * M.H, vx: 0, vy: 0, p: Math.random() * TOUR, q: Math.random() * TOUR,
            t: hasard(13, 23), rythme: hasard(0.55, 1.1), rang: Math.random(), o: 0, but: null, attente: hasard(2, 14),
        }));
    },
    image(dt, t) {
        const { c2d, souris: s, L, H } = M, vite = Math.hypot(s.vx, s.vy);
        const densite = window.scrollY < H * 0.8 ? 1 : 0.5;
        const halo = M.clair ? halos.jour : halos.nuit;
        c2d.globalCompositeOperation = M.clair ? 'source-over' : 'lighter';
        for (const l of lucioles) {
            l.attente -= dt;
            let ax = Math.sin(t * 0.43 + l.p) * 22 + Math.sin(t * 1.3 + l.q) * 12, ay = Math.cos(t * 0.37 + l.q) * 18 + Math.sin(t * 1.7 + l.p) * 9;
            const dx = s.x - l.x, dy = s.y - l.y, d = Math.hypot(dx, dy) || 1;
            if (d < 210) {
                if (vite > 520 && d < 130) { // dispersion
                    ax -= (dx / d) * 420; ay -= (dy / d) * 420; l.but = null; l.attente = hasard(3, 8);
                } else if (vite < 260 && !(l.but && l.but.pose)) { // orbite curieuse, à distance du curseur
                    const k = 1 - d / 210, r = (d - 46) * 1.5;
                    ax += ((dx / d) * r + (-dy / d) * 60) * (0.4 + k); ay += ((dy / d) * r + (dx / d) * 60) * (0.4 + k);
                }
            } else if (l.attente < 0) { // va se reposer sur un brin, puis repart
                if (l.but) { l.but = null; l.attente = hasard(8, 20); } else { l.but = brinLibre(); l.attente = hasard(9, 18); }
            }
            if (l.but) {
                if (!l.but.b.visible) l.but = null; else {
                    const [x, y] = l.but.b.pointe(l.but.f), gx = l.but.b.gauche + x - l.x, gy = l.but.b.haut + y - l.y;
                    l.but.pose = Math.hypot(gx, gy) < 5;
                    ax = borne(gx * 1.2, -70, 70); ay = borne(gy * 1.2, -70, 70);
                }
            }
            const k = Math.min(1, dt * (l.but ? 3 : 1.7));
            l.vx += (ax - l.vx) * k; l.vy += (ay - l.vy) * k;
            l.x += l.vx * dt; l.y += l.vy * dt - (l.but ? M.dy : M.dy * 0.35);
            if (l.x < -20) l.x = L + 15; else if (l.x > L + 20) l.x = -15;
            if (l.y < -20) l.y += H + 35; else if (l.y > H + 20) l.y -= H + 35;
            l.o += ((l.rang < densite ? 1 : 0) - l.o) * Math.min(1, dt * 1.2);
            const eclat = Math.max(0, Math.sin(t * l.rythme * 2 + l.p)) ** 1.6; // clignote doucement
            c2d.globalAlpha = l.o * (0.1 + 0.8 * eclat);
            const r = l.t * (0.75 + 0.35 * eclat);
            c2d.drawImage(halo, l.x - r, l.y - r, r * 2, r * 2);
        }
        c2d.globalAlpha = 1;
        c2d.globalCompositeOperation = 'source-over';
    },
    vider() { lucioles = []; },
};
