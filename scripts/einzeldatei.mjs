// Baut aus dist/ eine einzige HTML-Datei, die man per Doppelklick öffnen kann (auch offline).
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';

const dist = new URL('../dist/', import.meta.url);
let html = readFileSync(new URL('index.html', dist), 'utf8');
const assets = readdirSync(new URL('assets/', dist));

for (const f of assets) {
  const code = readFileSync(new URL('assets/' + f, dist), 'utf8');
  if (f.endsWith('.js')) {
    html = html.replace(new RegExp(`<script[^>]*src="\\./assets/${f}"[^>]*></script>`), () => `<script type="module">${code.replace(/<\/script/g, '<\\/script')}</script>`);
  } else if (f.endsWith('.css')) {
    html = html.replace(new RegExp(`<link[^>]*href="\\./assets/${f}"[^>]*>`), () => `<style>${code}</style>`);
  }
}
// das Icon direkt einbetten, Manifest und Home-Bildschirm-Links weglassen (brauchen eine Webadresse)
const svg = readFileSync(new URL('icon.svg', dist), 'utf8');
html = html
  .replace(/<link rel="manifest"[^>]*>\s*/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\s*/, '')
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(svg)}">`);

if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('Nicht alle Dateien wurden eingebettet');
mkdirSync(new URL('../download/', import.meta.url), { recursive: true });
writeFileSync(new URL('../download/Projekt-Hope.html', import.meta.url), html);
console.log('download/Projekt-Hope.html', Math.round(html.length / 1024), 'KB');
