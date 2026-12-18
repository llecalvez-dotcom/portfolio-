/** Open links to other websites in a separate browsing context. */
export function externalLinkAttrs(href: string | undefined, site: URL) {
  if (!href) return {};
  const url = new URL(href, site);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin === site.origin) return {};
  return { target: '_blank', rel: 'noopener noreferrer' } as const;
}
