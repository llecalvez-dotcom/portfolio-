import { getCollection, type CollectionEntry } from 'astro:content';

export type Project = CollectionEntry<'projects'>;
export type Poster = NonNullable<Project['data']['poster']>;

export function slugOf(project: Project) {
  return project.id.slice(project.id.lastIndexOf('/') + 1);
}

export async function projectsFor(language: 'fr' | 'en') {
  const entries = await getCollection('projects', ({ id }) => id.startsWith(`${language}/`));
  return entries.sort((a, b) => a.data.order - b.data.order);
}

export function hasPage(project: Project) {
  return Boolean(project.data.study || project.data.slides);
}

export function projectPath(project: Project) {
  const slug = slugOf(project);
  const home = project.id.startsWith('en/') ? '/en/' : '/';
  const directory = home === '/' ? 'projets' : 'projects';
  return hasPage(project) ? `${home}${directory}/${slug}/` : `${home}#${slug}`;
}
