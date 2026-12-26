/**
 * Les sections de l'accueil. Chacune a sa propre adresse, sans « # » : c'est la
 * même page, ouverte au bon endroit (pages/[section].astro, sectionNav.ts).
 */
export const HOME_TITLE = 'Léon Le Calvez — Alternance IA et Applied AI Engineering';
export const sections = [
  { id: 'haut', path: '/', label: 'Accueil', title: HOME_TITLE },
  { id: 'parcours', path: '/parcours/', label: 'Parcours', title: 'Parcours et compétences — Léon Le Calvez' },
  { id: 'projets', path: '/projets/', label: 'Projets phares', title: 'Projets IA, automatisation et web — Léon Le Calvez' },
  { id: 'autres', path: '/autres-projets/', label: 'Autres projets', title: 'Autres projets — Léon Le Calvez' },
  { id: 'contact', path: '/contact/', label: 'Contact et CV', title: 'Contact et CV — Léon Le Calvez' },
] as const;
export type Section = (typeof sections)[number];
export type SectionId = Section['id'];

export const sectionPath = (id: SectionId) => sections.find((s) => s.id === id)!.path;
