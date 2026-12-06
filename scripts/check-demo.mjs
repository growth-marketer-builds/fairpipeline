// Opens the built demo in a real browser at desktop, laptop and phone sizes, in light and dark. It walks
// every step with the example company, a blank plan and a CRM export (the example file and a messy one),
// tries the what-ifs, the board room fixes and replies, the board page, saving and opening a plan, and
// larger text. It fails on console errors, outside calls and sideways scrolling, and runs axe for
// WCAG 2.2 AA. The AI board room is tried once against a stand-in reply served inside the browser, so it
// never calls an AI provider. Needs Playwright with Chromium. Run `npm run build:site` first.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = join(root, 'site', 'build');
const axePath = require.resolve('axe-core/axe.min.js');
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
    const file = join(siteDir, path === '/' || path === '\\' ? 'index.html' : path);
    if (!file.startsWith(siteDir)) throw new Error('outside the site');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const exampleCsv = join(root, 'examples', 'orrinvale-deals-2026.csv');

// A messy Salesforce-style export: other column names, day-first dates, euro amounts, blanks and junk rows.
const MESSY = [
  'Opportunity Name;Lead Source;Created Date;Close Date;Stage;Amount (EUR)',
  'Tamsel Foods;Web;03/02/2026;14/04/2026;Closed Won;"€ 12.400,00"',
  'Quarry Lane Dental;Web;05/02/2026;20/05/2026;Closed Lost;€9.800',
  'Fennick Tools;Trade Show;10/02/2026;30/06/2026;Closed Won;21.000',
  ';;;;;',
  'Holloway Print;Trade Show;12/03/2026;;Negotiation;15000',
  'Brindle & Moss;Partner;01/04/2026;15/07/2026;Closed Won;n/a',
  'Mapleford Labs;Partner;02/04/2026;01/08/2026;Closed Won;"€ 33.500"',
  'Ostrey Mills;Web;20/04/2026;02/06/2026;Closed Lost;7 200',
  'Corrin Bay;Web;not a date;12/06/2026;Closed Won;11000',
].join('\n');

// A stand-in for the AI board room: one line it can check, one it can check against the drivers, one
// opinion, and one quoting a number that is not in the plan, which must be dropped.
const item = (o) => ({ persona: 'cfo', text: '', check_type: 'none', channel: '', input: '', scenario: '', metric: '', value: 0, fix_kind: 'none', fix_low: 0, fix_likely: 0, fix_high: 0, fix_reps: 0, fix_target: 0, fix_scenario: '', fix_label: '', ...o });
const STAND_IN = JSON.stringify({
  challenges: [
    item({ persona: 'cfo', text: 'You plan $32K deals in Events. Show me the deals that prove it.', check_type: 'input', channel: 'events', input: 'dealSize', value: 32000, fix_kind: 'range', fix_low: 22000, fix_likely: 28000, fix_high: 36000, fix_label: 'Plan smaller Events deals' }),
    item({ persona: 'investor', text: 'Deal size in Events carries this plan.', check_type: 'driver', channel: 'events', input: 'dealSize' }),
    item({ persona: 'ceo', text: 'This feels optimistic for a slow market.', check_type: 'none' }),
    item({ persona: 'buyer', text: 'Your bad year is $3.1M, far below target.', check_type: 'result', metric: 'p10', value: 3100000 }),
  ],
  cfo_risky: [],
  cfo_history: [],
  cfo_fix_first: item({ text: '', check_type: 'none' }),
  cfo_questions: [],
});

const problems = [];
const browser = await chromium.launch();
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
const step = (page) => page.$eval('section.step:not([hidden])', (s) => s.dataset.step);
const nav = (page, n) => page.click(`#stepper li:nth-child(${n}) button`);
const waitOdds = (page) => page.waitForFunction(() => /\d+%/.test(document.querySelector('#odds .odds-big')?.textContent ?? ''));
const waitMoves = (page) => page.waitForSelector('#moves ol.moves li', { timeout: 30000 });
const waitWhatIfs = (page) => page.waitForFunction(() => document.querySelectorAll('#whatifs .whatif-odds').length >= 6, null, { timeout: 30000 });
const dark = async (page) => {
  await page.evaluate(() => document.documentElement.classList.contains('dark') || document.getElementById('theme').click());
  await page.waitForTimeout(250);
};

