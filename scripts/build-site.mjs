// Builds the demo page into site/build: one small app bundle, with the Anthropic client split out so it
// loads only when someone runs the board room with their own key.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'site', 'build');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: { app: join(root, 'site', 'src', 'main.ts') },
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  sourcemap: false,
  chunkNames: 'chunks/[name]-[hash]',
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  legalComments: 'none',
  logLevel: 'warning',
});

for (const f of ['styles.css', 'logo.svg']) copyFileSync(join(root, 'site', f), join(out, f));
// Tag the stylesheet and app with a hash of their contents, so a browser never mixes old and new.
const tag = (f) => createHash('sha256').update(readFileSync(join(out, f))).digest('hex').slice(0, 10);
const html = readFileSync(join(root, 'site', 'index.html'), 'utf8')
  .replace('href="styles.css"', `href="styles.css?v=${tag('styles.css')}"`)
  .replace('src="app.js"', `src="app.js?v=${tag('app.js')}"`);
writeFileSync(join(out, 'index.html'), html);
cpSync(join(root, 'site', 'fonts'), join(out, 'fonts'), { recursive: true });
const example = join(root, 'examples', 'orrinvale-deals-2026.csv');
if (existsSync(example)) copyFileSync(example, join(out, 'orrinvale-deals-2026.csv'));
const preview = join(root, 'docs', 'images', 'social-preview.png');
if (existsSync(preview)) copyFileSync(preview, join(out, 'social-preview.png'));
console.log('Built the demo into site/build.');
