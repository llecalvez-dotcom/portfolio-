import eugenia from './assets/logos/eugenia.svg?raw';
import kpmg from './assets/logos/kpmg.svg?raw';
import penserDemain from './assets/logos/penser-demain.svg?url';
import studioMarlowe from './assets/logos/studio-marlowe.svg?url';

/** Les projets montrés par leur logo plutôt que par leur nom, avec ses proportions. `scale` : pour qu'ils aient l'air de la même taille. `mono` : noir, passé en blanc dans le thème sombre. */
export const logos: Record<string, { src: string; width: number; height: number; mono?: boolean; scale?: number }> = {
  // penserdemain.org, ses deux mots remis sur une ligne.
  'penser-demain': { src: penserDemain, width: 2386, height: 425, scale: 1.2 },
  // Le logo en toutes lettres du site du studio, ses deux mots remis sur une ligne.
  'studio-marlowe': { src: studioMarlowe, width: 1767, height: 137, mono: true, scale: 0.78 },
};

/** Le logo de l'organisation liée au projet, posé à côté de son nom. */
export const marks: Record<string, string> = {
  kpmg,
  accidentologie: eugenia,
};
