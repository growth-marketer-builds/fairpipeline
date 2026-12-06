// Takes the README pictures from the built demo with the example company: the showcase loop, the odds on a
// phone, the board room with a fix tried, and the social card. Every picture is sized to what it shows, with
// even space around it, and taken at twice the pixel density so text stays sharp. Local only; it never calls
// an AI provider. Needs ffmpeg for the loop. Run `npm run build:site` first.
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
const PAD = 40;

// Picture styles are added with a style tag, so the page's content security policy is set aside for these pages.
async function open(viewport, { example = true } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', bypassCSP: true });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  if (example) {
    await page.click('#start-example');
    await page.waitForSelector('#moves ol.moves li', { timeout: 30000 });
  }
  return { ctx, page };
}
const goStep = async (page, n, ready) => {
  await page.click(`#stepper li:nth-child(${n}) button`);
  if (ready) await page.waitForSelector(ready, { timeout: 30000 });
  // Some panels draw again once the step is shown, so let them settle before a picture.
  await page.waitForTimeout(1000);
};

// The box around every element the selectors match, in page coordinates.
const box = (page, sels) =>
  page.evaluate((s) => {
    window.scrollTo(0, 0);
    let t = Infinity, l = Infinity, r = -Infinity, b = -Infinity;
    for (const q of s)
      for (const e of document.querySelectorAll(q)) {
        const x = e.getBoundingClientRect();
        if (!x.height || getComputedStyle(e).visibility === 'hidden') continue;
        t = Math.min(t, x.top + scrollY);
        l = Math.min(l, x.left + scrollX);
        r = Math.max(r, x.right + scrollX);
        b = Math.max(b, x.bottom + scrollY);
      }
    return { t, l, r, b };
  }, sels);

// Takes some elements out of the layout for one picture, and hides everything that is neither a target, inside
// one, nor holding one, so nothing from a neighbour shows in the padding. `reset` undoes both.
const reset = (page) =>
  page.evaluate(() => {
    document.getElementById('shot-style')?.remove();
    for (const e of document.querySelectorAll('[data-shot]')) {
      e.style.removeProperty('visibility');
      e.removeAttribute('data-shot');
    }
  });
async function frameOn(page, sels, drop = []) {
  await reset(page);
  await page.evaluate(
    ([s, d]) => {
      // Dropped parts go through a style tag, so they stay out even if the page draws a panel again.
      const style = document.createElement('style');
      style.id = 'shot-style';
      style.textContent = d.map((q) => `${q} { display: none !important; }`).join('\n');
      document.head.append(style);
      const targets = s.flatMap((q) => [...document.querySelectorAll(q)]);
      for (const e of document.body.querySelectorAll('*')) {
        if (targets.some((t) => t === e || t.contains(e) || e.contains(t))) continue;
        e.style.setProperty('visibility', 'hidden', 'important');
        e.dataset.shot = '';
      }
      document.activeElement?.blur();
    },
    [sels, drop],
  );
  await page.mouse.move(1, 1);
  await page.waitForTimeout(150);
}
async function clipShot(page, path, sels, pad = PAD) {
  const bx = await box(page, sels);
  const clip = { x: bx.l - pad, y: bx.t - pad, width: bx.r - bx.l + 2 * pad, height: bx.b - bx.t + 2 * pad };
  await page.screenshot({ path, clip, fullPage: true, animations: 'disabled', caret: 'hide' });
  return clip;
}

// The odds, phone: the chance with a bad year, the middle and a good year stacked under it.
{
  const { ctx, page } = await open({ width: 390, height: 844 });
  await goStep(page, 3, '#odds .odds');
  const parts = ['#odds .odds'];
  await frameOn(page, parts);
  const side = (await box(page, parts)).l;
  await clipShot(page, join(outDir, 'screenshot-phone.png'), parts, side);
  await ctx.close();
}

// The board room with the CFO's first challenge tried: the heading, the labels, then the CFO and that challenge.
const BOARD = ['.step[data-step="5"] .step-of', '#s5-h', '.step[data-step="5"] .lede', '.legend-list', '.personas > .persona:first-child'];
const BOARD_DROP = ['#ai-panel', '#board > p.hint', '.personas > .persona:first-child .challenge:not(:first-child)', '.personas > .persona:not(:first-child)'];
async function boardRoom(page) {
  await goStep(page, 5, '#board .persona');
  await page.click('#board .c-tools button >> nth=0');
  await page.waitForSelector('#board .fix-result:not([hidden])');
}
{
  const { ctx, page } = await open({ width: 1280, height: 900 });
  await boardRoom(page);
  await frameOn(page, BOARD, BOARD_DROP);
  await clipShot(page, join(outDir, 'board-room.png'), BOARD);
  await ctx.close();
}

