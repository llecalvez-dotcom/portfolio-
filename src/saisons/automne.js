// ── Automne : feuilles cuivrées ──────────────────────────────────────
// Un tapis de feuilles repose sur les bords. La souris les balaie : elles s'envolent,
// tournoient et tombent. De nouvelles feuilles viennent peu à peu combler les vides.
import { Bord, M, TOUR, alea, borne, chuter, hasard, nombre, particule } from './commun.js';

const TEINTES = [['#e3b57c', '#9a5c2c'], ['#d08a52', '#7d3f22'], ['#e6cc92', '#a8803c'], ['#b5654a', '#642c22'], ['#cfc0a8', '#857257']];
const COTE = 40; // taille des vignettes (dessinées une fois, puis tournées)
let vignettes = [], tombantes = [], envolees = [];

// Deux silhouettes : feuille simple nervurée et éventail de ginkgo
function vignette([clair, sombre], ginkgo) {
    const c = document.createElement('canvas');
    c.width = c.height = COTE * 2;
    const x = c.getContext('2d');
    x.scale(2, 2); x.translate(COTE / 2, COTE / 2);
    const g = x.createLinearGradient(-14, -10, 14, 10); // reflet métallique
    g.addColorStop(0, sombre); g.addColorStop(0.42, clair); g.addColorStop(0.58, clair); g.addColorStop(1, sombre);
    x.fillStyle = g; x.strokeStyle = sombre; x.lineCap = 'round';
    x.beginPath();
    if (ginkgo) {
        x.moveTo(-10, 0);
        x.bezierCurveTo(-3, -3, 2, -13, 9, -13); x.quadraticCurveTo(13, -7, 12, -1.5); x.lineTo(7, 0);
        x.lineTo(12, 1.5); x.quadraticCurveTo(13, 7, 9, 13); x.bezierCurveTo(2, 13, -3, 3, -10, 0);
    } else {
        x.moveTo(-13, 0); x.bezierCurveTo(-7, -9, 5, -9, 15, 0); x.bezierCurveTo(5, 9, -7, 9, -13, 0);
    }
    x.fill();
    x.lineWidth = 1; x.beginPath(); x.moveTo(-18, 1.5); x.quadraticCurveTo(-13, 0, -9, 0);
    if (ginkgo) for (const a of [-9, -5, 5, 9]) { x.moveTo(-8, 0); x.lineTo(9, a); }
    else { x.lineTo(13, 0); for (const k of [-5, 1, 7]) { x.moveTo(k, 0); x.lineTo(k + 4, -3.8); x.moveTo(k, 0); x.lineTo(k + 4, 3.8); } }
    x.globalAlpha = 0.6; x.stroke();
    return c;
}
const preparer = () => { if (!vignettes.length) vignettes = TEINTES.flatMap((t) => [vignette(t), vignette(t), vignette(t, true)]); };
function poser(ctx, f, x, y, rot, plat) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, plat);
    const s = f.s * COTE;
    ctx.drawImage(vignettes[f.v], -s / 2, -s / 2, s, s);
    ctx.restore();
}

class Tapis extends Bord {
    hauteur() { return 26; }
    composer() {
        preparer();
        this.feuilles = [];
        const w = this.largeur, phase = alea() * TOUR;
        for (let x = this.retrait + 8; x < w - this.retrait - 8; x += 4 + alea() * 6) {
            const tas = 0.5 + 0.5 * Math.sin(x / 58 + phase) * Math.cos(x / 143 + phase); // petits tas et creux
            if (alea() > 0.3 + tas) continue;
            this.feuilles.push({ x, y: this.arrondi(x) - 1 - alea() * tas * (this.petit ? 6 : 10), v: Math.floor(alea() * vignettes.length),
                s: 0.3 + alea() * 0.17, rot: (alea() - 0.5) * 1.5 + (alea() < 0.5 ? Math.PI : 0), plat: 0.55 + alea() * 0.4, absent: 0 });
        }
        this.feuilles.sort((a, b) => a.y - b.y);
    }
    evoluer(dt) {
        for (const f of this.feuilles) {
            if (!f.absent) continue;
            f.absent -= dt;
            if (f.absent <= 0 && !f.route) { // une nouvelle feuille part du haut vers la place vide
                f.absent = 1e6; f.route = true;
                envolees.push({ ...f, x: this.gauche + f.x + hasard(-60, 60), y: Math.max(-20, this.haut - hasard(150, 260)), vx: 0, vy: 20, w: hasard(-2, 2), p: Math.random() * TOUR, retour: { b: this, f }, o: 0 });
            }
        }
    }
    peindre(ctx) { for (const f of this.feuilles) if (!f.absent) poser(ctx, f, f.x, f.y, f.rot, f.plat); }
}

