// ── Hiver : la neige ─────────────────────────────────────────────────
// Flocons fins ; congères que la souris creuse ; en poussant, une boule se forme,
// grossit, roule et tombe. On peut l'attraper et la lancer.
import { Bord, M, alea, borne, chuter, nombre, particule } from './commun.js';

// Sur la page blanche, la neige se lit par ses ombres bleutées
const NEIGE = {
    nuit: { flocon: '#eef1f5', congere: ['#f3f5f8', '#d9dde3', '#a9b0ba'], boule: ['#fbfcfd', '#dde1e7', '#98a0ac'] },
    jour: { flocon: '#8e9bb0', congere: ['#e4e8ee', '#d8dee6', '#a3adbb'], boule: ['#f6f8fa', '#dbe1e9', '#929cab'] },
};
const neige = () => (M.clair ? NEIGE.jour : NEIGE.nuit);
const degrader = (g, [a, b, c]) => { g.addColorStop(0, a); g.addColorStop(0.6, b); g.addColorStop(1, c); return g; };

const PAS = 3;        // largeur d'une colonne de neige (px)
const BOULE_MAX = 17;
let flocons = [], miettes = [], boules = [], tenue = null;

class Congere extends Bord {
    hauteur() {
        const w = this.cible.offsetWidth;
        this.hMax = this.pied ? (this.petit ? 13 : 20) : borne(w * 0.045, 11, this.petit ? 15 : 21);
        return this.hMax;
    }
    composer() {
        const w = this.largeur, { hMax } = this;
        this.n = Math.floor((w - this.retrait * 2) / PAS) + 1;
        this.base = new Float32Array(this.n);     // bord de la carte (0 = haut, > 0 dans l'arrondi)
        this.cible0 = new Float32Array(this.n);   // relief d'origine
        const ondes = (this.pied ? [[520, 0.22], [210, 0.16], [96, 0.05]] : [[230, 0.2], [104, 0.14], [52, 0.03]]).map(([l, a]) => [l * (0.8 + alea() * 0.5), a, alea() * 6.28]);
        const creux = this.retrait + (w - this.retrait * 2) * (0.18 + alea() * 0.6);
        for (let i = 0; i < this.n; i++) {
            const x = this.retrait + i * PAS;
            this.base[i] = this.arrondi(x);
            let k = 0.62;
            for (const [l, a, p] of ondes) k += a * Math.sin((x / l) * 6.28 + p);
            k *= 1 - 0.6 * Math.exp(-(((x - creux) / 30) ** 2));
            const d = Math.min(i, this.n - 1 - i) * PAS, R = this.pied ? 0 : 16;
            if (d < R) k *= Math.sqrt(1 - (1 - d / R) ** 2);
            this.cible0[i] = Math.max(0, borne(k, 0.12, 1) * hMax * (d === 0 && R ? 0 : 1));
        }
        this.h = Float32Array.from(this.cible0);
    }
    colonne(x) { return Math.round((x - this.gauche - this.retrait) / PAS); }
    sol(x) { // hauteur de la surface à l'écran, ou null hors de la congère
        const i = this.colonne(x);
        return i < 0 || i >= this.n ? null : this.haut + this.base[i] - this.h[i];
    }
    creuser(x, rayon, force) { // retire de la neige, renvoie le volume retiré
        const c = this.colonne(x), n = Math.ceil(rayon / PAS);
        let v = 0;
        for (let i = Math.max(0, c - n); i <= Math.min(this.n - 1, c + n); i++) {
            const k = 1 - ((i - c) / (n + 1)) ** 2, q = Math.min(this.h[i], this.h[i] * force * k);
            this.h[i] -= q; v += q * PAS;
        }
        if (v > 0.5) { this.sale = this.bouge = true; }
        return v;
    }
    deposer(x, volume) {
        const c = this.colonne(x), n = 5;
        for (let i = Math.max(0, c - n); i <= Math.min(this.n - 1, c + n); i++) {
            this.h[i] = Math.min(this.ciel - 4, this.h[i] + (volume / (PAS * n)) * Math.max(0, 1 - Math.abs(i - c) / n));
        }
        this.sale = this.bouge = true;
    }
    evoluer(dt) {
        if (!this.bouge) return;
        // La neige s'éboule quand la pente est trop raide, puis se reforme très lentement
        for (let p = 0; p < 2; p++) for (let i = 1; i < this.n; i++) {
            const d = this.h[i] - this.h[i - 1], trop = Math.abs(d) - 2.6;
            if (trop > 0) { const m = Math.sign(d) * trop * 0.25; this.h[i] -= m; this.h[i - 1] += m; }
        }
        let ecart = 0;
        for (let i = 0; i < this.n; i++) {
            const d = this.cible0[i] - this.h[i];
            this.h[i] += borne(d, -0.6 * dt, 0.6 * dt);
            ecart = Math.max(ecart, Math.abs(d));
        }
        this.bouge = ecart > 0.05;
        this.sale = true;
    }
    peindre(ctx) {
        const { h, base, n } = this;
        ctx.translate(this.retrait, 0);
        // Sur un bouton, la neige repose sur le trait sans le cacher ; au sol, son dessous est un peu irrégulier
        const dessous = (i) => base[i] + (this.pied ? Math.min(1, h[i] / 5) * (1.1 + 0.65 * Math.sin(i * 0.19 + this.largeur)) : 0.8);
        ctx.beginPath();
        ctx.moveTo(0, base[0]);
        for (let i = 0; i < n - 1; i++) {
            const x = i * PAS, y = base[i] - h[i], y2 = base[i + 1] - h[i + 1];
            ctx.quadraticCurveTo(x, y, x + PAS / 2, (y + y2) / 2);
        }
        ctx.lineTo((n - 1) * PAS, base[n - 1]);
        for (let i = n - 1; i >= 0; i--) ctx.lineTo(i * PAS, dessous(i));
        ctx.closePath();
        ctx.fillStyle = degrader(ctx.createLinearGradient(0, -this.hMax, 0, 8), neige().congere);
        ctx.fill();
        // Modelé (versants à l'ombre) puis grain, limités à la neige déjà peinte
        ctx.globalCompositeOperation = 'source-atop';
        const ombre = ctx.createLinearGradient(0, 0, (n - 1) * PAS, 0);
        for (let i = 0; i < n; i += 5) {
            const a = Math.max(0, i - 7), b = Math.min(n - 1, i + 7);
            const pente = (h[a] - h[b]) / ((b - a) * PAS);
            ombre.addColorStop(i / (n - 1), `rgba(92, 102, 120, ${borne(pente * 0.8, 0, 0.26).toFixed(3)})`);
        }
        ctx.fillStyle = ombre;
        ctx.fillRect(-20, -this.ciel, this.largeur + 40, this.ciel + 40);
        ctx.fillStyle = motifGrain(ctx);
        ctx.fillRect(-20, -this.ciel, this.largeur + 40, this.ciel + 40);
    }
}

