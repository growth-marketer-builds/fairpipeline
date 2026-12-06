// Step 6: the one-page board summary.
import { LEVER_LABEL } from '../../src/engine/sensitivity.js';
import { PRESETS, worstTwo } from '../../src/engine/scenarios.js';
import { chanceShift, monthName, pct, plural, rate } from '../../src/engine/format.js';
import { quantile } from '../../src/engine/random.js';
import { type Lever, type SimResult } from '../../src/engine/types.js';
import { fixIsValid, tryFix } from '../../src/board/evidence.js';
import { cfoRead, onOwnHistory } from '../../src/board/fixed.js';
import { $, h } from './dom.js';
import { landingChart } from './charts.js';
import { margin, teamCost, state, plan, money, boardCtx } from './state.js';

// ---------- Step 6: board page ----------
export function renderSheet() {
  const b = state.base;
  const p = plan();
  if (!b) return;
  const sheet = $('sheet');
  if (!state.scenarios) {
    sheet.replaceChildren(h('p', { class: 'status' }, 'Working out the what-ifs…'));
    return;
  }
  const worst = worstTwo(state.scenarios.filter((x) => PRESETS.some((pr) => pr.id === x.scenario.id) || state.custom.some((c) => c.id === x.scenario.id)));
  const col = (title: string, r: SimResult, cls = '', note = '') =>
    h(
      'section',
      { class: cls },
      h('h3', {}, title),
      h('p', { class: 'c-odds' }, pct(r.pHit)),
      h('p', { class: 'hint' }, note || 'chance of hitting the target'),
      h(
        'dl',
        {},
        h('dt', {}, 'Bad year (P10)'),
        h('dd', {}, money(r.p10)),
        h('dt', {}, 'Middle (P50)'),
        h('dd', {}, money(r.p50)),
        h('dt', {}, 'Good year (P90)'),
        h('dd', {}, money(r.p90)),
        h('dt', {}, 'Spend'),
        h('dd', {}, money(r.spend)),
        ...(teamCost(p) > 0 ? [h('dt', {}, 'Sales team cost'), h('dd', {}, money(teamCost(p))), h('dt', {}, 'Cost per won deal, all in'), h('dd', {}, money((r.spend + teamCost(p)) / Math.max(r.wins, 1)))] : []),
        h('dt', {}, 'Won deals'),
        h('dd', {}, String(Math.round(r.wins))),
      ),
    );
  const ctx = boardCtx();
  const read = ctx ? cfoRead(ctx) : null;
  // The same plan with every number that is more hopeful than the visitor's own file set to the file.
  const own = ctx ? onOwnHistory(ctx) : null;
  const qs = read?.questions ?? [];
  const moves = (state.swings ?? []).slice(0, 3);
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  // Commit: 80% of runs reach it. Stretch: 20% of runs reach it.
  const commit = quantile(b.totals, 0.2);
  const stretch = quantile(b.totals, 0.8);
  const first = read?.fixFirst;
  const firstMove = ctx && first?.fix && fixIsValid(ctx.plan, first.fix) ? tryFix(ctx, first.fix).after.pHit : null;
  // The assumption the odds hang on, in words: "leads per month in Events", and the value its fix tries.
  const fc = first?.check;
  const what = fc && 'input' in fc && fc.input !== 'reps' && 'channel' in fc ? `${LEVER_LABEL[fc.input as Lever].toLowerCase()} in ${p.channels.find((c) => c.id === fc.channel)?.name ?? 'one channel'}` : 'hiring';
  const at = first?.fixLabel?.split(':')[1]?.split(',')[0]?.trim();
  // "0% of runs" reads like a rounding slip, so the ends are said in words.
  const reach = (x: number) => (x < 0.005 ? 'No possible year reaches it' : x > 0.995 ? 'Every possible year reaches it' : `${pct(x)} of possible years reach it`);
  const ask =
    b.pHit >= 0.95
      ? `Agree the ${money(p.target)} target, and ask whether it is set too low: ${reach(b.pHit).toLowerCase()}, and 20% of possible years reach ${money(stretch)}.`
      : b.pHit >= 0.8
        ? `Agree the ${money(p.target)} target: ${pct(b.pHit)} of possible years reach it.`
        : b.pHit < 0.005
          ? `Change the plan or the target. No possible year reaches ${money(p.target)}, and even a good year (P90) brings in ${money(b.p90)}. A commit of ${money(commit)} is reached in 80% of possible years.`
          : `Agree a commit of ${money(commit)}, or check ${what} first${at && firstMove !== null && Math.round(firstMove * 100) !== Math.round(b.pHit * 100) ? `: if it comes in at ${at}, the chance of ${money(p.target)} ${firstMove < b.pHit ? 'falls' : 'rises'} from ${pct(b.pHit)} to ${pct(firstMove)}` : ''}.`;
  // Commit, target and stretch in order of size, so a target below the commit or above the stretch sits where it falls.
  const headline = [
    { k: 'Commit', v: commit, w: '80% of possible years reach it' },
    { k: 'Target', v: p.target, w: `${reach(b.pHit)}${b.pHit >= 0.005 && b.pHit <= 0.995 ? `, give or take ${margin(b)}` : ''}${own ? `; ${pct(own.result.pHit)} on our own history` : ''}` },
    { k: 'Stretch', v: stretch, w: '20% of possible years reach it' },
  ]
    .sort((x, y) => x.v - y.v)
    .map((r) => h('p', { class: 'commit' }, h('span', { class: 'k' }, r.k), h('span', { class: 'v' }, money(r.v)), h('span', { class: 'w' }, r.w)));
  sheet.replaceChildren(
    h('h2', {}, p.name),
    h('p', { class: 'sheet-sub' }, `Target ${money(p.target)} of new bookings, ${monthName(p.startMonth)} for ${plural(p.months, 'month')}. ${plural(p.channels.filter((c) => c.on).length, 'channel')}, ${plural(p.team.reps, 'sales rep')}.`),
    h(
      'div',
      { class: 'headline' },
      ...headline,
    ),
    h('p', { class: 'ask' }, h('b', {}, 'The decision we need: '), ask),
    h(
      'div',
      { class: 'sheet-cols top' },
      h(
        'div',
        { class: 'compare' },
        col('Our plan', b, 'base'),
        own ? col('On our own history', own.result, 'history', `chance of the target with ${['', 'one number', 'two numbers', 'three numbers', 'four numbers'][own.changed] ?? `${own.changed} numbers`} set to our deals file`) : null,
      ),
      worst.length
        ? h(
            'div',
            {},
            h('h3', {}, 'What could knock it off course'),
            h('ul', {}, worst.map((w) => h('li', {}, `${w.scenario.label}: ${chanceShift(b, w.result, money).replace(/^your chance/, `the chance of ${money(p.target)}`)}${/P50/.test(chanceShift(b, w.result, money)) ? '' : `, and the middle result to ${money(w.result.p50)}`}.`))),
          )
        : h('div', {}),
    ),
    h(
      'div',
      { class: 'sheet-cols' },
      h(
        'div',
        {},
        h('h3', {}, 'When the money lands'),
        landingChart(b.monthly, money, plan().target, true),
      ),
      h(
        'div',
        {},
        h('h3', {}, 'What moves the odds most'),
        moves.length ? h('ul', {}, moves.map((m) => h('li', {}, pct(m.pWorse) === pct(m.pBetter) ? `${m.label}: the middle result goes from ${money(m.p50Worse)} to ${money(m.p50Better)}` : `${m.label}: ${pct(m.pWorse)} to ${pct(m.pBetter)}`))) : h('p', { class: 'hint' }, 'Still working this out.'),
        h('h3', {}, 'Questions to expect'),
        h(
          'ul',
          {},
          qs.map((q) =>
            q.prompt
              ? h('li', { class: 'to-fill' }, h('b', {}, q.q), ' ', h('span', { class: 'to-fill-tag' }, 'To fill in before the meeting, not our answer:'), ' ', q.a.text, h('span', { class: 'to-fill-line' }, ' '))
              : h('li', {}, h('b', {}, q.q), ' ', q.a.text),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'assumptions' },
      h('h3', {}, 'Assumptions (likely values per month)'),
      p.channels.some((c) => c.on && c.growth) ? h('p', { class: 'hint' }, 'Leads show the first month, then how much they grow or shrink each month after it.') : '',
    h(
      'div',
      { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'Assumptions' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, ['Channel', 'Spend', 'Leads', 'Lead to opp.', 'Win rate', 'Deal size', 'Days to close'].map((x, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, x)))),
        h(
          'tbody',
          {},
          p.channels
            .filter((c) => c.on)
            .map((c) => h('tr', {}, h('th', { scope: 'row' }, c.name), h('td', { class: 'num' }, money(c.spend.likely)), h('td', { class: 'num' }, `${Math.round(c.leads.likely)}${c.growth ? `, ${c.growth > 0 ? '+' : '-'}${+(Math.abs(c.growth) * 100).toFixed(1)}% a month` : ''}`), h('td', { class: 'num' }, rate(c.leadToOpp.likely)), h('td', { class: 'num' }, rate(c.oppToWin.likely)), h('td', { class: 'num' }, money(c.dealSize.likely)), h('td', { class: 'num' }, String(Math.round(c.daysToClose.likely))))),
        ),
      ),
    ),
    ),
    h('p', { class: 'sheet-foot' }, `Made with FairPipeline on ${today}. Every result here comes from ${b.trials.toLocaleString('en-US')} possible years, each with every number picked from its low, likely and high range. The chance is the share of those years that reach the target. It shows what these assumptions add up to; it is not a forecast.`),
  );
}
