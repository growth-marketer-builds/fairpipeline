// Takes the README pictures from the built demo with the example company: the odds on a desktop and on a
// phone, the board room with a fix tried, the board page, and the social preview. Local only; it never
// calls an AI provider. Run `npm run build:site` first.
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = join(root, 'site', 'build');
const outDir = join(root, 'docs', 'images');
mkdirSync(outDir, { recursive: true });
let chromium;
for (const from of ['playwright', '/opt/node-tools/node_modules/playwright']) {
  try {
    ({ chromium } = require(from));
    break;
  } catch {
    /* try the next place */
  }
}
if (!chromium) {
  console.error('Playwright is not installed. Install it with: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.csv': 'text/csv' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const file = join(siteDir, path === '/' ? 'index.html' : path);
    if (!file.startsWith(siteDir)) throw new Error('outside the site');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

async function open(viewport, scale = 1) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, colorScheme: 'light' });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.click('#start-example');
  await page.waitForSelector('#moves ol.moves li', { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}
const shot = (page, name, opts = {}) => page.screenshot({ path: join(outDir, name), ...opts });
const top = (page, sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + window.scrollY, sel);

// The odds, desktop: from the plan bar down through the landing chart.
{
  const { ctx, page } = await open({ width: 1280, height: 1100 });
  await shot(page, 'screenshot-desktop.png');
  const y = await top(page, '#moves-h');
  await shot(page, 'moves.png', { clip: { x: 0, y: y - 40, width: 1280, height: 560 }, fullPage: true });
  await ctx.close();
}
// The odds, phone.
{
  const { ctx, page } = await open({ width: 390, height: 844 }, 2);
  const y = await top(page, '#odds');
  await shot(page, 'screenshot-phone.png', { clip: { x: 0, y: y - 16, width: 390, height: 844 }, fullPage: true });
  await ctx.close();
}
// The board room with the first fix tried.
{
  const { ctx, page } = await open({ width: 1280, height: 1000 });
  await page.click('#stepper li:nth-child(5) button');
  await page.waitForSelector('#board .persona');
  await page.click('#board .c-tools button >> nth=0');
  await page.waitForSelector('#board .fix-result:not([hidden])');
  const y = await top(page, '#s5-h');
  await shot(page, 'board-room.png', { clip: { x: 0, y: y - 60, width: 1280, height: 1000 }, fullPage: true });
  await ctx.close();
}
// The board page.
{
  const { ctx, page } = await open({ width: 1280, height: 1000 });
  await page.click('#stepper li:nth-child(6) button');
  await page.waitForSelector('#sheet .sheet-cols');
  const y = await top(page, '#sheet');
  await shot(page, 'board-page.png', { clip: { x: 0, y: y - 16, width: 1280, height: 1000 }, fullPage: true });
  await ctx.close();
}
// The social preview: the odds at 1280 by 640.
{
  const { ctx, page } = await open({ width: 1280, height: 640 });
  const y = await top(page, '#odds');
  await shot(page, 'social-preview.png', { clip: { x: 0, y: y - 24, width: 1280, height: 640 }, fullPage: true });
  await ctx.close();
}
await browser.close();
server.close();
console.log(`Saved the pictures in ${outDir}.`);