let tuile;
function motifGrain(ctx) {
    if (!tuile) {
        tuile = document.createElement('canvas');
        tuile.width = tuile.height = 96;
        const t = tuile.getContext('2d');
        for (let i = 0; i < 620; i++) {
            t.fillStyle = i % 3 ? 'rgba(70, 80, 98, 0.13)' : 'rgba(255, 255, 255, 0.4)';
            t.fillRect(Math.random() * 96, Math.random() * 96, 1, 1);
        }
    }
    return ctx.createPattern(tuile, 'repeat');
}

function emietter(x, y, n, vx) {
    for (let i = 0; i < n && miettes.length < 50; i++) {
        miettes.push({ x: x + (Math.random() - 0.5) * 12, y, vx: vx * 0.18 + (Math.random() - 0.5) * 90, vy: -50 - Math.random() * 110, r: 0.8 + Math.random() * 1.8, vie: 1 });
    }
}

// ── Boules ───────────────────────────────────────────────────────────
function creerBoule(x, y, vx, c) {
    if (boules.length >= 3) return null;
    const b = { x, y, r: 3, vx, vy: 0, angle: 0, c, age: 0, bosses: Array.from({ length: 9 }, () => 0.93 + Math.random() * 0.12) };
    boules.push(b);
    return b;
}
function rouler(b, dt) {
    b.age += dt;
    if (b === tenue) {
        b.vx = M.souris.vx; b.vy = M.souris.vy; b.x = M.souris.x; b.y = M.souris.y; b.c = null; b.age = 0;
    } else if (b.c) { // posée sur une congère
        b.x += b.vx * dt;
        const s = b.c.sol(b.x);
        if (s === null) { b.c = null; b.vy = 0; } else {
            const g = b.c.sol(b.x - 6) ?? s, d = b.c.sol(b.x + 6) ?? s;
            b.vx += borne((d - g) / 12, -0.8, 0.8) * 160 * dt;
            b.vx *= Math.exp(-1.1 * dt);
            b.y = s - b.r * 0.86;
        }
    } else { // en l'air
        b.vy += 1500 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.vy > 0) for (const c of M.bords) {
            const s = c.visible ? c.sol(b.x) : null;
            if (s !== null && b.y + b.r > s && b.y + b.r - b.vy * dt < s + 10) {
                emietter(b.x, s - 2, 6, b.vx);
                c.deposer(b.x, b.r * 2);
                if (b.vy > 420) { b.vy *= -0.24; b.y = s - b.r; } else { b.c = c; b.vy = 0; }
                break;
            }
        }
    }
    b.angle += (b.vx * dt) / b.r;
    if (b.age > 9) b.r -= 3 * dt; // une boule oubliée finit par fondre
    return b.r > 1.5 && b.y < M.H + 60 && b.x > -60 && b.x < M.L + 60;
}
function peindreBoule(b) {
    M.c2d.save();
    M.c2d.translate(b.x, b.y);
    M.c2d.rotate(b.angle);
    M.c2d.beginPath();
    const n = b.bosses.length, p = (i) => { const a = (i / n) * 6.283, r = b.r * b.bosses[i % n]; return [Math.cos(a) * r, Math.sin(a) * r]; };
    let [x0, y0] = p(0), [x1, y1] = p(1);
    M.c2d.moveTo((x0 + x1) / 2, (y0 + y1) / 2);
    for (let i = 1; i <= n; i++) { const [a, d] = p(i), [e, f] = p(i + 1); M.c2d.quadraticCurveTo(a, d, (a + e) / 2, (d + f) / 2); }
    M.c2d.closePath();
    M.c2d.rotate(-b.angle); // la lumière vient toujours d'en haut à gauche
    M.c2d.fillStyle = degrader(M.c2d.createRadialGradient(-b.r * 0.35, -b.r * 0.45, b.r * 0.1, 0, 0, b.r * 1.15), neige().boule);
    M.c2d.fill();
    M.c2d.restore();
}

