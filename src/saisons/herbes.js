// Herbes et fleurs plantées sur un bord : elles se balancent et plient sous la souris.
// Partagé par le printemps (herbe courte + fleurs) et l'été (hautes herbes).
import { Bord, M, TOUR, alea, borne } from './commun.js';

export class Herbes extends Bord {
    // À définir par la saison : hMin, hMax, pas (écart moyen), teintes [pied, pointe], fleurs (part de fleurs)
    hauteur() { return this.reglages().hMax * (this.petit ? 0.75 : 1) + 8; }
    composer() {
        const o = this.reglages(), w = this.largeur, k = this.petit ? 0.75 : 1;
        this.o = o;
        this.brins = [];
        const phase = alea() * TOUR;
        for (let x = this.retrait + 6; x < w - this.retrait - 6; x += o.pas * (0.5 + alea())) {
            // Des touffes séparées par des vides, plutôt qu'une pelouse régulière
            const touffe = 0.5 + 0.5 * Math.sin(x / 47 + phase) * Math.sin(x / 131 + phase * 2);
            if (alea() > 0.25 + touffe * 0.9) continue;
            const fleur = alea() < o.fleurs;
            this.brins.push({
                x, y: this.arrondi(x) + 1, fleur,
                h: (o.hMin + (o.hMax - o.hMin) * (0.25 + 0.75 * touffe) * (0.45 + alea() * 0.55)) * k * (fleur ? 1 : 0.86),
                pli: (alea() - 0.5) * 0.5, a: 0, va: 0, p: alea() * TOUR, e: 0.8 + alea() * 0.7,
                teinte: Math.floor(alea() * o.teintes.length),
                couleur: fleur ? Math.floor(alea() * 4) : null,
                ouvert: 0.4 + alea() * 0.25, repos: 0,
            });
        }
        for (const b of this.brins) b.repos = b.ouvert;
    }
    pointe(b) { // extrémité du brin, dans le repère de la carte
        const a = b.pli + b.a;
        return [b.x + Math.sin(a) * b.h, b.y - Math.cos(a) * b.h];
    }
    evoluer(dt, t) {
        const s = M.souris, mx = s.x - this.gauche, my = s.y - this.haut;
        const pres = my > -this.ciel - 34 && my < 34;
        for (const b of this.brins) {
            const d = mx - b.x;
            let f = Math.sin(t * 1.1 + b.p + b.x * 0.012) * 0.55 + Math.sin(t * 0.37 + b.x * 0.004) * 0.5;
            if (pres && Math.abs(d) < 34) {
                const k = 1 - Math.abs(d) / 34;
                f += -Math.sign(d || 1) * k * 9 + borne(s.vx * 0.05, -26, 26) * k; // s'écarte, puis suit le geste
            }
            b.va += (f - b.a * 26 - b.va * 4.2) * dt;
            b.a = borne(b.a + b.va * dt, -1.15, 1.15);
            if (b.fleur) {
                const v = pres && Math.abs(d) < 70 ? 1 : b.repos;
                b.ouvert += (v - b.ouvert) * dt * (v > b.ouvert ? 3.2 : 0.35);
            }
        }
        this.sale = true;
    }
    peindre(ctx) {
        const { o } = this;
        if (!this.degrades) this.degrades = o.teintes.map(([bas, haut]) => {
            const g = ctx.createLinearGradient(0, 2, 0, -o.hMax);
            g.addColorStop(0, bas); g.addColorStop(1, haut);
            return g;
        });
        for (const b of this.brins) {
            const [x, y] = this.pointe(b), cx = b.x + Math.sin(b.pli) * b.h * 0.25, cy = b.y - b.h * 0.58;
            ctx.fillStyle = this.degrades[b.teinte];
            ctx.beginPath(); // brin effilé
            ctx.moveTo(b.x - b.e, b.y);
            ctx.quadraticCurveTo(cx - b.e * 0.6, cy, x, y);
            ctx.quadraticCurveTo(cx + b.e * 0.6, cy, b.x + b.e, b.y);
            ctx.fill();
            if (b.fleur) fleur(ctx, x, y, b, o.petales[M.clair ? 'jour' : 'nuit'][b.couleur]);
        }
    }
}

function fleur(ctx, x, y, b, couleur) {
    const r = 1.6 + b.ouvert * 3.1, n = 5, a0 = b.p + b.a;
    ctx.fillStyle = couleur;
    for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * TOUR, d = r * 0.62 * b.ouvert;
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.58, r * 0.36, a, 0, TOUR);
        ctx.fill();
    }
    ctx.fillStyle = M.clair ? '#e3b23c' : '#f4dfa6';
    ctx.beginPath(); ctx.arc(x, y, 0.5 + b.ouvert * 0.8, 0, TOUR); ctx.fill();
}
