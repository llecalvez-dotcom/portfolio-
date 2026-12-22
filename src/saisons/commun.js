// État et outils partagés par les quatre saisons (voir index.js)
export const borne = (v, a, b) => Math.max(a, Math.min(b, v));
export const hasard = (a, b) => a + Math.random() * (b - a);
export const TOUR = Math.PI * 2;

// L, H : taille de l'écran · dy : défilement depuis l'image précédente · c2d : canvas plein écran
// clair : couleurs plus soutenues, lisibles sur la page blanche
export const M = { L: 0, H: 0, dpr: 1, dy: 0, clair: false, c2d: null, bords: [], souris: { x: -1e4, y: -1e4, vx: 0, vy: 0, t: 0 } };

// Aléatoire stable par page : la même page garde le même décor
let graine = [...location.pathname].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
export const alea = () => ((graine = (graine * 1664525 + 1013904223) >>> 0) / 4294967296);

const MARGE = 14; // débord du canvas autour d'un bouton

// Bord supérieur d'un bouton ou d'un filet du pied de page, avec un canvas posé dessus.
// Au pied de page, le décor prend toute la largeur de l'écran, pas seulement celle du filet.
// Chaque saison en dérive : composer() place le décor, peindre(ctx, t) le dessine.
export class Bord {
    constructor(cible, hote, pied) {
        this.cible = cible; this.hote = hote; this.pied = pied;
        this.marge = pied ? 0 : MARGE;
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'saison-bord';
        this.canvas.setAttribute('aria-hidden', 'true');
        this.ctx = this.canvas.getContext('2d');
        if (getComputedStyle(hote).position === 'static') hote.style.position = 'relative';
        hote.append(this.canvas);
        this.largeur = 0;
    }
    hauteur() { return 24; } // place nécessaire au-dessus du bord
    mesurer() {
        const w = this.pied ? M.L : this.cible.offsetWidth;
        if (!w || w === this.largeur) return;
        this.largeur = w;
        this.petit = window.innerWidth < 768;
        // Le navigateur limite l'arrondi à la moitié du bouton : même règle ici, pour suivre son trait
        this.r = this.pied ? 0 : Math.min(parseFloat(getComputedStyle(this.cible).borderTopLeftRadius) || 0, w / 2, this.cible.offsetHeight / 2);
        this.retrait = this.r * 0.3; // le décor commence dans l'arrondi
        this.ciel = this.hauteur() + MARGE;
        this.composer();
        this.canvas.width = Math.round((w + this.marge * 2) * M.dpr);
        this.canvas.height = Math.round((this.ciel + this.r + 10) * M.dpr);
        this.canvas.style.width = `${w + this.marge * 2}px`;
        this.canvas.style.height = `${this.canvas.height / M.dpr}px`;
        this.sale = true;
        this.placer();
    }
    // Hauteur du bord à l'abscisse x (0 = haut, > 0 dans l'arrondi)
    arrondi(x) {
        const d = Math.min(x, this.largeur - x), r = this.r;
        return d < r ? r - Math.sqrt(r * r - (r - d) ** 2) : 0;
    }
    // Suit la carte (survol qui la soulève, redimensionnement)
    placer() {
        const c = this.cible.getBoundingClientRect(), o = this.hote.getBoundingClientRect();
        this.gauche = this.pied ? 0 : c.left; this.haut = c.top;
        const t = `translate(${(this.gauche - o.left - this.hote.clientLeft - this.marge).toFixed(1)}px, ${(c.top - o.top - this.hote.clientTop - this.ciel).toFixed(1)}px)`;
        if (t !== this.t) this.canvas.style.transform = this.t = t;
        this.visible = c.top > -40 && c.top < M.H + 60;
    }
    evoluer() {}
    dessiner(t = 0) {
        if (!this.sale || !this.visible) return;
        this.sale = false;
        const { ctx } = this;
        ctx.setTransform(M.dpr, 0, 0, M.dpr, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.translate(this.marge, this.ciel); // origine = coin haut gauche de la carte
        this.peindre(ctx, t);
    }
}

// Particules qui tombent : s'écartent de la souris, suivent le défilement, reviennent en haut.
// Moins nombreuses passé le hero, pour laisser lire. p : { x, y, v, a, p, z, vx, vy, rang, o }
export function chuter(p, dt, t, ample) {
    const { souris: s, L, H } = M, dx = p.x - s.x, dY = p.y - s.y, d2 = dx * dx + dY * dY;
    if (d2 < 8100 && d2 > 1) {
        const d = Math.sqrt(d2), k = (1 - d / 90) * 260 * dt;
        p.vx += (dx / d) * k + s.vx * 0.012 * (1 - d / 90);
        p.vy += (dY / d) * k;
    }
    const frein = Math.exp(-2.2 * dt);
    p.vx *= frein; p.vy *= frein;
    p.x += (Math.sin(t * 0.5 + p.p) * ample + 5 * p.z + p.vx) * dt;
    p.y += (p.v + p.vy) * dt - M.dy * (0.12 + p.z * 0.25);
    if (p.y > H + 14) { p.y -= H + 28; p.x = Math.random() * L; } else if (p.y < -16) p.y += H + 28;
    if (p.x > L + 14) p.x = -12; else if (p.x < -14) p.x = L + 12;
    const densite = window.scrollY < H * 0.8 ? 1 : 0.45;
    p.o += ((p.rang < densite ? p.a : 0) - p.o) * Math.min(1, dt * 1.6);
}
export const particule = (v, dv, a, da) => {
    const z = Math.random();
    return { x: Math.random() * M.L, y: Math.random() * M.H, z, v: v + z * dv, a: a + z * da, p: Math.random() * TOUR, vx: 0, vy: 0, rang: Math.random(), o: 0 };
};
export const nombre = (surface, min, max) => Math.round(borne((M.L * M.H) / surface, min, max));