const sousSouris = () => boules.find((b) => Math.hypot(b.x - M.souris.x, b.y - M.souris.y) < b.r + 6);

export default {
    Bord: Congere,
    semer() {
        flocons = Array.from({ length: nombre(17000, 22, 90) }, () => {
            const f = particule(13, 24, 0.2, 0.5);
            f.r = (0.9 + f.z * 1.5) / 2 + 0.25;
            return f;
        });
    },
    image(dt, t) {
        const { c2d } = M;
        c2d.fillStyle = neige().flocon;
        for (const f of flocons) {
            chuter(f, dt, t, 7);
            if (f.o < 0.02) continue;
            c2d.globalAlpha = f.o;
            c2d.beginPath(); c2d.arc(f.x, f.y, f.r, 0, 6.283); c2d.fill();
        }
        miettes = miettes.filter((m) => {
            m.vy += 620 * dt; m.x += m.vx * dt; m.y += m.vy * dt; m.vie -= dt * 1.5;
            if (m.vie <= 0) return false;
            c2d.globalAlpha = Math.min(1, m.vie * 2);
            c2d.beginPath(); c2d.arc(m.x, m.y, m.r, 0, 6.283); c2d.fill();
            return true;
        });
        c2d.globalAlpha = 1;
        boules = boules.filter((b) => rouler(b, dt));
        boules.forEach(peindreBoule);
    },
    bouger(px) {
        if (tenue) return;
        const { souris } = M;
        for (const c of M.bords) {
            if (!c.visible) continue;
            // Pas intermédiaires : un geste rapide creuse sans laisser de trous
            const pas = borne(Math.ceil(Math.abs(souris.x - px) / 8), 1, 40);
            for (let k = 1; k <= pas; k++) {
                const x = px + ((souris.x - px) * k) / pas, s = c.sol(x);
                if (s === null || souris.y < s - 5 || souris.y > c.haut + 12) continue;
                const v = c.creuser(x, 11, 0.55);
                if (v < 4) continue;
                const sens = Math.sign(souris.vx) || 1;
                let b = boules.find((o) => o.c === c && Math.abs(o.x - x) < o.r + 24);
                if (!b && v > 14 && Math.abs(souris.vx) > 90) b = creerBoule(x + sens * 10, s, souris.vx * 0.5, c);
                if (b) b.r = Math.min(BOULE_MAX, Math.sqrt(b.r * b.r + v * 0.2));
                if (Math.random() < 0.3) emietter(x, s, 2, souris.vx);
            }
        }
        // Pousser une boule d'un geste vif ; s'en approcher doucement permet de l'attraper
        if (Math.abs(souris.vx) > 220) for (const b of boules) {
            const d = b.x - souris.x;
            if (Math.abs(d) < b.r + 8 && Math.abs(souris.y - b.y) < b.r + 14 && Math.sign(souris.vx) === Math.sign(d || 1)) {
                b.vx = borne(souris.vx * 0.6, -420, 420); b.age = 0;
            }
        }
    },
    prenable: () => !!sousSouris(),
    attraper() { return !!(tenue = sousSouris() || null); },
    lacher(vx, vy) {
        if (tenue) { tenue.vx = borne(vx * 0.8, -1000, 1000); tenue.vy = borne(vy * 0.8, -1000, 700); }
        tenue = null;
    },
    vider() { flocons = []; miettes = []; boules = []; tenue = null; },
};
