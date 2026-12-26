// ── Décor de saison ──────────────────────────────────────────────────
// Repris du site de Loon (LOON/saisons). Chargé en différé par Layout.astro, sur toutes les pages.
// Change tout seul avec la date :
//   hiver (déc.–fév.) neige · printemps (mars–mai) fleurs · été (juin–août) lucioles · automne (sept.–nov.) feuilles
// Seul le fichier de la saison en cours est téléchargé.
// Aperçu d'une saison : ajouter ?saison=printemps (hiver, printemps, ete, automne) à l'adresse.
//  · Un canvas plein écran (particules) + un canvas sur chaque élément `data-saison` : « carte » (boutons
//    de la hero) ou « sol » (filet du pied de page).
//  · Rien ne bloque les clics (pointer-events: none). Pause quand l'onglet est caché.
//  · « Mouvement réduit » : décor posé, immobile, sans particules.
//  · Bouton marche/arrêt discret dans le pied de page (mémorisé).
import { M, borne } from './commun.js';
import './saisons.css';

const FICHIERS = {
    hiver: () => import('./hiver.js'),
    printemps: () => import('./printemps.js'),
    ete: () => import('./ete.js'),
    automne: () => import('./automne.js'),
};
const PAR_MOIS = ['hiver', 'hiver', 'printemps', 'printemps', 'printemps', 'ete', 'ete', 'ete', 'automne', 'automne', 'automne', 'hiver'];
const apercu = new URLSearchParams(location.search).get('saison');
const nom = Object.hasOwn(FICHIERS, apercu || '') ? apercu : PAR_MOIS[new Date().getMonth()];

const DECOR = { hiver: 'la neige', printemps: 'les fleurs', ete: 'les lucioles', automne: 'les feuilles' };
const CLE = 'saison';
const calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const racine = document.documentElement;
const { souris } = M;
let saison = null, actif = false, tient = false, raf = 0, avant = 0, defilement = 0, ciel = null, essai = 0;

// ── Thème ────────────────────────────────────────────────────────────
// Pendant le balayage d'un thème à l'autre (`data-wipe`), la page est des deux couleurs à la fois :
// les teintes du thème clair se lisent sur l'une comme sur l'autre.
function suivreTheme() {
    M.clair = racine.dataset.theme !== 'dark' || 'wipe' in racine.dataset;
    M.bords.forEach((b) => { b.sale = true; });
    if (calme) peindreFixe();
}
const theme = new MutationObserver(suivreTheme);

// ── Souris / doigt ───────────────────────────────────────────────────
function bouger(e) {
    const t = performance.now(), dt = Math.max(8, t - souris.t) / 1000;
    const px = souris.x, neuf = t - souris.t > 200;
    const vx = neuf ? 0 : (e.clientX - px) / dt, vy = neuf ? 0 : (e.clientY - souris.y) / dt;
    souris.vx = borne(souris.vx * 0.5 + vx * 0.5, -1400, 1400);
    souris.vy = borne(souris.vy * 0.5 + vy * 0.5, -1400, 1400);
    souris.x = e.clientX; souris.y = e.clientY; souris.t = t;
    if (!neuf) saison.bouger?.(px);
    racine.classList.toggle('saison-main', e.pointerType === 'mouse' && !!saison.prenable?.());
}
function attraper(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !saison.attraper) return;
    souris.x = e.clientX; souris.y = e.clientY;
    if (!(tient = saison.attraper())) return;
    e.preventDefault();
    racine.classList.add('saison-tient');
    const { clientX: x0, clientY: y0 } = e;
    // L'objet peut être au-dessus d'un lien : le lancer ne doit pas l'ouvrir, un simple clic si
    const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    window.addEventListener('click', stop, { capture: true, once: true });
    window.addEventListener('pointerup', (ev) => {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) window.removeEventListener('click', stop, { capture: true });
        const vieux = performance.now() - souris.t > 90;
        saison.lacher(vieux ? 0 : souris.vx, vieux ? 0 : souris.vy);
        tient = false;
        racine.classList.remove('saison-tient');
        setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 50);
    }, { once: true });
}
const sansGlisser = (e) => { if (tient) e.preventDefault(); };
const quitter = () => { souris.x = souris.y = -1e4; souris.t = 0; };

