import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';

const { SITE_URL } = loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), 'SITE_');

export default defineConfig({
  // L'adresse publique : canonique, sitemap, partage. SITE_URL la remplace si le domaine change.
  site: SITE_URL || 'https://leonlecalvez.vercel.app',
  output: 'static',
  trailingSlash: 'always',
  integrations: [react(), sitemap({
    // Ces adresses montrent l'accueil (sections.ts) : seule la sienne est à indexer.
    filter: (page) => !['/parcours/', '/projets/', '/autres-projets/', '/contact/'].includes(new URL(page).pathname),
  })],
  devToolbar: { enabled: false },
  server: { host: '127.0.0.1', port: 4321 },
  vite: {
    plugins: [tailwindcss()],
    server: {
      fs: {
        deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.pdf', '**/tmp/**', '**/captures/**'],
      },
    },
  },
});
