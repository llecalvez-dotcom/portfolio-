import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { ParticleAgentHandle, ParticleDock, ParticleIcon, Shape } from './ui/particle-agent';
import { travelShape } from './ui/particle-agent';
import { createGrainIcon, type GrainIcon } from './grainIcon';
import { orbitIcons, person } from './orbitIcons';
import './section-dock.css';

const home: ParticleIcon = [
  { mode: 'fill', path: 'M10.6 2.1a2 2 0 0 1 2.8 0l8 7.6a2 2 0 0 1 .6 1.4V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8.9a2 2 0 0 1 .6-1.4Z' },
  { mode: 'hole', path: 'M9.2 22v-5.4a2.8 2.8 0 0 1 5.6 0V22Z' },
];
const tile = (x: number, y: number) => `M${x + 2} ${y}h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z`;
const tiles: ParticleIcon = [
  { mode: 'fill', path: tile(1.9, 1.9) + tile(13.1, 1.9) + tile(1.9, 13.1) + tile(13.1, 13.1) },
];
const sections = [
  { id: 'haut', label: 'Accueil', icon: home },
  { id: 'parcours', label: 'Parcours', icon: person },
  { id: 'projets', label: 'Projets phares', icon: orbitIcons.projets[0] },
  { id: 'autres', label: 'Autres projets', icon: tiles },
  { id: 'contact', label: 'Contact', icon: orbitIcons.contact[0] },
] as const;
type Section = typeof sections[number]['id'];

export function isDestination(id?: string): id is 'projets' | 'parcours' | 'contact' {
  return id === 'projets' || id === 'parcours' || id === 'contact';
}

export interface SectionDockHandle {
  destination(id: string): { icon: ParticleIcon; dock: ParticleDock } | undefined;
}