const SIZES = [
  ['desktop', { width: 1280, height: 900 }],
  ['laptop', { width: 900, height: 800 }],
  ['phone', { width: 390, height: 844 }],
];
for (const [name, viewport] of SIZES) {
  for (const colorScheme of ['light', 'dark']) {
    const where = `${name} ${colorScheme}`;
    const ctx = await browser.newContext({ viewport, colorScheme, acceptDownloads: true });
    const page = await ctx.newPage();
    const watch = (p, label) => {
      p.on('console', (m) => m.type() === 'error' && problems.push(`${label}: console error ${m.text()}`));
      p.on('pageerror', (e) => problems.push(`${label}: page error ${e.message}`));
      p.on('request', (r) => {
        const u = r.url();
        if (!u.startsWith(url) && !u.startsWith('data:') && !u.startsWith('blob:')) problems.push(`${label}: the page called ${u}`);
      });
    };
    watch(page, where);
    await page.goto(url);
    await page.waitForSelector('#start-example');
    if (colorScheme === 'dark') await dark(page);
    if (await wide(page)) problems.push(`${where}: step 1 scrolls sideways`);

    // The example company opens on its odds, with both charts and what moves the odds.
    await page.click('#start-example');
    await waitOdds(page);
    if ((await step(page)) !== '3') problems.push(`${where}: the example did not open on the odds`);
    if (!(await page.locator('#landing svg .bar').count())) problems.push(`${where}: no landing chart`);
    if (!(await page.locator('#spread svg path').count())) problems.push(`${where}: no spread chart`);
    await waitMoves(page);
    if ((await page.locator('#moves ol.moves li').count()) < 5) problems.push(`${where}: too few inputs in what moves the odds`);
    if (await wide(page)) problems.push(`${where}: step 3 scrolls sideways`);
    // Changing the target reruns the plan.
    const before = await page.textContent('#odds .odds-big');
    await page.fill('#p-target', '5M');
    await page.press('#p-target', 'Tab');
    await page.waitForFunction((b) => document.querySelector('#odds .odds-big')?.textContent !== b, before);
    if (!(await page.textContent('#p-target-hint')).includes('$5M')) problems.push(`${where}: the target was not read back`);
    await page.fill('#p-target', 'lots');
    await page.press('#p-target', 'Tab');
    if ((await page.getAttribute('#p-target', 'aria-invalid')) !== 'true') problems.push(`${where}: a target of "lots" was accepted`);
    await page.fill('#p-target', '7.2M');
    await page.press('#p-target', 'Tab');
    await page.waitForFunction(() => document.getElementById('p-target-hint').textContent.includes('$7.2M'));

    // What-ifs: six presets with their odds, stacking, and a what-if of your own.
    await page.click('#to-4');
    await waitWhatIfs(page);
    if ((await page.locator('#whatifs .whatif').count()) !== 6) problems.push(`${where}: expected 6 what-ifs`);
    await page.click('#whatifs .whatif >> nth=0');
    await page.click('#whatifs .whatif >> nth=3');
    if ((await page.locator('#whatifs .whatif[aria-pressed="true"]').count()) !== 2) problems.push(`${where}: what-ifs did not stay picked`);
    await page.waitForFunction(() => document.getElementById('stack-result').textContent.includes('2 what-ifs together'));
    await page.click('#custom > summary');
    await page.fill('#w-name', 'Events slips');
    await page.fill('#w-deal', '-10');
    await page.fill('#w-days', '20');
    await page.click('#w-add');
    await page.waitForFunction(() => document.querySelectorAll('#whatifs .whatif').length === 7);
    if (await wide(page)) problems.push(`${where}: step 4 scrolls sideways`);

    // The board room: five personas, every fixed challenge checked, and the fixes run.
    await page.click('#to-5');
    await page.waitForSelector('#board .persona');
    if ((await page.locator('#board .persona').count()) !== 5) problems.push(`${where}: expected 5 personas`);
    const all = await page.locator('#board .challenge').count();
    const checked = await page.locator('#board .challenge.checked').count();
    if (all < 8 || checked !== all) problems.push(`${where}: board room has ${checked} checked of ${all} challenges`);
    await page.click('#board .c-tools button >> nth=0');
    const fixText = await page.textContent('#board .fix-result:not([hidden])');
    if (!/goes from \d+% to \d+%|goes from \S+ to \S+/.test(fixText ?? '')) problems.push(`${where}: Try the fix gave no before and after (${fixText})`);
    await page.click('#board details.reply >> nth=0');
    await page.fill('#board details.reply[open] textarea', 'We will check Events against last year every month.');
    await page.click('#board details.reply[open] button');
    await page.waitForFunction(() => document.querySelector('#board .reply-text:not([hidden])')?.textContent.trim().length > 0);
    if (!(await page.locator('#cfo h3').count())) problems.push(`${where}: no CFO read`);
    if (await wide(page)) problems.push(`${where}: step 5 scrolls sideways`);
    // Keeping a fix changes the plan and the odds: find a challenge whose fix changes the plan itself.
    const kept = await page.textContent('#odds .odds-big');
    const keep = page.locator('#board .fix-result:not([hidden]) button:has-text("Keep this change in my plan")');
    const tries = await page.locator('#board .c-tools > button').count();
    for (let i = 0; i < tries && !(await keep.count()); i++) await page.click(`#board .c-tools > button >> nth=${i}`);
    if (!(await keep.count())) problems.push(`${where}: no challenge offered a change to keep in the plan`);
    else {
      await keep.first().click();
      await nav(page, 3);
      await page.waitForFunction((k) => document.querySelector('#odds .odds-big')?.textContent !== k, kept, { timeout: 15000 }).catch(() => problems.push(`${where}: keeping a fix did not change the odds`));
    }

    // The board page: commit, target and stretch first, the decision needed, then the two worst what-ifs.
    await nav(page, 6);
    await page.waitForSelector('#sheet .sheet-cols');
    const sheetText = await page.textContent('#sheet');
    if (!/Commit.*Target.*Stretch/s.test(sheetText)) problems.push(`${where}: the board page does not lead with commit, target and stretch`);
    if (!sheetText.includes('The decision we need')) problems.push(`${where}: the board page has no decision`);
    if (!sheetText.includes('What could knock it off course')) problems.push(`${where}: the board page has no what-ifs`);
    if (await wide(page)) problems.push(`${where}: step 6 scrolls sideways`);
    // The board page is "one page": it must print on one A4 sheet and one US Letter sheet, with the page's own margins.
    await page.waitForFunction(() => !document.querySelector('#sheet')?.textContent.includes('Still working'));
    for (const format of ['A4', 'Letter']) {
      const pdf = await page.pdf({ format, margin: { top: '14mm', bottom: '14mm', left: '14mm', right: '14mm' }, printBackground: true });
      const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
      if (pages !== 1) problems.push(`${where}: the board page prints on ${pages} ${format} pages, not 1`);
    }
    // With "Larger text" on, the print still fits: the browser's beforeprint drops the screen setting.
    if (name === 'desktop' && colorScheme === 'light') {
      await page.click('#comfort').catch(async () => { await page.click('#reading > summary'); await page.click('#comfort'); });
      await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
      for (const format of ['A4', 'Letter']) {
        const pdf = await page.pdf({ format, margin: { top: '14mm', bottom: '14mm', left: '14mm', right: '14mm' }, printBackground: true });
        const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
        if (pages !== 1) problems.push(`${where}: with larger text the board page prints on ${pages} ${format} pages, not 1`);
      }
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      if (!(await page.evaluate(() => document.documentElement.classList.contains('easy-read')))) problems.push(`${where}: larger text did not come back after printing`);
      await page.click('#comfort').catch(async () => { await page.click('#reading > summary'); await page.click('#comfort'); });
    }
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save-plan-2')]);
    const planPath = await d.path();
    const saved = JSON.parse(await readFile(planPath, 'utf8'));
    if (saved.app !== 'FairPipeline' || saved.plan?.channels?.length !== 5 || saved.whatIfs?.length !== 1) problems.push(`${where}: the saved plan is missing parts`);

    // A blank plan: five channels to fill, then the odds.
    await nav(page, 1);
    await page.click('#start-blank');
    if ((await step(page)) !== '2') problems.push(`${where}: a blank plan did not open the channels`);
    if ((await page.locator('#channels > *').count()) < 5) problems.push(`${where}: a blank plan has too few channels`);
    if (await wide(page)) problems.push(`${where}: step 2 scrolls sideways`);
    await page.click('#to-3');
    await waitOdds(page);

    // Opening the saved plan brings it back.
    await nav(page, 1);
    await page.setInputFiles('#open-plan-2', planPath);
    await page.waitForFunction(() => document.getElementById('plan-title').textContent.includes('Orrinvale'));

    // The example CSV through the confirm screen, filling the plan.
    await nav(page, 1);
    await page.setInputFiles('#csv-file', exampleCsv);
    await page.waitForSelector('#import:not([hidden])');
    if (!/\d+ deals read/.test(await page.textContent('#import-summary'))) problems.push(`${where}: the import did not say how many deals it read`);
    if (await wide(page)) problems.push(`${where}: the import screen scrolls sideways`);
    await page.click('#import-use');
    if ((await step(page)) !== '2') problems.push(`${where}: using the import did not open the channels`);
    if (!(await page.locator('#channels .from-file').count())) problems.push(`${where}: the channels show nothing from the file`);

    // A messy export: other names, day-first dates, euro amounts. Compare only.
    await nav(page, 1);
    await page.setInputFiles('#csv-file', { name: 'messy-export.csv', mimeType: 'text/csv', buffer: Buffer.from(MESSY) });
    await page.waitForSelector('#import:not([hidden])');
    const summary = await page.textContent('#import-summary');
    if (!/[6-9] deals read/.test(summary)) problems.push(`${where}: the messy export read wrongly (${summary})`);
    if (!(await page.textContent('#import-preview')).includes('2026-04-14')) problems.push(`${where}: the messy export did not read day-first dates`);
    await page.click('#import button:has-text("Only compare")');
    if ((await step(page)) !== '2') problems.push(`${where}: compare only did not open the channels`);

    // Larger text must not break the layout.
    await page.click('#comfort');
    for (const n of [1, 2, 3, 4, 5, 6]) {
      await nav(page, n);
      if (n === 3) await waitOdds(page);
      if (await wide(page)) problems.push(`${where}: step ${n} scrolls sideways with larger text`);
    }
    await ctx.close();

    // axe needs to inject a script, which the page's own security policy rightly blocks.
    const axeCtx = await browser.newContext({ viewport, colorScheme, bypassCSP: true });
    const a = await axeCtx.newPage();
    watch(a, `${where} axe`);
    await a.goto(url);
    await a.waitForSelector('#start-example');
    if (colorScheme === 'dark') await dark(a);
    await a.addScriptTag({ path: axePath });
    const openAll = () => a.evaluate(() => document.querySelectorAll('details:not(#reading)').forEach((d) => (d.open = true)));
    const runAxe = async (label) => {
      const violations = await a.evaluate(async () =>
        // eslint-disable-next-line no-undef
        (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map(
          (v) => `${v.id}: ${v.nodes.length} element(s) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(', ')}`,
        ),
      );
      for (const v of violations) problems.push(`${where} ${label}: accessibility ${v}`);
    };
    await runAxe('step 1');
    await a.click('#try-example-csv');
    await a.waitForSelector('#import:not([hidden])');
    await runAxe('import');
    await a.click('#import-cancel');
    await a.click('#start-example');
    await waitOdds(a);
    await waitMoves(a);
    await openAll();
    await runAxe('step 3');
    await nav(a, 2);
    await openAll();
    await runAxe('step 2');
    await nav(a, 4);
    await waitWhatIfs(a);
    await a.click('#whatifs .whatif >> nth=1');
    await openAll();
    await runAxe('step 4');
    await nav(a, 5);
    await a.waitForSelector('#board .persona');
    await a.click('#board .c-tools button >> nth=0');
    await openAll();
    await runAxe('step 5');
    await nav(a, 6);
    await openAll();
    await runAxe('step 6');
    // Calm colours with the easy-reading font still pass, and Escape closes the settings.
    await a.evaluate(() => (document.getElementById('reading').open = false));
    await a.click('#reading > summary');
    await a.check('#calm');
    await a.check('#dys-font');
    await a.keyboard.press('Escape');
    if (await a.evaluate(() => document.getElementById('reading').open)) problems.push(`${where}: Escape did not close the reading settings`);
    await a.evaluate(() => (document.getElementById('reading').open = false));
    await nav(a, 3);
    if (await wide(a)) problems.push(`${where}: calm colours and the reading font scroll sideways`);
    await runAxe('step 3 calm colours and reading font');
    await axeCtx.close();
    console.log(`Checked ${where}.`);
  }
}

// A plan with no spend: the odds say so in words, and no bogus "per $1" figure or unformatted money shows.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const where = 'zero spend';
  page.on('pageerror', (e) => problems.push(`${where}: page error ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${where}: console error ${m.text()}`));
  await page.goto(url);
  await page.click('#start-example');
  await waitOdds(page);
  await nav(page, 2);
  await page.evaluate(() => document.querySelectorAll('details.channel').forEach((d) => (d.open = true)));
  const boxes = page.locator('input[aria-label^="Spend per month"]');
  for (let i = 0; i < (await boxes.count()); i++) {
    await boxes.nth(i).fill('0');
    await boxes.nth(i).dispatchEvent('change');
  }
  await page.click('#to-3');
  await waitOdds(page);
  await page.waitForFunction(() => document.querySelector('#odds .odds-note')?.textContent.includes('Spend across the period: $0'));
  const note = await page.textContent('#odds .odds-note');
  if (!note.includes('No spend in this plan, so there is no spend per won deal or bookings per $1 to show.')) problems.push(`${where}: the odds note does not say there is no spend (${note})`);
  if (/of spend per won deal|for every \$1/.test(note)) problems.push(`${where}: the odds note still quotes spend per won deal (${note})`);
  const cells = await page.locator('#odds .returns tbody tr td:nth-child(5)').allTextContents();
  if (!cells.length || cells.some((c) => c !== 'No spend')) problems.push(`${where}: spend per won deal cells are ${JSON.stringify(cells)}`);
  const panel = await page.textContent('#odds');
  if (/\$\d{4,}\.\d\d/.test(panel) || /\$\d+\.\d{3,}/.test(panel)) problems.push(`${where}: unformatted money on the odds panel`);
  await ctx.close();
  console.log(`Checked ${where}.`);
}

