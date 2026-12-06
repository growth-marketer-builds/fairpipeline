// Hand-built SVG charts. Each has a plain-words summary for screen readers, a hover note, and a table view.
import { monthName } from '../../src/engine/format.js';
import type { MonthBand, Swing } from '../../src/engine/types.js';
import { $, h, s } from './dom.js';

const tip = () => $('tip');
function showTip(e: MouseEvent | FocusEvent, text: string) {
  const t = tip();
  t.textContent = text;
  t.hidden = false;
  const x = 'clientX' in e ? e.clientX : (e.target as Element).getBoundingClientRect().left;
  const y = 'clientY' in e ? e.clientY : (e.target as Element).getBoundingClientRect().top;
  const w = t.offsetWidth;
  t.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, x + 12))}px`;
  t.style.top = `${Math.max(8, y - t.offsetHeight - 12)}px`;
}
const hideTip = () => (tip().hidden = true);

/** Phones get a narrower drawing so the labels stay a readable size. */
export const NARROW = '(max-width: 600px)';
const narrow = () => window.matchMedia(NARROW).matches;

/** A tidy step for an axis: 1, 2 or 5 times a power of ten. */
function niceStep(max: number, ticks = 4): number {
  if (max <= 0) return 1;
  const raw = max / ticks;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

function table(caption: string, head: string[], rows: string[][]): HTMLDetailsElement {
  return h(
    'details',
    { class: 'as-table' },
    h('summary', {}, 'Show as a table'),
    h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': caption }, h('table', {}, h('caption', { class: 'visually-hidden' }, caption), h('thead', {}, h('tr', {}, head.map((x, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x, i) => (i ? h('td', { class: 'num' }, x) : h('th', { scope: 'row' }, x)))))))),
  );
}

let gradients = 0;

/**
 * When the money lands, as a running total: it climbs from nothing at the start of the period, with the middle run
 * (P50) as a line over a soft fill, the bad-to-good runs (P10 to P90) as a band around it, the target as a dashed
 * line, the month the middle run passes it, and the three end values named at the right. A strip underneath shows
 * what lands in each month on its own.
 */
export function landingChart(months: MonthBand[], money: (v: number) => string, target: number, compact = narrow()): HTMLElement {
  const W = compact ? 360 : 720;
  const L = compact ? 46 : 56;
  const R = compact ? 58 : 78;
  const T = 22;
  const plotB = compact ? 190 : 220;
  const stripT = plotB + 34;
  const stripB = stripT + (compact ? 34 : 44);
  const H = stripB + 24;
  const n = months.length;
  const last = months[n - 1]!;
  const max = Math.max(1, target * 1.04, ...months.map((m) => m.soFar.p90));
  // The tidy step whose top sits closest above the highest value, so the chart does not waste its height.
  const [step, top] = [3, 4, 5, 6].map((k) => niceStep(max, k)).map((st) => [st, Math.ceil(max / st) * st] as const).filter(([st, tp]) => tp / st <= 6).sort((a, b) => a[1] - b[1] || b[0] - a[0])[0]!;
  const slot = (W - L - R) / n;
  // A running total is read at the end of each month, from nothing at the start of the period.
  const xEnd = (i: number) => L + slot * (i + 1);
  const xMid = (i: number) => L + slot * (i + 0.5);
  const y = (v: number) => T + (plotB - T) * (1 - v / top);
  const monthMax = Math.max(1, ...months.map((m) => m.p50));
  const yStrip = (v: number) => stripB - (stripB - stripT) * (v / monthMax);
  const passes = months.findIndex((m) => m.soFar.p50 >= target);
  const svg = s('svg', { class: `chart landing${compact ? ' compact' : ''}`, viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const peak = months.reduce((a, m) => (m.p50 > a.p50 ? m : a), months[0]!);
  svg.setAttribute(
    'aria-label',
    `New bookings landed so far, month by month. ${passes >= 0 ? `The middle year passes the ${money(target)} target in ${monthName(months[passes]!.month)}` : `The middle year ends at ${money(last.soFar.p50)}, short of the ${money(target)} target`}. By ${monthName(last.month)} a bad year has landed ${money(last.soFar.p10)} and a good year ${money(last.soFar.p90)}. The biggest single month is ${monthName(peak.month)} at ${money(peak.p50)}. The table below has every month.`,
  );
  const id = `land-fill-${++gradients}`;
  svg.append(
    s('defs', {}, s('linearGradient', { id, x1: 0, x2: 0, y1: 0, y2: 1 }, s('stop', { class: 'fill-top', offset: '0%' }), s('stop', { class: 'fill-bottom', offset: '100%' }))),
  );
  for (let v = 0; v <= top + 1e-9; v += step) {
    svg.append(s('line', { class: v === 0 ? 'axis' : 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }));
    svg.append(s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, money(v)));
  }
  const pts = (pick: (m: MonthBand) => number) => [[L, y(0)] as const, ...months.map((m, i) => [xEnd(i), y(pick(m))] as const)];
  const hi = pts((m) => m.soFar.p90);
  const lo = pts((m) => m.soFar.p10);
  const mid = pts((m) => m.soFar.p50);
  const path = (p: (readonly [number, number])[]) => p.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
  // The band from a bad run to a good one, a soft fill under the middle run, then the middle run on top.
  svg.append(s('path', { class: 'band', d: `${path(hi)}${path(lo.slice().reverse()).replace(/^M/, 'L')}Z` }));
  svg.append(s('path', { class: 'run-fill', fill: `url(#${id})`, d: `${path(mid)}L${xEnd(n - 1)},${y(0)}Z` }));
  const ty = y(target);
  svg.append(s('line', { class: 'target-line', x1: L, x2: W - R, y1: ty, y2: ty }));
  svg.append(s('text', { class: 'target-label', x: L + 6, y: ty - 8, 'text-anchor': 'start' }, `Target ${money(target)}`));
  svg.append(s('path', { class: 'run-line', d: path(mid) }));
  if (passes >= 0) {
    const px = xEnd(passes);
    svg.append(s('line', { class: 'pass-line', x1: px, x2: px, y1: y(months[passes]!.soFar.p50), y2: plotB }));
    const anchor = px > L + (W - L - R) * 0.6 ? 'end' : 'start';
    svg.append(s('text', { class: 'pass-label', x: px + (anchor === 'end' ? -8 : 8), y: plotB - 9, 'text-anchor': anchor }, `Passes the target in ${monthName(months[passes]!.month, true)}`));
  }
  // The three end values, named at the right edge and kept apart so they never overlap.
  const ex = xEnd(n - 1) + 10;
  const ends = [
    { v: last.soFar.p90, cls: 'end-label' },
    { v: last.soFar.p50, cls: 'end-label end-mid' },
    { v: last.soFar.p10, cls: 'end-label' },
  ].map((e) => ({ ...e, at: y(e.v) + 4 }));
  const gap = compact ? 17 : 16;
  if (ends[1]!.at - ends[0]!.at < gap) ends[0]!.at = ends[1]!.at - gap;
  if (ends[2]!.at - ends[1]!.at < gap) ends[2]!.at = ends[1]!.at + gap;
  for (const e of ends) svg.append(s('text', { class: e.cls, x: ex, y: e.at, 'text-anchor': 'start' }, money(e.v)));
  // What lands in each month on its own, as a quiet strip under the running total.
  svg.append(s('text', { class: 'strip-label', x: L, y: stripT - 12, 'text-anchor': 'start' }, compact ? 'Landing each month (middle)' : 'Landing in each month (middle year)'));
  svg.append(s('line', { class: 'axis', x1: L, x2: W - R, y1: stripB, y2: stripB }));
  const bw = Math.max(3, Math.min(24, slot * 0.6));
  const every = Math.max(1, Math.ceil(34 / slot));
  months.forEach((m, i) => {
    const g = s('g', {});
    const cx = xMid(i);
    const hgt = Math.max(0, stripB - yStrip(m.p50));
    const r = Math.min(3, bw / 2, hgt);
    g.append(s('path', { class: `bar month-bar${i === passes ? ' pass-bar' : ''}`, d: hgt > r ? `M${cx - bw / 2},${stripB}V${stripB - hgt + r}a${r},${r} 0 0 1 ${r},-${r}h${bw - 2 * r}a${r},${r} 0 0 1 ${r},${r}V${stripB}Z` : `M${cx - bw / 2},${stripB}h${bw}v-${hgt}h-${bw}Z` }));
    // Dots show on hover, and always at the month the target is passed and at the end.
    const always = i === passes || i === n - 1;
    g.append(s('circle', { class: `run-dot${always ? ' shown' : ''}${i === passes ? ' pass-dot' : ''}`, cx: xEnd(i), cy: y(m.soFar.p50), r: always ? 5 : 4 }));
    const hit = s('rect', { class: 'hit', x: L + slot * i, y: T, width: slot, height: stripB - T });
    const say = `${monthName(m.month)}: ${money(m.soFar.p50)} landed so far in the middle year (bad year ${money(m.soFar.p10)}, good year ${money(m.soFar.p90)}). ${money(m.p50)} lands in this month.`;
    hit.addEventListener('mousemove', (e) => (g.classList.add('hover'), showTip(e, say)));
    hit.addEventListener('mouseleave', () => (g.classList.remove('hover'), hideTip()));
    g.append(hit);
    svg.append(g);
    if (i % every === 0) svg.append(s('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, monthName(m.month, true)));
  });
  const key = h(
    'ul',
    { class: 'chart-key' },
    h('li', {}, h('i', { class: 'key-line' }), 'Middle year, landed so far'),
    h('li', {}, h('i', { class: 'key-band' }), 'Bad to good year (P10 to P90)'),
    h('li', {}, h('i', { class: 'key-target' }), 'Your target'),
    passes >= 0 ? h('li', {}, h('i', { class: 'key-pass' }), 'The month it passes the target') : '',
  );
  return h(
    'div',
    {},
    svg,
    key,
    table(
      'New bookings by month',
      ['Month', 'Lands this month (middle)', 'Landed so far: bad year (P10)', 'Middle (P50)', 'Good year (P90)'],
      months.map((m) => [monthName(m.month), money(m.p50), money(m.soFar.p10), money(m.soFar.p50), money(m.soFar.p90)]),
    ),
  );
}

/** How the totals of every run spread out, with the target marked. Runs below the target are orange, at or above it indigo. */
export function spreadChart(sorted: Float64Array, target: number, money: (v: number) => string, compact = narrow()): HTMLElement {
  const W = compact ? 360 : 720;
  const H = compact ? 200 : 220;
  const B = 28;
  const T = 26;
  const n = sorted.length;
  const lo = sorted[Math.floor(n * 0.005)] ?? 0;
  const hi = sorted[Math.min(n - 1, Math.floor(n * 0.995))] ?? 1;
  const minX = Math.min(lo, target * 0.98);
  const maxX = Math.max(hi, target * 1.02);
  const bins = compact ? 24 : 36;
  const width = (maxX - minX) / bins || 1;
  const counts = new Array<number>(bins).fill(0);
  for (const v of sorted) counts[Math.min(bins - 1, Math.max(0, Math.floor((v - minX) / width)))]!++;
  const top = Math.max(1, ...counts);
  const x = (v: number) => 8 + ((W - 16) * (v - minX)) / (maxX - minX);
  const y = (c: number) => T + (H - T - B) * (1 - c / top);
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const below = sorted.findIndex((v) => v >= target);
  const share = below < 0 ? 0 : (n - below) / n;
  svg.setAttribute('aria-label', `Spread of ${n.toLocaleString('en-US')} possible years from about ${money(lo)} to ${money(hi)}. ${Math.round(share * 100)}% of them reach the target of ${money(target)}.`);
  svg.append(s('line', { class: 'axis', x1: 8, x2: W - 8, y1: y(0), y2: y(0) }));
  counts.forEach((c, i) => {
    if (!c) return;
    const x0 = x(minX + i * width) + 1;
    const x1 = x(minX + (i + 1) * width) - 1;
    const mid = minX + (i + 0.5) * width;
    const r = Math.min(3, (x1 - x0) / 2);
    const top0 = y(c);
    const d = y(0) - top0 > r ? `M${x0},${y(0)}V${top0 + r}a${r},${r} 0 0 1 ${r},-${r}h${x1 - x0 - 2 * r}a${r},${r} 0 0 1 ${r},${r}V${y(0)}Z` : `M${x0},${y(0)}H${x1}V${top0}H${x0}Z`;
    const bar = s('path', { class: mid < target ? 'bar-worse' : 'bar', d });
    const say = `${c.toLocaleString('en-US')} possible years between ${money(minX + i * width)} and ${money(minX + (i + 1) * width)}.`;
    bar.addEventListener('mousemove', (e) => showTip(e, say));
    bar.addEventListener('mouseleave', hideTip);
    svg.append(bar);
  });
  const tx = x(target);
  // The dashed line starts under its label, so the two never cross.
  svg.append(s('line', { class: 'target-line', x1: tx, x2: tx, y1: 21, y2: y(0) }));
  const anchor = tx > W * 0.8 ? 'end' : tx < W * 0.2 ? 'start' : 'middle';
  svg.append(s('text', { class: 'target-label', x: tx, y: 14, 'text-anchor': anchor }, `Target ${money(target)}`));
  // The end bars also hold the few runs past the edges, so their labels say so.
  const edge = (v: number) => (v === minX && (sorted[0] ?? v) < minX ? `${money(v)} and below` : v === maxX && (sorted[n - 1] ?? v) > maxX ? `${money(v)} and above` : money(v));
  for (const v of [minX, (minX + maxX) / 2, maxX]) svg.append(s('text', { x: x(v), y: H - 8, 'text-anchor': v === minX ? 'start' : v === maxX ? 'end' : 'middle' }, edge(v)));
  const key = h('ul', { class: 'chart-key' }, h('li', {}, h('i', { class: 'key-worse' }), 'Years that miss the target'), h('li', {}, h('i', { class: 'key-plan' }), 'Years that hit it'), h('li', {}, h('i', { class: 'key-target' }), 'Your target'));
  return h('div', {}, svg, key);
}

/** Places a bar by percent. Set through the style object, which the page's content rules allow. */
function at(el: HTMLElement, left: number, width: number | null): HTMLElement {
  el.style.left = width === null ? `calc(${left}% - 1px)` : `${left}%`;
  if (width !== null) el.style.width = `${width}%`;
  return el;
}

/** What moves the odds: each input held at its worse end (orange, left of the plan's odds) and its better end (indigo, right). */
export function movesList(swings: Swing[], basePct: number, value: (sw: Swing, v: number) => string, limit = 8, money?: (v: number) => string): HTMLElement {
  const list = h('ol', { class: 'moves' });
  for (const sw of swings.slice(0, limit)) {
    const w = sw.pWorse * 100;
    const b = sw.pBetter * 100;
    const lo = Math.min(w, b, basePct);
    const hi = Math.max(w, b, basePct);
    list.append(
      h(
        'li',
        {},
        h(
          'div',
          { class: 'move-label' },
          h('span', {}, sw.label),
          h(
            'span',
            { class: 'move-values' },
            // With a target nearly every run hits, or nearly none does, the chance does not move; the middle result does.
            Math.round(w) === Math.round(b) && money
              ? `middle result ${money(sw.p50Worse)} at ${value(sw, sw.worseValue)}, ${money(sw.p50Better)} at ${value(sw, sw.betterValue)}`
              : `${Math.round(w)}% at ${value(sw, sw.worseValue)}, ${Math.round(b)}% at ${value(sw, sw.betterValue)}`,
          ),
        ),
        h(
          'div',
          { class: 'move-track', 'aria-hidden': 'true' },
          at(h('span', { class: 'move-worse' }), lo, Math.max(0, basePct - lo)),
          at(h('span', { class: 'move-better' }), basePct, Math.max(0, hi - basePct)),
          at(h('span', { class: 'move-base' }), basePct, null),
        ),
      ),
    );
  }
  return h(
    'div',
    {},
    list,
    h('ul', { class: 'chart-key' }, h('li', {}, h('i', { class: 'key-worse' }), 'Chance at the worse end'), h('li', {}, h('i', { class: 'key-plan' }), 'Chance at the better end'), h('li', {}, h('i', { class: 'key-base' }), `Your plan today: ${Math.round(basePct)}%`)),
  );
}