const feuille = () => ({ ...particule(20, 20, 0.4, 0.4), v: Math.floor(Math.random() * vignettes.length), s: hasard(0.24, 0.42), rot: Math.random() * TOUR, w: hasard(0.5, 1.3) });

export default {
    Bord: Tapis,
    semer() { preparer(); tombantes = Array.from({ length: nombre(72000, 6, 18) }, feuille); envolees = []; },
    image(dt, t) {
        const { c2d } = M;
        for (const f of tombantes) {
            chuter(f, dt, t, 30);
            if (f.o < 0.02) continue;
            c2d.globalAlpha = f.o;
            poser(c2d, f, f.x, f.y, f.rot + Math.sin(t * f.w + f.p) * 1.1, 0.25 + 0.75 * Math.abs(Math.cos(t * f.w * 1.2 + f.p)));
        }
        envolees = envolees.filter((f) => {
            f.y -= M.dy;
            f.o = Math.min(1, f.o + dt * 3);
            if (f.retour) { // descend en se balançant jusqu'à sa place
                const { b, f: place } = f.retour, bx = b.gauche + place.x, by = b.haut + place.y, reste = by - f.y;
                if (!b.visible || reste < 1.5) { place.absent = 0; place.route = false; b.sale = true; return false; }
                const k = borne(reste / 90, 0, 1);
                f.y += borne(reste * 1.5, 10, 62) * dt;
                f.x += (bx + Math.sin(t * 1.9 + f.p) * 24 * k - f.x) * Math.min(1, dt * 3);
                c2d.globalAlpha = f.o;
                poser(c2d, f, f.x, f.y, f.rot + Math.sin(t * 1.9 + f.p) * k, f.plat + (0.3 + 0.7 * Math.abs(Math.cos(t * 2.2 + f.p)) - f.plat) * k);
                return true;
            }
            f.vx *= Math.exp(-1.5 * dt); f.vy += (75 - f.vy) * Math.min(1, dt * 1.5);
            f.x += (f.vx + Math.sin(t * 2.4 + f.p) * 38) * dt; f.y += f.vy * dt; f.rot += f.w * dt; f.w *= Math.exp(-0.5 * dt);
            f.vie -= dt; // s'estompe en tombant, pour ne pas gêner la lecture
            if (f.vie <= 0) return false;
            c2d.globalAlpha = Math.min(1, f.vie / 1.4);
            poser(c2d, f, f.x, f.y, f.rot, 0.25 + 0.75 * Math.abs(Math.cos(t * 3 + f.p)));
            return f.y < M.H + 20 && f.x > -30 && f.x < M.L + 30;
        });
        c2d.globalAlpha = 1;
    },
    bouger(px) {
        const s = M.souris, vite = Math.hypot(s.vx, s.vy);
        if (vite < 40) return;
        for (const b of M.bords) {
            if (!b.visible || s.y < b.haut - 26 || s.y > b.haut + 12) continue;
            const a = Math.min(px, s.x) - b.gauche - 9, z = Math.max(px, s.x) - b.gauche + 9;
            for (const f of b.feuilles) {
                if (f.absent || f.x < a || f.x > z || envolees.length > 70) continue;
                f.absent = hasard(5, 16); b.sale = true;
                envolees.push({ ...f, x: b.gauche + f.x, y: b.haut + f.y, vx: borne(s.vx * hasard(0.2, 0.5), -420, 420) + hasard(-25, 25), vy: -hasard(60, 170) + borne(s.vy * 0.15, -120, 60), w: hasard(-7, 7), p: Math.random() * TOUR, o: 1, vie: hasard(2, 3.4) });
            }
        }
    },
    vider() { tombantes = []; envolees = []; },
};
