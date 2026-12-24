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

// The showcase loop for the README: a cover with the headline and four features on the left, and on the right the
// real tool in a browser window, stepping through the odds with the 4,000 scenarios behind them, the channels, when the money
// lands, what moves the odds, two what-ifs, a board room fix and the board page.
{
  const frames = join(outDir, '.frames');
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const { ctx, page } = await open({ width: 1080, height: 900 });
  const held = [];
  const frame = async (seconds, sels, drop = []) => {
    await frameOn(page, sels, drop);
    const name = `f${held.length + 1}.png`;
    await clipShot(page, join(frames, name), sels, 24);
    held.push({ name, seconds });
    await reset(page);
  };
  const head = (n) => [`#s${n}-h`];
  const panel = (id) => `section.panel:has(#${id})`;
  await goStep(page, 3, '#moves ol.moves li');
  await frame(5, [...head(3), '#odds .odds', panel('spread-h')], ['.target-grid', '#odds > .returns', panel('land-h')]);
  await goStep(page, 2, '#channels details.channel');
  await frame(3, [...head(2), '#channels details.channel:first-child'], ['.step[data-step="2"] .lede', '.field.basics', '#channels details.channel:not(:first-child)']);
  await goStep(page, 3, '#moves ol.moves li');
  await frame(3.5, [panel('land-h')]);
  await frame(3.5, [panel('moves-h')]);
  await page.click('#to-4');
  await page.waitForSelector('#whatifs .whatif-odds');
  for (const n of [0, 3]) await page.click(`#whatifs .whatif >> nth=${n}`);
  await page.waitForSelector('#stack-result .stack-card');
  await page.waitForTimeout(300);
  await frame(3.5, [...head(4), '.step[data-step="4"] .lede', '#stack-result', '#whatifs']);
  await page.click('#to-5');
  await page.waitForSelector('#board .persona');
  await page.click('#board .c-tools button >> nth=0');
  await page.waitForSelector('#board .fix-result:not([hidden])');
  await frame(3.5, BOARD.filter((sel) => !sel.includes('step-of')), BOARD_DROP);
  await goStep(page, 6, '#sheet .sheet-cols');
  await frame(3.5, [...head(6), '#sheet'], ['.step[data-step="6"] div.no-print > :not(h1)', '#sheet > .sheet-cols.top ~ *']);
  const brand = await page.evaluate(() => document.querySelector('.topbar .brand').innerHTML);
  await ctx.close();

  const FEATURES = [
    ['The odds, not one number', 'A Monte Carlo simulation plays out 4,000 scenarios for your year.'],
    ['Your plan against your history', 'Load your deals and see the odds on your own track record.'],
    ['A board room that shows its working', 'A simulated CFO, CEO, CRO, investor and buyer each challenge a number.'],
    ['One page for the meeting', 'A commit number, the target and a stretch, ready to print.'],
  ];
  const BANDS = [
    ['Reads deals from', ['HubSpot', 'Salesforce', 'Pipedrive', 'Close', 'any spreadsheet (CSV)']],
    ['Shows you', ['Your chance', 'Bad year (P10)', 'The middle (P50)', 'Good year (P90)', 'The month you pass it', 'What moves the odds', 'What-ifs']],
  ];
  const cover = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'light', bypassCSP: true });
  const poster = await cover.newPage();
  await poster.goto(url);
  await poster.evaluate(
    ([brandHtml, features, bands]) => {
      document.body.innerHTML = `<div id="poster"><div class="p-block"></div>
        <div class="p-left"><div class="brand">${brandHtml}</div><h1>See the odds of hitting your new bookings target.</h1>
        <ul>${features.map(([t, d]) => `<li><span class="p-tick"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><b>${t}</b><p>${d}</p></li>`).join('')}</ul></div>
        <div class="p-window"><div class="p-bar"><i></i><i></i><i></i><span>growth-marketer-builds.github.io/fairpipeline</span></div><div class="p-view"><img alt=""></div></div>
        <div class="p-band">${bands.map(([l, c]) => `<div><b>${l}</b>${c.map((x) => `<span>${x}</span>`).join('')}</div>`).join('')}</div></div>`;
      const style = document.createElement('style');
      style.textContent = `
        body { margin: 0; background: #f5f4ef; overflow: hidden; }
        #poster { position: relative; width: 1600px; height: 1000px; overflow: hidden; color: #1f2130; font-family: Lexend, sans-serif; }
        .p-block { position: absolute; left: 700px; top: 0; right: 0; height: 800px; background: #2e3a87; }
        .p-left { position: absolute; left: 80px; top: 94px; width: 556px; }
        .p-left .brand { font-size: 25px; display: flex; align-items: center; gap: 12px; }
        .p-left .brand svg, .p-left .brand img { width: 42px; height: 42px; }
        .p-left h1 { font: 500 58px/1.02 Newsreader, serif; letter-spacing: -0.01em; margin: 24px 0 34px; max-width: 460px; }
        .p-left ul { list-style: none; margin: 0; padding: 0; }
        .p-left li { position: relative; padding-left: 42px; margin: 0 0 18px; }
        .p-left li b { font-size: 20px; font-weight: 600; line-height: 26px; }
        .p-left li p { font-size: 17.5px; line-height: 24px; margin: 1px 0 0; color: #43465a; max-width: 500px; }
        .p-tick { position: absolute; left: 0; top: 0; width: 28px; height: 28px; border-radius: 7px; background: #2e3a87; }
        .p-tick svg { width: 28px; height: 28px; fill: none; stroke: #fff; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; transform: scale(.62); }
        .p-window { position: absolute; left: 662px; top: 40px; width: 890px; height: 720px; background: #f5f4ef; border-radius: 16px; overflow: hidden; box-shadow: 0 18px 50px rgb(10 14 50 / .35); }
        .p-bar { height: 44px; background: #ebeae3; display: flex; align-items: center; gap: 8px; padding: 0 16px; }
        .p-bar i { width: 12px; height: 12px; border-radius: 50%; background: #77756d; }
        .p-bar span { flex: 1; margin-left: 10px; background: #fff; border-radius: 7px; font-size: 15px; line-height: 28px; padding: 0 14px; color: #43465a; }
        .p-view { height: 676px; display: flex; justify-content: center; align-items: flex-start; }
        .p-view img { max-width: 890px; max-height: 676px; display: block; }
        .p-band { position: absolute; left: 0; right: 0; bottom: 0; height: 200px; background: #fffefb; border-top: 1px solid #dddbd2; padding: 24px 80px; box-sizing: border-box; }
        .p-band div { display: flex; align-items: center; gap: 12px; height: 52px; }
        .p-band b { width: 178px; font-size: 17.5px; font-weight: 600; }
        .p-band span { border: 1px solid #dddbd2; border-radius: 20px; padding: 0 14px; font-size: 16.5px; line-height: 35px; font-weight: 500; white-space: nowrap; }`;
      document.head.append(style);
    },
    [brand, FEATURES, BANDS],
  );
  await poster.evaluate(() => document.fonts.ready);
  for (const f of held) {
    await poster.evaluate(async (src) => {
      const img = document.querySelector('.p-view img');
      img.src = src;
      await img.decode();
    }, `data:image/png;base64,${(await readFile(join(frames, f.name))).toString('base64')}`);
    await poster.screenshot({ path: join(frames, `g-${f.name}`) });
  }
  await cover.close();
  const list = [...held.map((f) => `file 'g-${f.name}'\nduration ${f.seconds}`), `file 'g-${held.at(-1).name}'`].join('\n');
  writeFileSync(join(frames, 'list.txt'), `${list}\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-vf', 'scale=1200:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none', '-loop', '0', join(outDir, 'showcase.gif')]);
  rmSync(frames, { recursive: true, force: true });
}
await browser.close();
server.close();
console.log(`Saved the pictures in ${outDir}.`);
