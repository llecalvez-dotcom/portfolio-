import type { ParticleIcon } from '@/components/ui/particle-agent';

/**
 * Objets que les billes de la figure forment autour d'elle, une série par
 * bouton de la hero (`data-agent-icons`). Chaque objet est dessiné dans un
 * carré de 24 × 24 puis mis en volume : `fill` et `line` ajoutent de la
 * matière, `hole` et `cut` en retirent. Plusieurs tracés viennent de Lucide
 * (licence ISC).
 */
const dot = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;

/** Aussi formée pendant la transition vers le parcours (HeroAgent.tsx). */
export const person: ParticleIcon = [{ mode: 'fill', path: dot(12, 6.8, 5) + 'M2.5 22a9.5 8.4 0 0 1 19 0Z' }];

/** Le monogramme LL de l'en-tête (public/ll.svg), au centre de l'anneau. */
export const monogram: ParticleIcon = [
  { mode: 'fill', path: 'M1 2.15h4.63v15.05h11.58v4.63H1ZM7.95 2.15h4.63v8.1H23v4.63H7.95Z' },
];

export const orbitIcons: Record<string, readonly ParticleIcon[]> = {
  projets: [
    // Dossier
    [
      { mode: 'fill', path: 'M20 20.5a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13.5a2 2 0 0 0 2 2Z' },
      { mode: 'cut', width: 1.3, path: 'M1 10h22' },
    ],
    // Code
    [{ mode: 'line', width: 2.5, path: 'M17.6 17.4 22.4 12l-4.8-5.4M6.4 6.6 1.6 12l4.8 5.4M13.9 4.4 10.1 19.6' }],
    // Agent IA
    [
      { mode: 'fill', path: 'M6.5 7h11A3.5 3.5 0 0 1 21 10.5V18a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 3 18v-7.5A3.5 3.5 0 0 1 6.5 7Z' },
      { mode: 'line', width: 1.7, path: 'M12 7V3.6' },
      { mode: 'line', width: 2, path: 'M1.2 12.6v3.6M22.8 12.6v3.6' },
      { mode: 'fill', path: dot(12, 2.6, 2) },
      { mode: 'hole', path: dot(8.3, 12.4, 1.9) + dot(15.7, 12.4, 1.9) },
      { mode: 'cut', width: 1.5, path: 'M8.6 17.6h6.8' },
    ],
    // Application
    [
      { mode: 'fill', path: 'M4.5 3.5h15A2.5 2.5 0 0 1 22 6v12a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18V6a2.5 2.5 0 0 1 2.5-2.5Z' },
      { mode: 'cut', width: 1.2, path: 'M1 8.8h22' },
      { mode: 'cut', width: 1.5, path: 'M6 12.9h12M6 16.7h7' },
      { mode: 'hole', path: dot(5.3, 6.1, 1) + dot(8.6, 6.1, 1) + dot(11.9, 6.1, 1) },
    ],
    // Base de données
    [
      { mode: 'fill', path: 'M3.5 5.5a8.5 3.2 0 0 1 17 0v13a8.5 3.2 0 0 1-17 0Z' },
      { mode: 'cut', width: 1.3, path: 'M3 6.4a9 3.2 0 0 0 18 0M3 12.4a9 3.2 0 0 0 18 0' },
    ],
    // Automatisation
    [{ mode: 'fill', path: 'M13.8 1.5 3.5 14h6.8L8.9 22.5 20.5 9.5h-7.6Z' }],
    // Résultats
    [{ mode: 'fill', path: 'M2 13.5h5.4v8H2ZM9.3 8h5.4v13.5H9.3ZM16.6 2.5H22v19h-5.4Z' }],
  ],
  contact: [
    // Enveloppe
    [
      { mode: 'fill', path: 'M4.5 4.5h15A2.5 2.5 0 0 1 22 7v10a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 17V7a2.5 2.5 0 0 1 2.5-2.5Z' },
      { mode: 'cut', width: 1.3, path: 'M2.4 7 12 13.6 21.6 7' },
    ],
    // LinkedIn
    [
      { mode: 'fill', path: 'M4.5 1.5h15a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3v-15a3 3 0 0 1 3-3Z' },
      { mode: 'hole', path: dot(6.9, 6.5, 1.9) + 'M5.2 9.6h3.4v9.4H5.2ZM10.6 9.6h3.2v1.3c.6-1 1.6-1.6 3-1.6 2.4 0 3.5 1.6 3.5 4.1V19h-3.4v-4.9c0-1.2-.5-1.9-1.5-1.9s-1.5.7-1.5 1.9V19h-3.3Z' },
    ],
    // Message
    [
      { mode: 'fill', path: 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z' },
      { mode: 'hole', path: dot(7.8, 12, 1.45) + dot(12, 12, 1.45) + dot(16.2, 12, 1.45) },
    ],
    // Arobase
    [{ mode: 'line', width: 2.1, path: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8' }],
    // Téléphone
    [{ mode: 'fill', path: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92Z' }],
    // Rendez-vous
    [
      { mode: 'fill', path: 'M5 4h14a2.5 2.5 0 0 1 2.5 2.5v13A2.5 2.5 0 0 1 19 22H5a2.5 2.5 0 0 1-2.5-2.5v-13A2.5 2.5 0 0 1 5 4Z' },
      { mode: 'line', width: 2.2, path: 'M7.5 2.2v3M16.5 2.2v3' },
      { mode: 'cut', width: 1.3, path: 'M1.5 9.2h21' },
      { mode: 'hole', path: dot(7.3, 13.4, 1.35) + dot(12, 13.4, 1.35) + dot(16.7, 13.4, 1.35) + dot(7.3, 17.9, 1.35) + dot(12, 17.9, 1.35) },
    ],
    // Personne
    person,
  ],
};