// ── Boucle ───────────────────────────────────────────────────────────
function image(ms) {
    raf = requestAnimationFrame(image);
    const dt = Math.min(0.05, Math.max(0, (ms - avant) / 1000)), t = ms / 1000;
    avant = ms;
    M.dy = window.scrollY - defilement;
    defilement = window.scrollY;
    M.c2d.clearRect(0, 0, M.L, M.H);
    for (const b of M.bords) { b.placer(); if (b.visible) b.evoluer(dt, t); b.dessiner(t); }
    saison.image(dt, t);
    const frein = Math.exp(-6 * dt);
    souris.vx *= frein; souris.vy *= frein;
}
function reprendre() {
    if (raf || !actif || calme || document.hidden) return;
    avant = performance.now();
    defilement = window.scrollY;
    raf = requestAnimationFrame(image);
}
const pause = () => { cancelAnimationFrame(raf); raf = 0; };
const surVisibilite = () => (document.hidden ? pause() : reprendre());
const peindreFixe = () => M.bords.forEach((b) => { b.placer(); b.dessiner(); });

function tailler() {
    M.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = racine.clientWidth, h = window.innerHeight;
    // Sur mobile, la barre d'adresse change la hauteur : ne pas tout ressemer pour ça
    const ressemer = w !== M.L || Math.abs(h - M.H) > 160;
    M.L = w; M.H = h;
    if (ciel) {
        ciel.width = Math.round(w * M.dpr); ciel.height = Math.round(h * M.dpr);
        ciel.style.width = `${w}px`; ciel.style.height = `${h}px`;
        M.c2d.setTransform(M.dpr, 0, 0, M.dpr, 0, 0);
        if (ressemer) saison.semer();
    }
    M.bords.forEach((b) => b.mesurer());
    peindreFixe();
}

const ecoutes = calme ? [[window, 'scroll', peindreFixe, { passive: true }], [window, 'resize', tailler]] : [
    [window, 'resize', tailler],
    [window, 'pointermove', bouger, { passive: true }],
    [window, 'pointerdown', attraper],
    [window, 'dragstart', sansGlisser],
    [window, 'selectstart', sansGlisser],
    [racine, 'pointerleave', quitter],
    [document, 'visibilitychange', surVisibilite],
];

async function demarrer() {
    if (actif) return;
    actif = true;
    const moi = ++essai;
    saison ||= (await FICHIERS[nom]()).default;
    if (!actif || moi !== essai) return; // arrêté (ou relancé) pendant le téléchargement
    if (!calme) {
        ciel = document.createElement('canvas');
        ciel.className = 'saison-ciel';
        ciel.setAttribute('aria-hidden', 'true');
        M.c2d = ciel.getContext('2d');
        document.body.append(ciel);
    }
    // Dans le même bloc que sa cible : le décor des boutons apparaît avec eux, après le bonjour
    M.bords = [...document.querySelectorAll('[data-saison]')].map((cible) =>
        new saison.Bord(cible, cible.closest('.side, footer'), cible.dataset.saison === 'sol'));
    M.bords.forEach((b, i) => b.canvas.style.setProperty('--saison-nom', `saison-${i}`));
    theme.observe(racine, { attributeFilter: ['data-theme', 'data-wipe'] });
    M.L = 0;
    tailler();
    suivreTheme();
    ecoutes.forEach(([cible, ...a]) => cible.addEventListener(...a));
    reprendre();
}
function arreter() {
    if (!actif) return;
    actif = false;
    pause();
    theme.disconnect();
    ecoutes.forEach(([cible, type, f]) => cible.removeEventListener(type, f));
    racine.classList.remove('saison-main', 'saison-tient');
    M.bords.forEach((b) => b.canvas.remove());
    M.bords = [];
    ciel?.remove();
    ciel = M.c2d = null;
    tient = false;
    saison?.vider();
}

// ── Bouton marche / arrêt (pied de page) ─────────────────────────────
const lire = () => { try { return localStorage.getItem(CLE); } catch { return null; } };
let voulu = lire() !== 'non';
const ligne = document.querySelector('.footline');
if (ligne) {
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'saison-bouton';
    const maj = () => { bouton.textContent = `${voulu ? 'Arrêter' : 'Relancer'} ${DECOR[nom]}`; };
    bouton.addEventListener('click', () => {
        voulu = !voulu;
        try { localStorage.setItem(CLE, voulu ? 'oui' : 'non'); } catch { /* stockage bloqué : réglage non mémorisé */ }
        maj();
        voulu ? demarrer() : arreter();
    });
    maj();
    ligne.lastElementChild.before(bouton);
}
if (voulu) demarrer();