// The AI board room once, against a stand-in reply served inside the browser: the key goes only to the
// AI provider's address, checked lines show with their check, the opinion is greyed, the made-up number is dropped.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const where = 'AI board room';
  page.on('pageerror', (e) => problems.push(`${where}: page error ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${where}: console error ${m.text()}`));
  const sent = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(url) && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('https://api.anthropic.com/')) problems.push(`${where}: the page called ${u}`);
  });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
  await page.route('https://api.anthropic.com/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const hd = await r.allHeaders();
    sent.push({ key: hd['x-api-key'] ?? hd.authorization?.replace(/^Bearer /, ''), body: JSON.parse(r.postData() ?? '{}') });
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'msg_stand_in', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: STAND_IN }], usage: { input_tokens: 1, output_tokens: 1 } }),
    });
  });
  await page.goto(url);
  await page.click('#start-example');
  await waitOdds(page);
  await nav(page, 5);
  await page.waitForSelector('#board .persona');
  await page.click('#ai-panel > summary');
  await page.fill('#ai-key', 'sk-ant-stand-in');
  await page.click('#ai-run');
  await page.waitForFunction(() => document.querySelector('#board .challenge.opinion'), null, { timeout: 60000 }).catch(() => {});
  if (sent.length !== 1) problems.push(`${where}: status says "${await page.textContent('#ai-status')}"`);
  if (sent.length !== 1 || sent[0].key !== 'sk-ant-stand-in' || sent[0].body.model !== 'claude-opus-5-5') problems.push(`${where}: the call did not carry the key and the default model (${sent.length} calls, ${sent[0]?.key}, ${sent[0]?.body.model})`);
  const opinions = await page.locator('#board .challenge.opinion').count();
  const checkedAi = await page.locator('#board .challenge.checked').count();
  const dropped = await page.locator('#board details.dropped li').count();
  if (opinions !== 1 || checkedAi < 2 || dropped !== 1) problems.push(`${where}: expected 1 opinion, 2 checked and 1 dropped line, got ${opinions}, ${checkedAi} and ${dropped}`);
  // The tick sits on the checked number, never on the whole sentence.
  const marks = await page.locator('#board mark.num-ok').allTextContents();
  if (!marks.some((m) => m.startsWith('$32K') && m.includes('matches your plan'))) problems.push(`${where}: the checked number is not marked inside its line (${JSON.stringify(marks)})`);
  if (await page.locator('#board .tag-checked').count()) problems.push(`${where}: a whole sentence still carries a green check tag`);
  // The investor's line checks the same Events deal size as the CFO's, so it is left out once, and the hint says so.
  const hint = (await page.textContent('#board > p.hint')) ?? '';
  if (!hint.includes('1 line that repeated a number already checked was left out.')) problems.push(`${where}: the hint does not say a repeat was left out ("${hint}")`);
  if (marks.filter((m) => m.startsWith('$32K')).length !== 1) problems.push(`${where}: the $32K check shows ${marks.filter((m) => m.startsWith('$32K')).length} times`);
  if (process.env.SHOTS) await page.locator('#board .persona').first().screenshot({ path: `${process.env.SHOTS}/ai-board.png` });
  if (await page.evaluate(() => Object.keys(localStorage).some((k) => localStorage.getItem(k)?.includes('sk-ant')))) problems.push(`${where}: the key was stored without "remember" ticked`);
  await ctx.close();
  console.log(`Checked ${where}.`);
}

