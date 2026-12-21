import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ParticleAgent, type ParticleAgentHandle, type ParticleAgentState, type ParticleIcon } from '@/components/ui/particle-agent';
import SectionDock, { type SectionDockHandle, isDestination } from './SectionDock';
import { orbitIcons } from './orbitIcons';

const GREETING = ['Bonjour', 'Hello'];
/** Les séries d'icônes des boutons, préparées à l'avance pour que le survol soit immédiat. */
const ORBIT_SETS = Object.values(orbitIcons);

/** Début et fin du défilement, en secondes après le clic. */
const SCROLL_START = 0.3;
const SCROLL_END = 1.4;
/** Le temps de passer d'un bouton à l'autre sans que les icônes se rangent, en ms. */
const LEAVE_DELAY = 200;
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
 * Relie la figure à la hero : elle suit le curseur sur tout le bloc
 * `[data-hero]`, y compris au-dessus du texte, et change d'état quand un lien
 * portant `data-agent-state` est survolé ou reçoit le focus ; une partie
 * de ses billes forme alors les icônes nommées par `data-agent-icons`.
 *
 * À l'arrivée sur le site, les particules écrivent d'abord « Bonjour », puis
 * « Hello ». C'est le script en tête de la hero (index.astro) qui le décide en posant
 * `data-intro` ; tant que l'attribut est là, les textes latéraux attendent.
 */
export default function HeroAgent() {
  const box = useRef<HTMLDivElement>(null);
  const figure = useRef<ParticleAgentHandle>(null);
  const dock = useRef<SectionDockHandle>(null);
  const [state, setState] = useState<ParticleAgentState>('idle');
  const [icons, setIcons] = useState<readonly ParticleIcon[]>();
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

    let active: HTMLElement | undefined;
    let leaving = 0;
    signal.addEventListener('abort', () => clearTimeout(leaving));
    for (const link of hero.querySelectorAll<HTMLElement>('[data-agent-state]')) {
      const enter = () => {
        clearTimeout(leaving);
        active = link;
        setState(link.dataset.agentState as ParticleAgentState);
        setIcons(orbitIcons[link.dataset.agentIcons ?? '']);
      };
      const leave = () => {
        if (active !== link) return;
        clearTimeout(leaving);
        leaving = window.setTimeout(() => {
          active = undefined;
          setState('idle');
          setIcons(undefined);
        }, LEAVE_DELAY);
      };
      link.addEventListener('pointerenter', (event) => {
        if (event.pointerType !== 'touch') enter();
      }, { signal });
      link.addEventListener('pointerleave', leave, { signal });
      link.addEventListener('focus', () => {
        if (link.matches(':focus-visible')) enter();
      }, { signal });
      link.addEventListener('blur', leave, { signal });
    }

    // La carte de contact : le personnage se transforme en carte, sur place, et
    // redevient lui-même quand on la ferme. Rien d'autre ne bouge dans la page.
    // `data-card` vaut « opening », « open » ou « closing » ; absent, la carte est fermée.
    const card = document.querySelector<HTMLElement>('#coordonnees');
    const opener = hero.querySelector<HTMLElement>('[data-agent-card]');
    let hiding = 0;
    signal.addEventListener('abort', () => clearTimeout(hiding));
    const placeCard = () => {
      if (!card) return;
      // Centrée sur le personnage, décalée seulement si elle sort de l'écran.
      card.style.setProperty('--shift', '0px');
      const { top, bottom } = card.getBoundingClientRect();
      const shift = Math.max(CARD_TOP - top, Math.min(0, window.innerHeight - CARD_BOTTOM - bottom));
      card.style.setProperty('--shift', `${shift}px`);
    };
    const openCard = () => {
      if (!card) return;
      clearTimeout(hiding);
      card.hidden = false;
      placeCard();
      hero.dataset.card = 'opening';
      // Le fond d'abord, sous les billes ; le contenu quand elles l'ont dessiné.
      card.dataset.state = 'forming';
      const show = () => { card.dataset.state = 'shown'; };
      const rest = () => { hero.dataset.card = 'open'; };
      if (!figure.current?.become({ target: card, onArrive: show, onRest: rest })) {
        // Sans les billes, qui en font le volume, la carte a un simple contour.
        card.dataset.plain = '';
        show();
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

    const goTo = (hash: string) => {
      const section = document.getElementById(hash)!;
      const destination = dock.current?.destination(hash);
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
          // La navigation native met à jour l'adresse et le point de départ du clavier.
          location.hash = hash;
        },
        onDone() {
          trip.abort();
          delete hero.dataset.travel;
        },
      });
      if (!started) {
        location.hash = hash;
        return;
      }
      delete hero.dataset.card;
      hero.dataset.travel = hash;
      // Le visiteur reprend la main : on n'insiste pas.
      for (const type of ['wheel', 'touchmove', 'keydown']) {
        window.addEventListener(type, () => figure.current?.endTravel(), { signal: trip.signal, passive: true });
      }
    };

    document.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href*="#"]') : null;
      const hash = link?.hash.slice(1) ?? '';
      if (!link || link.closest('.section-dock') || link.pathname !== location.pathname || !isDestination(hash)) return;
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
      requestAnimationFrame(() => goTo(hash));
    }, { signal });

    return () => controller.abort();
  }, [endGreeting]);

  return (
    <div ref={box} className="absolute inset-0">
      <ParticleAgent
        ref={figure}
        state={state}
        ink={ink}
        icons={icons}
        prepare={ORBIT_SETS}
        greeting={greeting}
        onGreetingEnd={endGreeting}
        className="absolute inset-0"
      />
      <SectionDock ref={dock} box={box} figure={figure} endGreeting={endGreeting} />
    </div>
  );
}
