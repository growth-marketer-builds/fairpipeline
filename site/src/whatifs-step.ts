// Step 4: the what-ifs, ready-made and your own.
import { bestChannel } from '../../src/engine/simulate.js';
import { customScenario, runEach, runStacked } from '../../src/engine/scenarios.js';
import { pct, plural, type Outcome } from '../../src/engine/format.js';
import { type Levers } from '../../src/engine/types.js';
import { $, h, icon, TICK } from './dom.js';
import { state, plan, money, allScenarios } from './state.js';

// ---------- Step 4: what-ifs ----------
export function renderWhatIfs() {
  const b = state.base;
  if (!b) return;
  const results = state.scenarios;
  const list = $('whatifs');
  list.replaceChildren(
    ...allScenarios().map((sc) => {
      const r = results?.find((x) => x.scenario.id === sc.id);
      const on = state.selected.has(sc.id);
      return h(
        'li',
        {},
        h(
          'button',
          {
            type: 'button',
            class: 'whatif',
            'aria-pressed': on ? 'true' : 'false',
            onclick: () => {
              if (state.selected.has(sc.id)) state.selected.delete(sc.id);
              else state.selected.add(sc.id);
              renderWhatIfs();
              (document.querySelector(`[data-sc="${sc.id}"]`) as HTMLElement | null)?.focus();
            },
            'data-sc': sc.id,
          },
          h('span', { class: 'whatif-top' }, h('span', { class: 'whatif-name' }, sc.label), h('span', { class: 'whatif-box' }, icon(TICK))),
          r ? h('span', { class: 'whatif-odds' }, oddsWords(b, r.result)) : h('span', { class: 'whatif-says' }, 'Working…'),
          r && !(Math.round(b.pHit * 100) === Math.round(r.result.pHit * 100) && [0, 100].includes(Math.round(b.pHit * 100)))
            ? h('span', { class: 'whatif-mid' }, `Middle result ${money(b.p50)} to ${money(r.result.p50)}`)
            : '',
          h(
            'span',
            { class: 'whatif-says' },
            sc.id === 'best-dries-up'
              ? `${sc.says} In this plan that is ${plan().channels.find((c) => c.id === bestChannel(plan()))?.name ?? 'none'}.`
              : sc.id === 'two-reps' && r && Math.abs(r.deltaPoints) < 1 && r.result.p50 < b.p50 * 1.02
                ? `${sc.says} Here they move the chance by under a point and the middle by under 2%, so leads, not people, hold this plan back.`
                : sc.says,
          ),
        ),
      );
    }),
  );
  const picked = allScenarios().filter((x) => state.selected.has(x.id));
  if (!picked.length) {
    $('stack-result').replaceChildren(h('div', { class: 'stack-card' }, h('span', {}, 'Your plan today'), h('span', { class: 'big' }, pct(b.pHit)), h('span', { class: 'hint' }, `Middle result ${money(b.p50)}. Pick what-ifs below to stack them.`)));
    return;
  }
  const r = runStacked(plan(), picked, b);
  $('stack-result').replaceChildren(
    h(
      'div',
      { class: 'stack-card' },
      h('span', {}, picked.length === 1 ? picked[0]!.label : `${picked.length} what-ifs together`),
      h('span', { class: 'big' }, oddsWords(b, r)),
      h('span', { class: 'hint' }, `Middle result ${money(b.p50)} to ${money(r.p50)}. Bad year ${money(r.p10)}.`),
    ),
  );
}

/** Before and after, never "100% to 100%": when every run or no run hits both times, the middle (P50) shows the change. */
function oddsWords(from: Outcome, to: Outcome): HTMLElement {
  const a = Math.round(from.pHit * 100);
  const d = Math.round(to.pHit * 100) - a;
  if (d === 0 && (a === 0 || a === 100)) {
    const m = to.p50 - from.p50;
    return h('span', {}, a ? 'Every possible year hits ' : 'No possible year hits ', h('span', { class: m < 0 ? 'down' : m > 0 ? 'up' : '' }, `(middle ${money(from.p50)} to ${money(to.p50)})`));
  }
  return h('span', {}, `${pct(from.pHit)} to ${pct(to.pHit)} `, h('span', { class: d < 0 ? 'down' : d > 0 ? 'up' : '' }, d === 0 ? '(no change)' : `(${d > 0 ? 'up' : 'down'} ${plural(Math.abs(d), 'point')})`));
}

export function addCustom() {
  const num = (id: string) => {
    const v = $<HTMLInputElement>(id).value.trim();
    return v === '' ? undefined : Number(v);
  };
  const levers: Levers = {};
  // Out-of-range entries are pulled into range, and the status line says which ones were, so nothing changes silently.
  const kept: string[] = [];
  const within = (v: number, lo: number, hi: number, what: string, unit = '') => {
    const c = Math.max(lo, Math.min(hi, v));
    if (c !== v) kept.push(`${what} to ${c}${unit}`);
    return c;
  };
  const pctOf = (id: string, what: string) => {
    const v = num(id);
    return v === undefined || !Number.isFinite(v) ? undefined : within(v, -100, 500, what, '%') / 100;
  };
  const spend = pctOf('w-spend', 'spend change');
  const leads = pctOf('w-leads', 'leads change');
  const deal = pctOf('w-deal', 'deal size change');
  const win = pctOf('w-win', 'win rate change');
  if (spend) levers.spendPct = spend;
  if (leads) levers.leadsPct = leads;
  if (deal) levers.dealSizePct = deal;
  if (win) levers.winRatePct = win;
  const days = num('w-days');
  if (days && Number.isFinite(days)) levers.cycleDays = within(Math.round(days), -365, 365, 'extra days', ' days');
  const reps = num('w-reps');
  if (reps && Number.isFinite(reps)) levers.extraReps = within(Math.round(reps), -plan().team.reps, 200, 'reps added or lost');
  const pause = $<HTMLSelectElement>('w-pause').value;
  const months = num('w-pause-m') ?? 0;
  if (pause && months > 0) levers.pause = [{ channel: pause, fromMonth: 0, months: within(Math.round(months), 1, plan().months, 'months with no leads') }];
  if (!Object.keys(levers).length) {
    $('w-status').textContent = 'Change at least one number first.';
    return;
  }
  const name = $<HTMLInputElement>('w-name').value.trim() || `My what-if ${state.custom.length + 1}`;
  const sc = customScenario(name, levers);
  sc.id = `${sc.id}-${state.custom.length + 1}`;
  state.custom.push(sc);
  // Added on its own: it joins the stack only when the visitor ticks it, so the stacked result never changes by surprise.
  state.scenarios = [...(state.scenarios ?? []), ...runEach(plan(), [sc], state.base!)];
  state.ai = null;
  $('w-status').textContent = `Added "${sc.label}".${kept.length ? ` Kept in range: ${kept.join(', ')}.` : ''} Pick it to stack it with others.`;
  renderWhatIfs();
}

export function renderPauseOptions() {
  if (!state.plan) return;
  $('w-pause').replaceChildren(h('option', { value: '' }, 'None'), h('option', { value: 'best' }, 'My best channel'), ...plan().channels.filter((c) => c.on).map((c) => h('option', { value: c.id }, c.name)));
}