// The narrowest phone (320px): every step fits without sideways scrolling and "Reading settings" is not cut off.
// A bad number shows its message beside its box, focus goes there, and "See the odds" waits. The page warns
// before leaving only when the plan has unsaved changes.
{
  const where = 'narrow phone';
  const ctx = await browser.newContext({ viewport: { width: 320, height: 700 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${where}: page error ${e.message}`));
  await page.goto(url);
  await page.waitForSelector('#start-example');
  const leave = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  const fits = async (label) => {
    if (await wide(page)) problems.push(`${where}: ${label} scrolls sideways`);
    const r = await page.$eval('#reading summary', (el) => el.getBoundingClientRect().right);
    if (r > 320) problems.push(`${where}: Reading settings is cut off on ${label}`);
  };
  await fits('step 1');
  if (await leave()) problems.push(`${where}: the page warns about leaving before any change`);
  await page.click('#start-example');
  await waitOdds(page);
  if (await leave()) problems.push(`${where}: the page warns about leaving with nothing changed`);
  for (const n of [2, 3, 4, 5, 6]) {
    await nav(page, n);
    await page.waitForTimeout(600);
    await fits(`step ${n}`);
  }
  await nav(page, 2);
  const win = page.locator('input[aria-label^="Win rate"]').first();
  await win.fill('-5');
  await win.dispatchEvent('change');
  await page.waitForTimeout(100);
  if (!(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Win rate')))) problems.push(`${where}: focus did not move to the bad box`);
  if (!(await page.locator('.box-error:not([hidden])').count())) problems.push(`${where}: no message beside the bad box`);
  await page.click('#to-3');
  await page.waitForTimeout(500);
  if ((await step(page)) !== '2') problems.push(`${where}: "See the odds" ran with a bad number`);
  await win.fill('20');
  await win.dispatchEvent('change');
  if (!(await leave())) problems.push(`${where}: no warning about leaving with an unsaved change`);
  await page.click('#save-plan').catch(() => {});
  await ctx.close();
  console.log(`Checked ${where}.`);
}
await browser.close();
server.close();

if (problems.length) {
  console.error(`Demo check failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('Demo check passed: every step, import, what-if, board room fix and download works, no console errors, no outside calls, no sideways scrolling, no axe violations.');
