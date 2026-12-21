/**
 * Plusieurs traits parallèles, comme les faisceaux de l'affiche posa : `path`
 * dessine l'un d'eux, décalé de `offset` dans le repère du dessin ; `index` dit
 * lequel c'est.
 */
export const bundle = (path: (offset: number, index: number) => string, count = 3, gap = 3.6) =>
  Array.from({ length: count }, (_, i) => path((i - (count - 1) / 2) * gap, i));