/** L'icône sur son bouton : immobile, ou vivante tant que `running`. */
function TravelIcon({ shape, running, handle }: { shape: Shape; running: boolean; handle?: RefObject<GrainIcon | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const icon = useRef<GrainIcon | null>(null);
  useLayoutEffect(() => {
    icon.current = createGrainIcon(canvas.current!, shape);
    if (handle) handle.current = icon.current;
    // Une seule fois : les changements de forme passent par `become`.
  }, []);
  useEffect(() => icon.current!.become(shape, running), [shape, running]);
  useEffect(() => (running ? icon.current!.play() : icon.current!.draw()), [running]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

type Props = {
  ref: Ref<SectionDockHandle>;
  box: RefObject<HTMLDivElement | null>;
  figure: RefObject<ParticleAgentHandle | null>;
  endGreeting: () => void;
};

export default function SectionDock({ ref, box, figure, endGreeting }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const icon = useRef<GrainIcon>(null);
  /** Les billes de l'icône, telles que le vol en cours doit les poser ou les reprendre. */
  const landing = useRef<Float32Array | null>(null);
  const [shapes] = useState(() => Object.fromEntries(sections.map(s => [s.id, travelShape(s.icon)])));
  /** L'angle de l'icône pour une position de défilement : un tour complet par section. */
  const turnAt = useRef<(y: number) => number>(() => 0);
  const [animate, setAnimate] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState<Section>('parcours');

  useImperativeHandle(ref, () => ({
    destination(id) {
      const section = sections.find(s => s.id === id);
      if (!section || !icon.current) return;
      // L'icône attend, cachée, dans la pose où les billes vont arriver.
      const root = document.documentElement;
      const top = document.getElementById(id)!.getBoundingClientRect().top + window.scrollY;
      icon.current.reset(shapes[id], turnAt.current(Math.min(top, root.scrollHeight - root.clientHeight)));
      return { icon: section.icon, dock: { ...icon.current.place(), points: icon.current.points(), offsetY: 0 } };
    },
  }), [shapes]);

  useEffect(() => {
    const stage = box.current!;
    const hero = stage.closest<HTMLElement>('[data-hero]')!;
    const trigger = button.current!;
    const panel = menu.current!;
    const featured = document.getElementById('projets')!;
    const others = document.getElementById('autres')!;
    const about = document.getElementById('parcours')!;
    const contact = document.getElementById('contact')!;
    const root = document.documentElement;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    let progress = 0;
    let lastFrame = 0;
    let lastScroll = window.scrollY;
    let wasReady = false;
    const update = (now: number) => {
      raf = 0;
      const height = root.clientHeight;
      const rect = stage.getBoundingClientRect();
      const start = Math.min(rect.top + window.scrollY - 18, height * 0.23);
      const distance = start + rect.height * 0.52;
      const goal = Math.max(0, Math.min(1, (start - rect.top) / distance));
      const busy = 'travel' in hero.dataset || 'card' in hero.dataset;
      // Suivre le défilement, en gardant quelques images intermédiaires même
      // si un seul coup de molette suffit à faire disparaître la figure.
      const step = Math.max(0, Math.min(40, now - lastFrame)) / 300;
      if (lastFrame && !busy && !reduced.matches && Math.abs(goal - progress) > step) {
        progress += Math.sign(goal - progress) * step;
        raf = requestAnimationFrame(update);
      } else {
        progress = goal;
      }
      lastFrame = now;
      const flying = !busy && !reduced.matches && progress > 0 && progress < 1;
      const ready = progress === 1 && !('travel' in hero.dataset);
      if (progress > 0 && hero.dataset.intro) endGreeting();

      // Chaque section occupe au moins un écran : la bonne est la dernière à
      // avoir passé le milieu.
      const line = height * 0.5;
      let section: Section = 'parcours';
      if (featured.getBoundingClientRect().top <= line) section = 'projets';
      if (others.getBoundingClientRect().top <= line) section = 'autres';
      if (contact.getBoundingClientRect().top <= line) section = 'contact';
      // Pendant un trajet, l'icône cachée a déjà la forme d'arrivée ; pendant
      // un vol, elle garde la sienne et n'en change qu'une fois posée.
      const destination = hero.dataset.travel;
      if (isDestination(destination)) setActive(destination);
      else if (ready) setActive(section);

      const scrolled = window.scrollY - lastScroll;
      lastScroll = window.scrollY;
      // D'un bout à l'autre de sa section, l'icône fait un tour, puis change de
      // forme de face. La première part de l'endroit où les billes se posent ;
      // la dernière finit le sien avec la page.
      const landed = rect.top + window.scrollY - start + distance;
      const end = root.scrollHeight - height;
      turnAt.current = (y) => {
        const from = [about, featured, others, contact].map((e, i) => (i ? e.getBoundingClientRect().top + window.scrollY - line : landed));
        const i = Math.max(0, from.findLastIndex(v => v <= y));
        const to = Math.min(from[i + 1] ?? end, end);
        return (i + Math.max(0, Math.min(1, (y - from[i]) / Math.max(1, to - from[i])))) * Math.PI * 2;
      };
      if (ready && !reduced.matches) icon.current!.turnTo(turnAt.current(window.scrollY));
      if (ready && wasReady) icon.current!.push(scrolled / height);
      if (ready && !wasReady) icon.current!.land();
      wasReady = ready;

      if (flying) {
        // Le vol reprend les billes là où l'icône les montrait.
        landing.current ??= icon.current!.points();
        const offsetY = start - progress * distance - rect.top;
        figure.current?.dock(progress, { ...icon.current!.place(), points: landing.current, offsetY });
      } else if (hero.hasAttribute('data-docking') || (ready && !hero.hasAttribute('data-docked'))) {
        figure.current?.dock(ready && !busy && !reduced.matches ? 1 : 0);
      }
      if (!flying) landing.current = null;
      hero.toggleAttribute('data-docking', flying);
      hero.toggleAttribute('data-docked', ready && !busy && !reduced.matches);
      setAnimate(ready && !reduced.matches);
      trigger.toggleAttribute('data-ready', ready);
      trigger.inert = !ready;
      if (!ready && panel.matches(':popover-open')) panel.hidePopover();
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    const look = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') icon.current!.look(event.clientX, event.clientY);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(stage);
    resize.observe(root);
    const status = new MutationObserver(() => {
      // Relayer le dernier cadre WebGL par le bouton avant le prochain rendu.
      cancelAnimationFrame(raf);
      update(performance.now());
    });
    status.observe(hero, { attributeFilter: ['data-travel', 'data-card'] });
    const controller = new AbortController();
    const { signal } = controller;
    for (const event of ['scroll', 'resize', 'hashchange', 'pageshow']) {
      window.addEventListener(event, schedule, { passive: true, signal });
    }
    window.addEventListener('pointermove', look, { passive: true, signal });
    panel.addEventListener('toggle', () => setMenuOpen(panel.matches(':popover-open')), { signal });
    reduced.addEventListener('change', schedule, { signal });
    update(performance.now());
    return () => {
      controller.abort();
      resize.disconnect();
      status.disconnect();
      cancelAnimationFrame(raf);
      hero.removeAttribute('data-docking');
      hero.removeAttribute('data-docked');
    };
  }, [box, figure, shapes, endGreeting]);

  // Hors de la figure, masquée aux lecteurs d'écran et écrêtée par la hero.
  return createPortal(
    <div className="section-dock">
      <button ref={button} type="button" popoverTarget="section-links"
        aria-label={`Navigation par section · ${sections.find(s => s.id === active)?.label}`}>
        <TravelIcon shape={shapes[active]} running={animate} handle={icon} />
      </button>
      <nav ref={menu} id="section-links" aria-label="Sections de la page" popover="auto">
        {sections.map(({ id, label }) => (
          <a key={id} href={`#${id}`} aria-current={active === id ? 'location' : undefined}
            onClick={() => menu.current?.hidePopover()}>
            <TravelIcon shape={shapes[id]} running={animate && menuOpen} />
            {label}
          </a>
        ))}
      </nav>
    </div>,
    document.body,
  );
}
