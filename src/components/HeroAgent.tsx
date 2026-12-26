import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ParticleAgent, type ParticleAgentHandle, type ParticleIcon } from '@/components/ui/particle-agent';
import SectionDock, { type SectionDockHandle, isDestination } from './SectionDock';
import { monogram, orbitIcons } from './orbitIcons';
import { focusSection, goToSection, linkedSection, nameSection } from './sectionNav';

const GREETING = ['Bonjour'];
/** Les séries d'icônes des boutons, préparées à l'avance pour que le survol soit immédiat. */
const ORBIT_SETS = Object.values(orbitIcons);

/** Début et fin du défilement, en secondes après le clic. */
const SCROLL_START = 0.3;
const SCROLL_END = 1.4;
/** Carte de contact : marges minimales avec le haut et le bas de l'écran (le coussin de billes dépasse un peu), en pixels, et durée de son effacement, en ms. */
const CARD_TOP = 24;
const CARD_BOTTOM = 24;
const CARD_HIDE = 350;

/** Le thème est porté par `data-theme` sur <html> (voir Layout.astro). */
function watchTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

/**
 * Les logos de la hero : ils tournent en anneau autour du monogramme et se penchent vers
 * le curseur sur tout le bloc `[data-hero]`, y compris au-dessus du texte. Quand
 * un lien portant `data-agent-icons` est survolé ou reçoit le focus, ils se
 * transforment en ceux de cette série et le restent ; `data-icons`, sur la hero, dit laquelle.
 *
 * À l'arrivée sur le site, les billes écrivent d'abord « Bonjour » au milieu de l'écran, puis
 * partent vers la droite former les logos. C'est le script en tête de la hero (index.astro) qui le décide en posant
 * `data-intro` ; tant que l'attribut est là, les textes latéraux attendent.
 */
