const DURATION = 1000;
const EASING = 'cubic-bezier(0.55, 0, 0.3, 1)';
/** Hauteur des vagues : part du rayon, puis plafond en part du rayon final. */
const WAVE = 0.085;
const WAVE_MAX = 0.05;
/** Nombre de lobes sur le tour complet, poids (total 1) et dérive pendant l'animation, en radians. */
const LOBES = [
  { count: 5, weight: 0.5, drift: 1.6 },
  { count: 9, weight: 0.38, drift: -2.2 },
  { count: 16, weight: 0.12, drift: 2.8 },
];
const POINTS = 720;
const STEPS = 24;

/**
 * Découvre la nouvelle page (`::view-transition-new(root)`) comme une nappe de
 * peinture qui s'étale depuis le centre de `source` jusqu'à couvrir l'écran.
 */
export function paintWipe(source: Element) {
  const { left, top, width, height } = source.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + height / 2;
  const corner = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const crest = corner * WAVE_MAX;
  // Même dans le creux d'une vague, la nappe finit par couvrir le coin le plus éloigné.
  const reach = corner + crest;
  // Tirées à chaque fois : deux coulées ne se ressemblent pas.
  const phases = LOBES.map(() => Math.random() * 2 * Math.PI);

  const clipPath = Array.from({ length: STEPS + 1 }, (_, step) => {
    const progress = step / STEPS;
    const radius = reach * progress;
    const swell = Math.min(radius * WAVE, crest);
    const points = Array.from({ length: POINTS }, (_, i) => {
      const angle = (i / POINTS) * 2 * Math.PI;
      const wave = LOBES.reduce((sum, { count, weight, drift }, n) =>
        sum + weight * Math.sin(count * angle + phases[n] + drift * progress), 0);
      const r = radius + swell * wave;
      return `${(x + r * Math.cos(angle)).toFixed(1)}px ${(y + r * Math.sin(angle)).toFixed(1)}px`;
    });
    return `polygon(${points.join()})`;
  });

  return document.documentElement.animate({ clipPath }, {
    id: 'wipe',
    duration: DURATION,
    easing: EASING,
    pseudoElement: '::view-transition-new(root)',
  });
}
