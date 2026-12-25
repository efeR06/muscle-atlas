import { defineConfig } from 'vite';
import { createHash } from 'node:crypto'; import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Writes dist/sw.js: saves every file of this build on the phone, and replaces the lot when a new build is published.
const offline = () => ({ name: 'offline', apply: 'build', closeBundle() {
  const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !['sw.js', '.nojekyll'].includes(f.name)).map((f) => `${f.parentPath}/${f.name}`.slice(5)).sort(), hash = createHash('sha256');
  for (const f of files) hash.update(f).update(readFileSync('dist/' + f));
  writeFileSync('dist/.nojekyll', '');
  writeFileSync('dist/sw.js', `const NAME = 'muscle-atlas-${hash.digest('hex').slice(0, 12)}', FILES = ${JSON.stringify(['./', ...files])};
addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith('muscle-atlas-') && n !== NAME).map((n) => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', (e) => { if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.open(NAME).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request))); });
`); } });
export default defineConfig({ base: './', plugins: [offline()], build: { target: 'es2022', chunkSizeWarningLimit: 1200, modulePreload: false } });