export default function HeroAgent() {
  const box = useRef<HTMLDivElement>(null);
  const figure = useRef<ParticleAgentHandle>(null);
  const dock = useRef<SectionDockHandle>(null);
  const [icons, setIcons] = useState<readonly ParticleIcon[]>(orbitIcons.projets);
  const [greeting, setGreeting] = useState(() =>
    document.querySelector<HTMLElement>('[data-hero]')?.dataset.intro ? GREETING : undefined,
  );
  const ink = useSyncExternalStore(watchTheme, () =>
    document.documentElement.dataset.theme === 'dark' ? 'white' : 'black',
  );

  const endGreeting = useCallback(() => {
    setGreeting(undefined);
    document.querySelector('[data-hero]')?.removeAttribute('data-intro');
  }, []);

  useEffect(() => {
    const hero = box.current?.closest<HTMLElement>('[data-hero]');
    const agent = box.current?.firstElementChild;
    if (!hero || !agent) return;
    const controller = new AbortController();
    const { signal } = controller;

    if (hero.dataset.intro) {
      hero.dataset.intro = 'playing';
      // Un clic ou une navigation au clavier passe l'introduction.
      hero.addEventListener('pointerdown', endGreeting, { signal, once: true });
      hero.addEventListener('focusin', endGreeting, { signal, once: true });
    }

    hero.addEventListener('pointermove', (event) => {
      // Les événements déjà reçus par la figure n'ont pas à être relayés.
      if (!event.isTrusted || agent.contains(event.target as Node)) return;
      const { clientX, clientY, pointerType } = event;
      agent.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX, clientY, pointerType }));
    }, { signal });
    hero.addEventListener('pointerleave', () => {
      // React déduit onPointerLeave d'un pointerout sans cible liée.
      agent.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
    }, { signal });

    // Le dernier bouton survolé garde la main, même quand on le quitte.
    const show = (series = 'projets') => {
      hero.dataset.icons = series;
      setIcons(orbitIcons[series]);
    };
    show();
    for (const link of hero.querySelectorAll<HTMLElement>('[data-agent-icons]')) {
      const enter = () => show(link.dataset.agentIcons);
      link.addEventListener('pointerenter', (event) => {
        if (event.pointerType !== 'touch') enter();
      }, { signal });
      link.addEventListener('focus', () => {
        if (link.matches(':focus-visible')) enter();
      }, { signal });
    }

    // La carte de contact : les logos se transforment en carte, sur place, et se
    // reforment quand on la ferme. Rien d'autre ne bouge dans la page.
    // `data-card` vaut « opening », « open » ou « closing » ; absent, la carte est fermée.
    const card = document.querySelector<HTMLElement>('#coordonnees');
    const opener = hero.querySelector<HTMLElement>('[data-agent-card]');
    let hiding = 0;
    signal.addEventListener('abort', () => clearTimeout(hiding));
    const placeCard = () => {
      if (!card) return;
      // Centrée sur l'anneau des logos, décalée seulement si elle sort de l'écran.
      card.style.setProperty('--shift', '0px');
      const { top, bottom } = card.getBoundingClientRect();
      const shift = Math.max(CARD_TOP - top, Math.min(0, window.innerHeight - CARD_BOTTOM - bottom));
      card.style.setProperty('--shift', `${shift}px`);
    };
    const openCard = () => {
      if (!card) return;
      clearTimeout(hiding);
      card.hidden = false;
      // Au doigt, il n'y a pas eu de survol.
      show('contact');
      placeCard();
      hero.dataset.card = 'opening';
      // Le fond d'abord, sous les billes ; le contenu quand elles l'ont dessiné.
      card.dataset.state = 'forming';
      const reveal = () => { card.dataset.state = 'shown'; };
      const rest = () => { hero.dataset.card = 'open'; };
      if (!figure.current?.become({ target: card, onArrive: reveal, onRest: rest })) {
        // Sans les billes, qui en font le volume, la carte a un simple contour.
        card.dataset.plain = '';
        reveal();
        rest();
      }
      card.focus({ preventScroll: true });
    };
    const closeCard = () => {
      if (!card || !hero.dataset.card || hero.dataset.card === 'closing') return;
      if (card.contains(document.activeElement)) opener?.focus({ preventScroll: true });
      hero.dataset.card = 'closing';
      const rest = () => { delete hero.dataset.card; };
      if (!figure.current?.resume({ target: card, onRest: rest })) rest();
      delete card.dataset.state;
      hiding = window.setTimeout(() => { card.hidden = true; }, CARD_HIDE);
    };
    card?.querySelector('button')?.addEventListener('click', closeCard, { signal });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeCard();
    }, { signal });
    document.addEventListener('pointerdown', (event) => {
      // Le bouton « Me contacter » ouvre et ferme lui-même la carte.
      const target = event.target as Node;
      if (!card?.contains(target) && !opener?.contains(target)) closeCard();
    }, { signal });
    // Sur mobile, la barre d'adresse change la hauteur pendant le défilement : seule la largeur compte.
    let width = window.innerWidth;
    window.addEventListener('resize', () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      if (!hero.dataset.card) return;
      placeCard();
      figure.current?.reform();
    }, { signal });

    const goTo = (id: 'projets' | 'parcours' | 'contact') => {
      const section = document.getElementById(id)!;
      const destination = dock.current?.destination(id);
      const root = document.documentElement;
      const from = window.scrollY;
      const margin = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
      const to = Math.max(0, Math.min(
        root.scrollHeight - root.clientHeight,
        from + section.getBoundingClientRect().top - margin,
      ));
      let reached = false;
      const trip = new AbortController();
      // Carte ouverte : les billes partent directement d'elle.
      closeCard();
      const started = !!destination && !!figure.current?.travel({
        ...destination,
        panel: section.querySelector<HTMLElement>('.poster'),
        onFrame(seconds) {
          if (reached) return;
          const t = Math.min(1, Math.max(0, (seconds - SCROLL_START) / (SCROLL_END - SCROLL_START)));
          const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
          window.scrollTo({ top: from + (to - from) * eased, behavior: 'instant' });
          if (t < 1) return;
          reached = true;
          focusSection(id);
        },
        onDone() {
          trip.abort();
          delete hero.dataset.travel;
          // Trajet coupé avant l'arrivée (fenêtre redimensionnée) : le lien mène quand même à sa section.
          if (!reached) section.scrollIntoView();
        },
      });
      if (!started) {
        goToSection(id);
        return;
      }
      delete hero.dataset.card;
      hero.dataset.travel = id;
      // Avant de défiler : le bouton Retour doit ramener ici, pas à la section.
      nameSection(id, 'push');
      // Une fois la section atteinte, le visiteur reprend la main : on n'insiste pas. Avant, non :
      // l'inertie d'un trackpad ou un doigt qui glisse à peine annulerait le clic.
      for (const type of ['wheel', 'touchmove', 'keydown']) {
        window.addEventListener(type, () => { if (reached) figure.current?.endTravel(); }, { signal: trip.signal, passive: true });
      }
    };

    document.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const found = linkedSection(event.target);
      if (!found) return;
      const { link, section: { id } } = found;
      if (link.closest('.section-dock') || link.dataset.poster || !isDestination(id)) return;
      if ('travel' in hero.dataset) return event.preventDefault();
      if (card && link === opener) {
        event.preventDefault();
        endGreeting();
        if (hero.dataset.card && hero.dataset.card !== 'closing') closeCard();
        else openCard();
        return;
      }
      // Sans figure à l'écran, ou sans animations, le lien agit normalement.
      const { top, bottom, height } = box.current!.getBoundingClientRect();
      const visible = Math.min(bottom, window.innerHeight) - Math.max(top, 0);
      if (visible < height * 0.4 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      event.preventDefault();
      endGreeting();
      // Une image plus tard : le menu mobile s'est refermé, les mesures sont justes.
      requestAnimationFrame(() => goTo(id));
    }, { signal });

    return () => controller.abort();
  }, [endGreeting]);

  return (
    <div ref={box} className="absolute inset-0">
      <ParticleAgent
        ref={figure}
        ink={ink}
        iconsOnly
        center={monogram}
        icons={greeting ? undefined : icons}
        prepare={ORBIT_SETS}
        greeting={greeting}
        greetingCentered
        onGreetingEnd={endGreeting}
        className="absolute inset-0"
      />
      <SectionDock ref={dock} box={box} figure={figure} endGreeting={endGreeting} />
    </div>
  );
}
