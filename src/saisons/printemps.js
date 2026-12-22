// ── Printemps : fleurs, pétales et papillon ──────────────────────────
// Les fleurs s'ouvrent quand la souris approche ; un geste vif en détache des pétales.
// Le papillon se pose de fleur en fleur et s'envole si on s'approche.
import { M, TOUR, borne, chuter, hasard, nombre, particule } from './commun.js';
import { Herbes } from './herbes.js';

const PETALES = {
    nuit: ['#f2cfdc', '#efe6f2', '#d3c4f4', '#f6dfe4'],
    jour: ['#e796b4', '#cda6de', '#a78be6', '#ef9fae'],
};
class Parterre extends Herbes {
    reglages() {
        return { hMin: 7, hMax: this.pied ? 26 : 23, pas: 5, fleurs: 0.26, petales: PETALES,
            teintes: [['#2f4a3e', '#8fb8a0'], ['#27403a', '#6f9c8b'], ['#3a5344', '#b0c9b2']] };
    }
}

let petales = [], papillon = null;
const petale = (x, y, vx, vy) => ({ ...particule(15, 14, 0.42, 0.33), r: hasard(2.4, 4), c: Math.floor(Math.random() * 4), rot: Math.random() * TOUR, w: hasard(0.5, 1.4), ...(x === undefined ? {} : { x, y, vx, vy, o: 0.8, libre: true, vie: 6 }) });

function peindrePetale(p, t) {
    const { c2d } = M;
    c2d.save();
    c2d.translate(p.x, p.y);
    c2d.rotate(p.rot + Math.sin(t * p.w + p.p) * 0.9);
    c2d.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(t * p.w * 1.3 + p.p))); // tournoie sur lui-même
    c2d.globalAlpha = p.o;
    c2d.fillStyle = PETALES[M.clair ? 'jour' : 'nuit'][p.c];
    c2d.beginPath();
    c2d.moveTo(-p.r, 0);
    c2d.quadraticCurveTo(-p.r * 0.2, -p.r * 0.95, p.r, -p.r * 0.18);
    c2d.quadraticCurveTo(p.r * 0.72, 0, p.r, p.r * 0.18);
    c2d.quadraticCurveTo(-p.r * 0.2, p.r * 0.95, -p.r, 0);
    c2d.fill();
    c2d.restore();
}

