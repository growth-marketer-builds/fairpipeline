// Takes the README pictures from the built demo with the example company: the showcase loop, the odds on a
// desktop and on a phone, the board room with a fix tried, the board page, and the social preview. Local only; it never
// calls an AI provider. Run `npm run build:site` first.
import { createServer } from 'node:http';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
// The showcase loop for the README: the start, the channels, the odds, when the money lands, what moves them, two what-ifs stacked, a board room fix
// tried and the board page, each held for a few seconds. Frames are 1280 by 800, joined into a GIF with ffmpeg.
{
  const frames = join(root, 'docs', 'images', '.frames');
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const held = [];
  const frame = async (seconds, sel, lift = 24) => {
    const name = `f${held.length + 1}.png`;
    const y = sel ? Math.max(0, (await top(page, sel)) - lift) : 0;
    await page.screenshot({ path: join(frames, name), clip: { x: 0, y, width: 1280, height: 800 }, fullPage: true });
    held.push([name, seconds]);
  };
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await frame(2.5);
  await page.click('#start-example');
  await page.waitForSelector('#moves ol.moves li', { timeout: 30000 });
  await page.click('#stepper li:nth-child(2) button');
  await page.waitForSelector('#channels details.channel');
  await frame(3, '#s2-h', 60);
  await page.click('#stepper li:nth-child(3) button');
  await page.waitForSelector('#moves ol.moves li', { timeout: 30000 });
  await frame(3.5, '#s3-h');
  await frame(3.5, '#land-h', 40);
  await frame(3.5, '#moves-h', 40);
  await page.click('#to-4');
  await page.waitForSelector('#whatifs .whatif-odds');
  for (const n of [0, 3]) await page.click(`#whatifs .whatif >> nth=${n}`);
  await page.waitForSelector('#stack-result .stack-card');
  await page.waitForTimeout(300);
  await frame(3.5, '#s4-h', 60);
  await page.click('#to-5');
  await page.waitForSelector('#board .persona');
  await page.click('#board .c-tools button >> nth=0');
  await page.waitForSelector('#board .fix-result:not([hidden])');
  await frame(4, '#s5-h', 60);
  await page.click('#stepper li:nth-child(6) button');
  await page.waitForSelector('#sheet .sheet-cols');
  await frame(3.5, '#sheet', 16);
  await ctx.close();
  const list = [...held.map(([f, d]) => `file '${f}'\nduration ${d}`), `file '${held.at(-1)[0]}'`].join('\n');
  writeFileSync(join(frames, 'list.txt'), `${list}\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-vf', 'scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none', '-loop', '0', join(outDir, 'showcase.gif')]);
  rmSync(frames, { recursive: true, force: true });
}
await browser.close();
server.close();
console.log(`Saved the pictures in ${outDir}.`);