// The social card, 1280 by 640: the start page hero, with the example company's chance, rendered at a 2:1
// viewport with the content column widened to fill it, then scaled down.
{
  const HERO = ['.hero', '.panel.preview', '#start-h', 'ul.starts'];
  let done = false;
  for (const vw of [1600, 1680, 1760, 1840, 1920, 2000]) {
    const vh = vw / 2;
    const { ctx, page } = await open({ width: vw, height: vh }, { example: false });
    await page.waitForSelector('#preview .odds-big, #preview', { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.addStyleTag({ content: `.wrap, .hero { max-width: ${vw - 160}px !important; } .start-more, #start-status, ol.how, footer { display: none !important; }` });
    await page.evaluate(() => document.activeElement?.blur());
    const bar = await box(page, ['.topbar']);
    let bx = await box(page, HERO);
    const room = vh - bar.b;
    const h = bx.b - bx.t;
    if (h + 2 * 36 > room) {
      await ctx.close();
      continue;
    }
    const main = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('main')).paddingTop));
    await page.evaluate((top) => (document.querySelector('main').style.paddingTop = `${top}px`), main + bar.b + (room - h) / 2 - bx.t);
    bx = await box(page, HERO);
    await page.mouse.move(1, 1);
    const raw = join(outDir, '.social-raw.png');
    await page.screenshot({ path: raw, clip: { x: 0, y: 0, width: vw, height: vh }, animations: 'disabled', caret: 'hide' });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-vf', 'scale=1280:640:flags=lanczos', join(outDir, 'social-preview.png')]);
    rmSync(raw, { force: true });
    await ctx.close();
    done = true;
    break;
  }
  if (!done) console.error('The start page hero did not fit the social card.');
}

// The showcase loop for the README: the start page as the cover, then under the logo the odds, then the channels, when the money lands, what moves them, two
// what-ifs stacked, a board room fix tried and the top of the board page. Each frame is sized to its panels; ffmpeg
// centres them on one canvas in the page's own colour and joins them into a GIF at the page's own size.
{
  const frames = join(outDir, '.frames');
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const { ctx, page } = await open({ width: 1280, height: 900 }, { example: false });
  const ground = await page.evaluate(() => {
    const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
    return `0x${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  });
  // The logo sits above every frame, as in the other tools' loops.
  await page.locator('.topbar .brand').screenshot({ path: join(frames, 'brand.png') });
  const brandH = Math.round((await page.locator('.topbar .brand').boundingBox()).height * 2) + 56;
  const held = [];
  const frame = async (seconds, sels, drop = [], brand = true) => {
    await frameOn(page, sels, drop);
    const name = `f${held.length + 1}.png`;
    const clip = await clipShot(page, join(frames, name), sels);
    held.push({ name, seconds, brand, w: Math.round(clip.width * 2), h: Math.round(clip.height * 2) });
    await reset(page);
  };
  const head = (n) => [`#s${n}-h`];
  await page.waitForSelector('#preview', { timeout: 30000 });
  await page.waitForTimeout(500);
  // The cover: the real start page with its own top bar, the headline, the example's odds and the ways to start.
  await frame(3, ['.topbar-inner', '.hero h1', '.panel.preview', '#start-h', 'ul.starts'], ['.hero .lede'], false);
  await page.click('#start-example');
  await page.waitForSelector('#moves ol.moves li', { timeout: 30000 });
  await goStep(page, 3, '#moves ol.moves li');
  await frame(3, [...head(3), '.target-grid', '#odds .odds'], ['#odds > .returns']);
  await goStep(page, 2, '#channels details.channel');
  await frame(2.5, [...head(2), '#channels details.channel:first-child'], ['.step[data-step="2"] .lede', '.field.basics', '#channels details.channel:not(:first-child)']);
  await goStep(page, 3, '#moves ol.moves li');
  await frame(2.5, ['#land-h', '#landing'].map((s) => `section.panel:has(${s})`));
  await frame(2.5, ['section.panel:has(#moves-h)']);
  await page.click('#to-4');
  await page.waitForSelector('#whatifs .whatif-odds');
  for (const n of [0, 3]) await page.click(`#whatifs .whatif >> nth=${n}`);
  await page.waitForSelector('#stack-result .stack-card');
  await page.waitForTimeout(300);
  await frame(3, [...head(4), '.step[data-step="4"] .lede', '#stack-result', '#whatifs']);
  await page.click('#to-5');
  await page.waitForSelector('#board .persona');
  await page.click('#board .c-tools button >> nth=0');
  await page.waitForSelector('#board .fix-result:not([hidden])');
  await frame(3, BOARD.filter((sel) => !sel.includes('step-of')), BOARD_DROP);
  await goStep(page, 6, '#sheet .sheet-cols');
  await frame(3, [...head(6), '#sheet'], ['.step[data-step="6"] div.no-print > :not(h1)', '#sheet > .sheet-cols.top ~ *']);
  await ctx.close();
  const W = Math.max(...held.map((f) => f.w)) + 2;
  const H = Math.max(...held.map((f) => f.h + (f.brand ? brandH : 0))) + 2;
  const even = (n) => n + ((4 - (n % 4)) % 4);
  for (const f of held) {
    // The page colour is read from the frame's own corner, which is always padding.
    const out = join(frames, `g-${f.name}`);
    if (!f.brand) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(frames, f.name), '-vf', `pad=${even(W)}:${even(H)}:(ow-iw)/2:0:color=${ground},scale=${even(W) / 2}:-1:flags=lanczos`, out]);
    else execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(frames, f.name), '-i', join(frames, 'brand.png'), '-filter_complex', `[0]pad=${even(W)}:${even(H) - brandH}:(ow-iw)/2:0:color=${ground}[f];[1]pad=${even(W)}:${brandH}:48:40:color=${ground}[b];[b][f]vstack,scale=${even(W) / 2}:-1:flags=lanczos`, out]);
  }
  const list = [...held.map((f) => `file 'g-${f.name}'\nduration ${f.seconds}`), `file 'g-${held.at(-1).name}'`].join('\n');
  writeFileSync(join(frames, 'list.txt'), `${list}\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-vf', 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none', '-loop', '0', join(outDir, 'showcase.gif')]);
  rmSync(frames, { recursive: true, force: true });
}
await browser.close();
server.close();
console.log(`Saved the pictures in ${outDir}.`);
