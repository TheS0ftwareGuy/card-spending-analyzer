// Bundles src/ui.js into one self-contained dist/index.html.
// `node build.mjs --pages` adds a Content-Security-Policy for GitHub Pages: the page may load its code,
// pdf.js and the font, and nothing else; it can't send data anywhere (connect-src 'none', no forms).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const pages = process.argv.includes('--pages');
const r = await build({ entryPoints: ['src/ui.js'], bundle: true, format: 'iife', write: false, target: ['es2020'], legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdnjs.cloudflare.com",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src data: blob:",
  "connect-src 'none'",
  "worker-src blob:",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');
let html = readFileSync('src/index.html', 'utf8').replace('<!--APP-->', () => `<script>\n${js}</script>`);
if (pages) html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${CSP}">\n<meta name="referrer" content="no-referrer">`);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
console.log('dist/index.html', (html.length / 1024).toFixed(1), 'KB', pages ? '(GitHub Pages build, with CSP)' : '');
