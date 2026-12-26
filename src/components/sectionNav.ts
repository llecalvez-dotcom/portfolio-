import { sections, type Section, type SectionId } from '../sections';

/** Seul l'accueil porte toutes les sections, et donc leurs adresses. */
const onHome = () => Boolean(document.querySelector('[data-hero]'));
const isPlain = (event: MouseEvent) =>
  !event.defaultPrevented && !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** La section vers laquelle mène un lien, si elle est sur la page affichée. */
export function linkedSection(target: EventTarget | null): { link: HTMLAnchorElement; section: Section } | null {
  const link = target instanceof Element ? target.closest('a') : null;
  if (!link || link.target === '_blank' || link.origin !== location.origin) return null;
  const section = sections.find((s) => s.path === link.pathname);
  // Ailleurs que sur l'accueil, seul le contact, en pied de page, est à portée.
  if (!section || !(onHome() || section.id === 'contact')) return null;
  return document.getElementById(section.id) ? { link, section } : null;
}

/** L'adresse et le titre de l'onglet suivent la section affichée. */
export function nameSection(id: SectionId, entry: 'push' | 'replace') {
  const section = sections.find((s) => s.id === id)!;
  if (!onHome()) return;
  document.title = section.title;
  if (location.pathname === section.path && !location.hash) return;
  history[`${entry}State`](history.state, '', section.path + location.search);
}

/** Le clavier repart de la section où l'on arrive. */
export function focusSection(id: SectionId) {
  const element = id === 'haut' ? document.getElementById('contenu') : document.getElementById(id);
  if (!element) return;
  if (!element.hasAttribute('tabindex')) element.tabIndex = -1;
  element.focus({ preventScroll: true });
}

/** `poster` : l'affiche précise à montrer, dans la section des projets. */
export function goToSection(id: SectionId, poster?: string) {
  nameSection(id, 'push');
  focusSection(id);
  if (id === 'haut') window.scrollTo({ top: 0 });
  else (document.getElementById(poster || id) ?? document.getElementById(id))!.scrollIntoView();
}

/** Comme le bouton de navigation : la dernière section à avoir passé le milieu de l'écran. */
function currentSection(): SectionId {
  const line = document.documentElement.clientHeight / 2;
  let current: SectionId = 'haut';
  for (const { id } of sections) {
    if (id !== 'haut' && document.getElementById(id)!.getBoundingClientRect().top <= line) current = id;
  }
  return current;
}

export function startSectionNav() {
  // Sur `window`, après HeroAgent.tsx : il garde la main sur les liens qu'il anime.
  window.addEventListener('click', (event) => {
    if (!isPlain(event)) return;
    const top = event.target instanceof Element && event.target.closest('a[href="#haut"]');
    if (top) {
      event.preventDefault();
      if (onHome()) return goToSection('haut');
      focusSection('haut');
      return window.scrollTo({ top: 0 });
    }
    const found = linkedSection(event.target);
    if (!found) return;
    event.preventDefault();
    goToSection(found.section.id, found.link.dataset.poster);
  });
  if (!onHome()) return;

  // Une fois le défilement posé, l'adresse nomme la section où l'on se trouve.
  let resting = 0;
  const settle = () => {
    clearTimeout(resting);
    resting = window.setTimeout(() => {
      if (!document.querySelector('[data-travel]')) nameSection(currentSection(), 'replace');
    }, 200);
  };
  window.addEventListener('scroll', settle, { passive: true });
  window.addEventListener('popstate', settle);
  // Un ancien lien « /#projets » prend lui aussi sa nouvelle adresse.
  if (location.hash) settle();
}
