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

/** Revenue by the month it lands: middle result as a bar, a bad-to-good month as a thin line. */
export function landingChart(months: MonthBand[], money: (v: number) => string, compact = narrow()): HTMLElement {
  const W = compact ? 360 : 720;
  const H = compact ? 230 : 260;
  const L = compact ? 50 : 56;
  const B = 28;
  const T = 12;
  const max = Math.max(1, ...months.map((m) => m.p90));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const slot = (W - L - 8) / months.length;
  const bw = Math.max(4, Math.min(28, slot * 0.55));
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const total = months.reduce((a, m) => a + m.p50, 0);
  const peak = months.reduce((a, m) => (m.p50 > a.p50 ? m : a), months[0]!);
  svg.setAttribute('aria-label', `New bookings landing by month. Middle results add up to ${money(total)}. The biggest month is ${monthName(peak.month)} at ${money(peak.p50)}. The table below has every month.`);
  for (let v = 0; v <= top + 1e-9; v += step) {
    svg.append(s('line', { class: 'grid', x1: L, x2: W, y1: y(v), y2: y(v) }));
    svg.append(s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, money(v)));
  }
  svg.append(s('line', { class: 'axis', x1: L, x2: W, y1: y(0), y2: y(0) }));
  const every = Math.max(1, Math.ceil(36 / slot));
  months.forEach((m, i) => {
    const cx = L + slot * i + slot / 2;
    const g = s('g', {});
    const r = Math.min(4, bw / 2);
    const top0 = y(m.p50);
    const hgt = Math.max(0, y(0) - top0);
    // Rounded at the data end only, square on the baseline.
    const d = hgt > r ? `M${cx - bw / 2},${y(0)}V${top0 + r}a${r},${r} 0 0 1 ${r},-${r}h${bw - 2 * r}a${r},${r} 0 0 1 ${r},${r}V${y(0)}Z` : `M${cx - bw / 2},${y(0)}h${bw}v-${hgt}h-${bw}Z`;
    g.append(s('path', { class: 'bar', d }));
    if (m.p90 > m.p10) g.append(s('line', { class: 'whisker', x1: cx, x2: cx, y1: y(m.p10), y2: y(m.p90) }));
    const hit = s('rect', { class: 'hit', x: cx - slot / 2, y: T, width: slot, height: H - T - B });
    const say = `${monthName(m.month)}: middle ${money(m.p50)}. Bad month ${money(m.p10)}, good month ${money(m.p90)}.`;
    hit.addEventListener('mousemove', (e) => (g.classList.add('hover'), showTip(e, say)));
    hit.addEventListener('mouseleave', () => (g.classList.remove('hover'), hideTip()));
    g.append(hit);
    svg.append(g);
    if (i % every === 0) svg.append(s('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, monthName(m.month, true)));
  });
  return h(
    'div',
    {},
    svg,
    table(
      'New bookings landing by month',
      ['Month', 'Bad month (P10)', 'Middle (P50)', 'Good month (P90)'],
      months.map((m) => [monthName(m.month), money(m.p10), money(m.p50), money(m.p90)]),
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
  svg.setAttribute('aria-label', `Spread of ${n.toLocaleString('en-US')} runs from about ${money(lo)} to ${money(hi)}. ${Math.round(share * 100)}% of runs reach the target of ${money(target)}.`);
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
    const say = `${c.toLocaleString('en-US')} runs between ${money(minX + i * width)} and ${money(minX + (i + 1) * width)}.`;
    bar.addEventListener('mousemove', (e) => showTip(e, say));
    bar.addEventListener('mouseleave', hideTip);
    svg.append(bar);
  });
  const tx = x(target);
  svg.append(s('line', { class: 'target-line', x1: tx, x2: tx, y1: 10, y2: y(0) }));
  const anchor = tx > W * 0.8 ? 'end' : tx < W * 0.2 ? 'start' : 'middle';
  svg.append(s('text', { class: 'target-label', x: tx, y: 14, 'text-anchor': anchor }, `Target ${money(target)}`));
  // The end bars also hold the few runs past the edges, so their labels say so.
  const edge = (v: number) => (v === minX && (sorted[0] ?? v) < minX ? `${money(v)} and below` : v === maxX && (sorted[n - 1] ?? v) > maxX ? `${money(v)} and above` : money(v));
  for (const v of [minX, (minX + maxX) / 2, maxX]) svg.append(s('text', { x: x(v), y: H - 8, 'text-anchor': v === minX ? 'start' : v === maxX ? 'end' : 'middle' }, edge(v)));
  const key = h('ul', { class: 'chart-key' }, h('li', {}, h('i', { class: 'key-worse' }), 'Runs that miss the target'), h('li', {}, h('i', { class: 'key-plan' }), 'Runs that hit it'), h('li', {}, h('i', { class: 'key-target' }), 'Your target'));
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
