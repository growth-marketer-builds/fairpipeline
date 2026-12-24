// Step 3: the chance of hitting the target, and what each channel returns.
import { currencySymbol, paybackMonths, pct, plural } from '../../src/engine/format.js';
import { type Lever, type SimResult, type Swing } from '../../src/engine/types.js';
import { $, h } from './dom.js';
import { landingChart, movesList, spreadChart } from './charts.js';
import { resultIsFinite } from '../../src/engine/limits.js';
import { margin, teamCost, state, plan, money, say } from './state.js';

// ---------- Step 3: odds ----------
export function renderTargetFields() {
  const p = plan();
  if (!state.targetError) $<HTMLInputElement>('p-target').value = money(p.target).replace(/^[$£€]/, '');
  $<HTMLInputElement>('p-start').value = p.startMonth;
  $<HTMLSelectElement>('p-months').value = String(p.months);
  if (![...$<HTMLSelectElement>('p-months').options].some((o) => o.value === String(p.months))) $<HTMLSelectElement>('p-months').append(h('option', { value: String(p.months), selected: true }, plural(p.months, 'month')));
  $<HTMLSelectElement>('p-currency').value = p.currency;
}

export function renderOdds() {
  const b = state.base;
  if (!b) return;
  const p = plan();
  if (!resultIsFinite(b)) return showTooBig();
  $('odds').replaceChildren(
    h(
      'div',
      { class: 'odds' },
      h('div', {}, h('p', { class: 'odds-big' }, pct(b.pHit)), h('p', { class: 'odds-label' }, `chance of hitting ${money(p.target)}`), h('p', { class: 'odds-runs' }, `From a Monte Carlo simulation: ${b.trials.toLocaleString('en-US')} scenarios for your year, each with numbers picked from your ranges. A fresh ${b.trials.toLocaleString('en-US')} would usually move the chance by less than ${margin(b)}.`)),
      h(
        'ul',
        { class: 'bands' },
        h('li', {}, h('span', { class: 'b-label' }, 'A bad year'), h('span', { class: 'b-value' }, money(b.p10)), h('span', { class: 'b-what' }, 'P10: 1 scenario in 10 is lower')),
        h('li', {}, h('span', { class: 'b-label' }, 'The middle'), h('span', { class: 'b-value' }, money(b.p50)), h('span', { class: 'b-what' }, 'P50: half are lower, half higher')),
        h('li', {}, h('span', { class: 'b-label' }, 'A good year'), h('span', { class: 'b-value' }, money(b.p90)), h('span', { class: 'b-what' }, 'P90: 1 scenario in 10 is higher')),
      ),
      b.overCapacity > 0.25
        ? h('p', { class: 'odds-warn' }, h('b', {}, 'Your team is the limit. '), `In ${pct(b.overCapacity)} of months there are more opportunities than ${plural(p.team.reps, 'rep')} can work, and an opportunity nobody works is counted as lost. Add reps on the Channels step, or try "Hire two more sales reps" on the next step.`)
        : '',
      h('p', { class: 'odds-note' }, `Spend across the period: ${money(b.spend)}. About ${Math.round(b.wins)} won deals${b.spend > 0 ? `, so ${b.spend / Math.max(b.wins, 1) < 1 ? `under ${currencySymbol(p.currency)}1` : money(b.spend / Math.max(b.wins, 1))} of spend per won deal and ${perUnit(b.mean / b.spend)} of new bookings for every ${currencySymbol(p.currency)}1 of spend.` : '. No spend in this plan, so there is no spend per won deal or bookings per ' + currencySymbol(p.currency) + '1 to show.'}${teamCost(p) > 0 ? ` With the sales team's ${money(teamCost(p))}, it is ${money((b.spend + teamCost(p)) / Math.max(b.wins, 1))} per won deal in all.` : ''}${b.overCapacity > 0.05 && b.overCapacity <= 0.25 ? ` In ${pct(b.overCapacity)} of months there are more opportunities than your team can work.` : ''}`),
    ),
    returnsTable(b),
  );
  $('landing').replaceChildren(landingChart(b.monthly, money, p.target));
  $('spread').replaceChildren(spreadChart(b.totals, p.target, money));
  if (state.swings) {
    const value = (sw: Swing, v: number) => (sw.input === 'reps' ? plural(v, 'rep') : say().value(sw.input as Lever, v));
    $('moves').replaceChildren(movesList(state.swings, b.pHit * 100, value, 8, money));
  } else $('moves').replaceChildren(h('p', { class: 'status' }, 'Working out what moves the odds…'));
}

/** Money back per 1 of spend, such as "$5.80". */
const perUnit = (v: number) => (v >= 1000 ? money(v) : `${currencySymbol(plan().currency)}${v.toFixed(2)}`);

/** Payback in words, from the engine's rule. */
function payback(spend: number, bookings: number, gm: number): string {
  if (spend <= 0) return 'No spend';
  const m = paybackMonths(spend, bookings, gm);
  if (m === null) return 'No wins';
  return m < 1 ? 'Under a month' : `${m < 10 ? m.toFixed(1).replace(/\.0$/, '') : Math.round(m)} months`;
}

/** What each channel returns for its spend: new bookings, spend, spend per won deal (CAC) and bookings per 1 of spend. */
function returnsTable(r: SimResult): HTMLElement {
  const rows = r.channels.filter((c) => c.mean > 0 || c.spend > 0);
  const gm = plan().grossMargin ?? 0;
  return h(
    'section',
    { class: 'returns' },
    h('h2', { id: 'returns-h' }, 'What each channel returns'),
    h('p', { class: 'hint' }, `Averages across the scenarios, for the whole period. Spend per won deal is your marketing cost to win a customer (CAC), before sales salaries. Add what a rep costs on the Channels step to see the cost with the team.${gm ? ` Payback is the months of gross profit, at your ${Math.round(gm * 100)}% margin, that the new deals take to cover the spend that won them.` : ' Add your gross margin there to see payback.'}`),
    h('p', { class: 'hint scroll-hint' }, 'This table is wider than the screen. Swipe it sideways to see every column.'),
    h(
      'div',
      { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-labelledby': 'returns-h' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, ['Channel', 'New bookings', 'Spend', 'Won deals', 'Spend per won deal', `Bookings per ${currencySymbol(plan().currency)}1 spent`, ...(gm ? ['Payback'] : [])].map((x, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, x)))),
        h(
          'tbody',
          {},
          rows.map((c) =>
            h(
              'tr',
              {},
              h('th', { scope: 'row' }, c.name),
              h('td', { class: 'num' }, money(c.mean)),
              h('td', { class: 'num' }, money(c.spend)),
              h('td', { class: 'num' }, String(Math.round(c.wins))),
              h('td', { class: 'num' }, c.spend <= 0 ? 'No spend' : c.wins >= 0.5 ? money(c.spend / c.wins) : 'No wins'),
              h('td', { class: 'num' }, c.spend > 0 ? perUnit(c.mean / c.spend) : 'No spend'),
              gm ? h('td', { class: 'num' }, payback(c.spend, c.mean, gm)) : '',
            ),
          ),
        ),
      ),
    ),
  );
}

/** The target box cannot be used: take the old result off the page and say why, so nothing stale is read. */
export function showTargetError() {
  const why = state.targetError;
  if (!why) return;
  $('odds').replaceChildren(h('p', { class: 'odds-warn', role: 'alert' }, h('b', {}, 'No result. '), `${why} The odds come back when the target is a number above zero.`));
  $('landing').replaceChildren();
  $('spread').replaceChildren();
  $('moves').replaceChildren();
}

/** The numbers are so big that a result cannot be worked out: say so instead of drawing a broken chart. */
function showTooBig() {
  $('odds').replaceChildren(h('p', { class: 'odds-warn', role: 'alert' }, h('b', {}, 'No result. '), 'Some numbers in the plan are too big to work out. Lower the biggest ones on the Channels step.'));
  $('landing').replaceChildren();
  $('spread').replaceChildren();
  $('moves').replaceChildren();
}
