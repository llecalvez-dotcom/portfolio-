import penserDemain from './assets/logos/penser-demain.svg?url';

/** Les projets montrés par leur logo plutôt que par leur nom, avec ses proportions. */
export const logos: Record<string, { src: string; width: number; height: number }> = {
  // penserdemain.org, ses deux mots remis sur une ligne.
  'penser-demain': { src: penserDemain, width: 2386, height: 425 },
};