// ── Papillon ──
function perchoir(loinDe) {
    const choix = M.bords.filter((b) => b.visible && b.haut > 90).flatMap((b) => b.brins.filter((f) => f.fleur && f.x > 12 && f.x < b.largeur - 12).map((f) => ({ b, f })));
    const loin = choix.filter(({ b, f }) => Math.abs(b.gauche + f.x - loinDe) > 140);
    const liste = loin.length ? loin : choix;
    return liste[Math.floor(Math.random() * liste.length)] || null;
}
function voler(dt, t) {
    const s = M.souris;
    if (!papillon) papillon = { x: M.L * hasard(0.3, 0.9), y: -30, vx: 0, vy: 0, but: null, pose: false, attente: 0, cap: 1 };
    const p = papillon;
    p.y -= p.pose ? 0 : M.dy;
    const but = () => { const [x, y] = p.but.b.pointe(p.but.f); return [p.but.b.gauche + x, p.but.b.haut + y - 3]; };
    if (p.but && !p.but.b.visible) { p.but = null; p.pose = false; }
    if (Math.hypot(p.x - s.x, p.y - s.y) < 62 && (p.pose || p.attente <= 0)) { // dérangé : il s'envole
        p.pose = false; p.but = perchoir(s.x); p.attente = 0.8;
        p.vx = Math.sign(p.x - s.x || 1) * 150; p.vy = -170;
    }
    p.attente -= dt;
    if (p.pose) {
        [p.x, p.y] = but();
        if (p.attente < 0) { p.pose = false; p.but = perchoir(p.x); p.vy = -90; }
    } else {
        if (!p.but) p.but = perchoir(p.x);
        const [bx, by] = p.but ? but() : [M.L * 0.75 + Math.sin(t * 0.3) * 160, M.H * 0.3 + Math.sin(t * 0.5) * 60];
        const dx = bx - p.x, dy = by - p.y, d = Math.hypot(dx, dy) || 1, vit = borne(d * 1.4, 26, 130), flou = Math.min(1, d / 70);
        p.vx += ((dx / d) * vit + Math.sin(t * 2.7) * 70 * flou - p.vx) * Math.min(1, dt * 2.4);
        p.vy += ((dy / d) * vit + Math.sin(t * 4.3) * 85 * flou - p.vy) * Math.min(1, dt * 2.6);
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (Math.abs(p.vx) > 12) p.cap += (Math.sign(p.vx) - p.cap) * Math.min(1, dt * 6);
        if (p.but && d < 5) { p.pose = true; p.attente = hasard(5, 11); }
    }
    const { c2d } = M, bat = p.pose ? 0.35 + 0.3 * Math.sin(t * 1.6) : Math.abs(Math.sin(t * 15));
    c2d.save();
    c2d.translate(p.x, p.y);
    c2d.rotate(borne(p.pose ? 0 : p.vx * 0.002, -0.4, 0.4));
    c2d.globalAlpha = 0.95;
    for (const cote of [-1, 1]) {
        c2d.save();
        c2d.scale(cote * (0.2 + 0.8 * bat), 1);
        const g = c2d.createLinearGradient(0, -6, 8, 5); // ailes irisées, comme l'accent du site
        g.addColorStop(0, '#a9ecf7'); g.addColorStop(0.5, '#9aa6fb'); g.addColorStop(1, '#cdb0fb');
        c2d.fillStyle = g;
        c2d.beginPath();
        c2d.moveTo(0, -1); c2d.bezierCurveTo(2, -8, 9, -8.5, 8.5, -3.5); c2d.bezierCurveTo(8, -0.5, 4, 0.6, 0, 0.4);
        c2d.bezierCurveTo(4, 0.6, 7, 2.5, 5.4, 5.4); c2d.bezierCurveTo(3.6, 7, 1, 4, 0, 1.4);
        c2d.fill();
        c2d.restore();
    }
    c2d.strokeStyle = M.clair ? '#3d4350' : '#e8ebf2'; c2d.lineWidth = 1.1; c2d.lineCap = 'round';
    c2d.beginPath(); c2d.moveTo(0, -2.6); c2d.lineTo(0, 3); c2d.stroke();
    c2d.restore();
}

export default {
    Bord: Parterre,
    semer() { petales = Array.from({ length: nombre(48000, 9, 28) }, () => petale()); papillon = null; },
    image(dt, t) {
        petales = petales.filter((p) => {
            chuter(p, dt, t, 16);
            if (p.libre) { p.vie -= dt; p.o = Math.min(0.8, p.vie * 0.5); if (p.vie <= 0) return false; }
            if (p.o > 0.02) peindrePetale(p, t);
            return true;
        });
        voler(dt, t);
        M.c2d.globalAlpha = 1;
    },
    bouger(px) {
        const s = M.souris;
        if (Math.abs(s.vx) < 260) return;
        for (const b of M.bords) {
            if (!b.visible || s.y < b.haut - b.ciel || s.y > b.haut + 14) continue;
            const a = Math.min(px, s.x) - b.gauche, z = Math.max(px, s.x) - b.gauche;
            for (const f of b.brins) {
                if (!f.fleur || f.x < a || f.x > z || petales.length > 60 || Math.random() > 0.35) continue;
                const [x, y] = b.pointe(f);
                petales.push(petale(b.gauche + x, b.haut + y, s.vx * 0.12 + hasard(-30, 30), hasard(-90, -30)));
            }
        }
    },
    vider() { petales = []; papillon = null; },
};
