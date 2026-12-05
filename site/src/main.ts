// The FairPipeline page: six steps, all in the browser. Nothing leaves it except the visitor's own AI calls.
import { bestChannel, simulate } from '../../src/engine/simulate.js';
import { sensitivitySteps, LEVER_LABEL } from '../../src/engine/sensitivity.js';
import { PRESETS, customScenario, runEach, runStacked, worstTwo, type ScenarioResult } from '../../src/engine/scenarios.js';
import { blankPlan, channelTemplate, KIND_LABEL, planProblems, readPlan } from '../../src/engine/plan.js';
import { chanceShift, currencySymbol, paybackMonths, money as fmtMoney, monthName, pct, rate, type Outcome } from '../../src/engine/format.js';
import { quantile } from '../../src/engine/random.js';
import type { ChannelKind, Lever, Levers, Plan, Range, Scenario, SimResult, Swing } from '../../src/engine/types.js';
import { ORRINVALE_PLAN } from '../../src/samples/orrinvale.js';
import { orrinvaleDealsCsv } from '../../src/samples/deals.js';
import { parseCsv, parseMoney, type DateOrder } from '../../src/csv/read.js';
import { applyHistory, attachHistory, defaultTargets, FIELD_LABEL, guessColumns, readDeals, summarise, type ChannelHistory, type Field, type Mapping } from '../../src/csv/history.js';
import type { BoardContext } from '../../src/board/context.js';
import { PERSONAS, checkKey, fixIsValid, tryFix, verify, type Objection, type PersonaId, type Verified } from '../../src/board/evidence.js';
import { answerCheck, cfoRead, fixedChallenges, onOwnHistory, sayFor } from '../../src/board/fixed.js';
import { DEFAULT_MODEL, MODELS } from '../../src/board/ai.js';
import { $, download, h, icon, store, stored, tick, TICK } from './dom.js';
import { NARROW, landingChart, movesList, spreadChart } from './charts.js';

const TRIALS = 4000;
/** The 95% sampling margin on the chance, in whole points, rounded up: at most 2 points at 4,000 runs. */
const margin = (b: SimResult) => {
  // Rounded up, so the margin shown is never smaller than the real one.
  const n = Math.max(1, Math.ceil(196 * Math.sqrt((b.pHit * (1 - b.pHit)) / b.trials)));
  return n === 1 ? '1 point' : `${n} points`;
};
/** The sales team's cost across the period, or 0 when no cost per rep is given. */
const teamCost = (p: Plan) => (p.team.costPerRep ?? 0) * p.team.reps * p.months;
// The drivers use the same number of runs and the same seed as the result and the fixes, so their odds line up.
const SENS_TRIALS = TRIALS;

// ---------- State ----------
interface State {
  plan: Plan | null;
  step: number;
  base: SimResult | null;
  scenarios: ScenarioResult[] | null;
  swings: Swing[] | null;
  /** The plan the results above belong to, as JSON. */
  resultsFor: string;
  /** Every source in the visitor's file, and where each one goes. */
  history: ChannelHistory[];
  targets: Record<string, string>;
  byChannel: Record<string, ChannelHistory>;
  selected: Set<string>;
  custom: Scenario[];
  ai: { challenges: Objection[]; risky: Objection[]; history: Objection[]; fixFirst: Objection | null; questions: { q: string; a: Objection }[] } | null;
  aiFor: string;
}
const state: State = { plan: null, step: 1, base: null, scenarios: null, swings: null, resultsFor: '', history: [], targets: {}, byChannel: {}, selected: new Set(), custom: [], ai: null, aiFor: '' };

/**
 * A file fills the channels but not the target or the team. After an import onto the starter plan, step 2 says so
 * and offers the won new bookings of the file's last 12 months as a starting target.
 */
let nudge: { won: number; deals: number; to: Date } | null = null;

/** The visitor's key, kept in this tab's memory. Saved to the device only if they tick remember. */
let aiKey = '';

const plan = () => state.plan!;
const money = (v: number) => fmtMoney(v, state.plan?.currency ?? 'USD');
const say = () => sayFor(plan());
const announce = (t: string) => {
  const el = $('announce');
  el.textContent = '';
  setTimeout(() => (el.textContent = t), 30);
};

// ---------- Steps ----------
const STEPS = ['Start', 'Channels', 'Odds', 'What-if', 'Board room', 'Board page'];

function renderStepper() {
  const ol = $('stepper');
  ol.replaceChildren(
    ...STEPS.map((name, i) =>
      h(
        'li',
        {},
        h(
          'button',
          { type: 'button', 'aria-current': state.step === i + 1 ? 'step' : false, onclick: () => go(i + 1) },
          h('span', { class: 'num', 'aria-hidden': 'true' }, String(i + 1)),
          h('span', { class: 'visually-hidden' }, `Step ${i + 1}: `),
          name,
        ),
      ),
    ),
  );
}

async function go(step: number, focus = true) {
  if (step > 1 && !state.plan) step = 1;
  if (step >= 3 && state.plan && planProblems(plan()).length) {
    step = 2;
    showProblems();
  }
  state.step = step;
  for (const s of document.querySelectorAll<HTMLElement>('section.step')) s.hidden = s.dataset.step !== String(step);
  $('steps-nav').hidden = !state.plan;
  $('plan-bar').hidden = !state.plan || step === 1;
  renderStepper();
  renderPlanBar();
  if (focus) {
    const h1 = document.querySelector<HTMLElement>(`section.step[data-step="${step}"] h1`);
    h1?.focus();
    window.scrollTo({ top: 0 });
    announce(`Step ${step} of 6: ${STEPS[step - 1]}`);
  }
  if (step === 2) renderChannels();
  if (step === 3) {
    renderTargetFields();
    await refresh();
  }
  if (step === 4) await refresh();
  if (step === 5) await refresh();
  if (step === 6) await refresh();
}

function renderPlanBar() {
  if (!state.plan) return;
  $('plan-title').textContent = plan().name;
  $('plan-sub').textContent = `· target ${money(plan().target)} in ${plan().months} months from ${monthName(plan().startMonth)}`;
}

function setPlan(p: Plan, opts: { keepHistory?: boolean } = {}) {
  state.plan = p;
  state.custom = [];
  state.selected = new Set();
  state.ai = null;
  state.resultsFor = '';
  if (!opts.keepHistory) {
    nudge = null;
    state.history = [];
    state.targets = {};
    state.byChannel = {};
  }
}

function changed() {
  state.resultsFor = '';
  renderPlanBar();
}

// ---------- Results, worked out as needed ----------
let generation = 0;

async function refresh() {
  if (!state.plan || planProblems(plan()).length) return;
  const key = JSON.stringify(plan());
  const gen = ++generation;
  if (state.resultsFor !== key) {
    state.base = simulate(plan(), {}, { trials: TRIALS });
    state.scenarios = null;
    state.swings = null;
    state.resultsFor = key;
  }
  renderCurrent();
  if (!state.scenarios) {
    await tick();
    if (gen !== generation) return;
    state.scenarios = runEach(plan(), allScenarios(), state.base!);
    renderCurrent();
  }
  if (!state.swings) {
    const it = sensitivitySteps(plan(), state.base!, SENS_TRIALS);
    for (;;) {
      await tick();
      if (gen !== generation) return;
      const r = it.next();
      if (r.done) {
        state.swings = r.value;
        break;
      }
    }
    renderCurrent();
  }
}

function renderCurrent() {
  if (state.step === 3) renderOdds();
  if (state.step === 4) renderWhatIfs();
  if (state.step === 5) renderBoard();
  if (state.step === 6) renderSheet();
}

const allScenarios = () => [...PRESETS, ...state.custom];

// ---------- Step 1: start ----------
/** The example's odds on the start screen, worked out live from the same engine. */
function renderPreview() {
  const r = simulate(ORRINVALE_PLAN, {}, { trials: 4000 });
  const m = (v: number) => fmtMoney(v, ORRINVALE_PLAN.currency);
  $('preview').replaceChildren(
    h(
      'div',
      { class: 'preview-row' },
      h('p', { class: 'preview-odds' }, h('span', { class: 'odds-big' }, pct(r.pHit)), h('span', {}, ` chance that Orrinvale hits its ${m(ORRINVALE_PLAN.target)} target`)),
      h('p', { class: 'preview-bands' }, `A bad year (P10) ${m(r.p10)}, the middle ${m(r.p50)}, a good year (P90) ${m(r.p90)}.`),
      h('button', { type: 'button', class: 'button secondary', onclick: startExample }, 'See how it gets there'),
    ),
  );
}


function startExample() {
  setPlan(JSON.parse(JSON.stringify(ORRINVALE_PLAN)) as Plan);
  const rows = parseCsv(orrinvaleDealsCsv());
  const read = readDeals(rows, guessColumns(rows[0]!));
  state.history = summarise(read.deals);
  state.targets = defaultTargets(plan(), state.history);
  state.byChannel = attachHistory(plan(), state.history, state.targets);
  void go(3);
}

interface PendingImport {
  rows: string[][];
  mapping: Mapping;
  dateOrder?: DateOrder;
  name: string;
}
let pending: PendingImport | null = null;

function startImport(text: string, name: string) {
  const rows = parseCsv(text, { keepBlank: true });
  const headerAt = rows.findIndex((r) => r.some((c) => c));
  if (headerAt < 0 || rows.length - headerAt < 2) {
    $('start-status').textContent = 'That file has no rows to read. Check it is a CSV export of deals.';
    return;
  }
  const body = rows.slice(headerAt);
  pending = { rows: body, mapping: guessColumns(body[0]!), name };
  renderImport();
  $('import').hidden = false;
  $('import-h').focus();
}

function renderImport() {
  if (!pending) return;
  const p = pending;
  const headers = p.rows[0]!;
  const read = readDeals(p.rows, p.mapping, p.dateOrder);
  const unsure = new Set(p.mapping.unsure);
  const need: Field[] = ['source', 'created', 'closed', 'amount', 'stage', 'outcome', 'name'];
  // Blank rows are left out quietly; rows with something in them but no usable date are counted apart.
  const blank = read.skipped.filter((x) => x.why === 'nothing to read in this row').length;
  const other = read.skipped.length - blank;
  const askDates = !read.dateOrderSure || !!p.dateOrder;
  const rowsNote = `${blank ? `, ${blank.toLocaleString('en-US')} blank ${blank === 1 ? 'row' : 'rows'} left out` : ''}${other ? `, ${other.toLocaleString('en-US')} ${other === 1 ? 'row' : 'rows'} skipped with no date created` : ''}`;
  // Open deals are read, but they only count toward opportunities a month, so the summary says so.
  const openN = read.deals.filter((d) => d.outcome === 'open').length;
  const openNote = openN
    ? ` ${openN.toLocaleString('en-US')} ${openN === 1 ? 'deal is' : 'deals are'} still open: ${openN === 1 ? 'it counts' : 'they count'} toward opportunities a month, not toward win rates, deal sizes or days to close. Deals already in progress are covered by the "already running" switch on the Channels step.`
    : '';
  $('import-summary').textContent = `${p.name}: ${read.deals.length.toLocaleString('en-US')} deals read${rowsNote}.${openNote} ${
    unsure.size || askDates ? 'Look at the items marked "Please check" below before you go on.' : 'Every column matched a known export. Have a look before you go on.'
  }`;
  // Won or lost can be read from the stage ("Closed Won"), so a file with a stage and no status column is fine.
  const sure = (f: Field) => p.mapping.columns[f] !== null && !unsure.has(f);
  const tagFor = (f: Field) => {
    if (sure(f)) return h('span', { class: 'tag tag-sure' }, 'Matched');
    if (f === 'outcome' && p.mapping.columns.outcome === null && sure('stage')) return h('span', { class: 'tag tag-sure' }, `Read from ${headers[p.mapping.columns.stage!] || 'the stage'}`);
    if (f === 'stage' && p.mapping.columns.stage === null && sure('outcome')) return h('span', { class: 'tag tag-sure' }, 'Not needed: the status says won or lost');
    return f === 'name' ? null : h('span', { class: 'tag tag-unsure' }, 'Please check');
  };
  $('import-columns').replaceChildren(
    h(
      'div',
      { class: 'map-grid' },
      need.map((f) => {
        const id = `map-${f}`;
        const sel = h(
          'select',
          {
            id,
            ...(p.mapping.notes?.[f] && unsure.has(f) ? { 'aria-describedby': `${id}-note` } : {}),
            onchange: (e: Event) => {
              const v = (e.target as HTMLSelectElement).value;
              p.mapping.columns[f] = v === '' ? null : Number(v);
              p.mapping.unsure = p.mapping.unsure.filter((x) => x !== f);
              renderImport();
            },
          },
          h('option', { value: '', selected: p.mapping.columns[f] === null }, 'Not in my file'),
          headers.map((hd, i) => h('option', { value: String(i), selected: p.mapping.columns[f] === i }, hd || `Column ${i + 1}`)),
        );
        return h(
          'div',
          { class: 'field' },
          h('label', { for: id }, FIELD_LABEL[f], ' ', tagFor(f)),
          sel,
          p.mapping.notes?.[f] && unsure.has(f) ? h('p', { class: 'hint', id: `${id}-note` }, p.mapping.notes[f]!) : null,
        );
      }),
    ),
  );
  // Dates like 03/04/2026 can be read two ways; ask only when the file does not settle it.
  if (!read.dateOrderSure || p.dateOrder) {
    const radio = (v: DateOrder, label: string) =>
      h('label', { class: 'switch' }, h('input', { type: 'radio', name: 'date-order', value: v, checked: read.dateOrder === v, onchange: () => ((p.dateOrder = v), renderImport()) }), h('span', {}, label));
    $('import-dates').replaceChildren(h('fieldset', { class: 'field' }, h('legend', {}, 'How are dates written in your file? ', h('span', { class: 'tag tag-unsure' }, 'Please check')), radio('MDY', 'Month first, as in 03/14/2026'), radio('DMY', 'Day first, as in 14/03/2026')));
  } else $('import-dates').replaceChildren();
  const preview = read.deals.slice(0, 4);
  $('import-preview').replaceChildren(
    h('h3', { class: 'small-h' }, 'The first deals, as we read them'),
    h(
      'div',
      { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'The first deals, as we read them' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, ['Source', 'Created', 'Closed', 'Amount', 'Result'].map((x) => h('th', { scope: 'col' }, x)))),
        h(
          'tbody',
          {},
          preview.map((d) => h('tr', {}, h('td', {}, d.source), h('td', {}, d.created?.toISOString().slice(0, 10) ?? ''), h('td', {}, d.closed?.toISOString().slice(0, 10) ?? ''), h('td', { class: 'num' }, d.amount === null ? '' : money(d.amount)), h('td', {}, d.outcome))),
        ),
      ),
    ),
    read.skipped.length ? h('p', { class: 'hint' }, `Skipped: ${read.skipped.slice(0, 5).map((s) => `row ${s.row} (${s.why})`).join(', ')}${read.skipped.length > 5 ? ` and ${read.skipped.length - 5} more` : ''}.`) : '',
    read.notes.length ? h('p', { class: 'hint' }, `Kept with a gap: ${read.notes.slice(0, 3).map((s) => `row ${s.row}, ${s.why}`).join('; ')}${read.notes.length > 3 ? ` and ${read.notes.length - 3} more` : ''}.`) : '',
  );
  const hs = summarise(read.deals);
  const base = state.plan ?? blankPlan();
  const targets = { ...defaultTargets(base, hs), ...Object.fromEntries(Object.entries(state.targets).filter(([k]) => hs.some((x) => x.source === k))) };
  state.targets = targets;
  const options = (src: string) => [
    ...base.channels.map((c) => h('option', { value: c.id, selected: targets[src] === c.id }, c.name)),
    ...(Object.keys(KIND_LABEL) as ChannelKind[]).map((k) => h('option', { value: `new:${k}`, selected: targets[src] === `new:${k}` }, `New channel: ${KIND_LABEL[k]}`)),
    h('option', { value: 'skip', selected: targets[src] === 'skip' }, 'Leave out'),
  ];
  $('import-sources').replaceChildren(
    h(
      'div',
      { class: 'table-wrap sources', tabindex: 0, role: 'region', 'aria-label': 'Sources in your file' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, ['Source in your file', 'Deals', 'Win rate', 'Middle deal', 'Middle days to close', 'Goes to'].map((x, i) => h('th', { scope: 'col', class: i && i < 5 ? 'num' : '' }, x)))),
        h(
          'tbody',
          {},
          hs.map((x, i) =>
            h(
              'tr',
              {},
              h('th', { scope: 'row' }, x.source),
              h('td', { class: 'num' }, String(x.deals)),
              h('td', { class: 'num' }, x.winRate === null ? 'too few closed' : `${rate(x.winRate)} of ${x.won + x.lost}`),
              h('td', { class: 'num' }, x.deal ? money(x.deal.likely) : ''),
              h('td', { class: 'num' }, x.days ? `${Math.round(x.days.likely)}` : ''),
              h(
                'td',
                {},
                h('label', { class: 'visually-hidden', for: `src-${i}` }, `Channel for ${x.source}`),
                h('select', { id: `src-${i}`, onchange: (e: Event) => (targets[x.source] = (e.target as HTMLSelectElement).value) }, options(x.source)),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  const thin = hs.filter((x) => x.won + x.lost < 10).map((x) => x.source);
  $('import-sources').append(
    h(
      'p',
      { class: 'hint' },
      thin.length
        ? `${thin.join(', ')} ${thin.length === 1 ? 'has' : 'have'} fewer than 10 closed deals, so ${thin.length === 1 ? 'its' : 'their'} win rate and deal size are a rough guide. The ranges taken from them are kept wide for that reason.`
        : 'Every source has at least 10 closed deals.',
    ),
  );
  state.history = hs;
  $<HTMLButtonElement>('import-use').disabled = !read.deals.length || p.mapping.columns.created === null;
  $('import-status').textContent = p.mapping.columns.created === null ? 'Pick the column with the date each deal was created.' : '';
}

function useImport(fill: boolean) {
  if (!pending) return;
  const base = state.plan ?? blankPlan();
  // A plan nobody has touched is only the starter: channels the file does not fill are switched off.
  const starter = JSON.stringify(base) === JSON.stringify(blankPlan());
  const read = readDeals(pending.rows, pending.mapping, pending.dateOrder);
  const currency = read.currency;
  nudge = null;
  if (fill && starter) nudge = lastYearWon(read.deals);
  if (fill) {
    const r = applyHistory(base, state.history, state.targets);
    if (starter) for (const c of r.plan.channels) if (!r.byChannel[c.id]) c.on = false;
    if (currency) r.plan.currency = currency;
    const zeroSpend = r.plan.channels.filter((c) => c.on && r.byChannel[c.id] && c.spend.likely === 0).map((c) => c.name);
    const keep = { history: state.history, targets: { ...state.targets } };
    setPlan(r.plan, { keepHistory: true });
    state.history = keep.history;
    // New channels now have ids: point their sources at them.
    for (const [src, to] of Object.entries(keep.targets)) {
      if (to.startsWith('new:')) {
        const id = Object.keys(r.byChannel).find((cid) => r.byChannel[cid]!.source.split(', ').includes(src));
        keep.targets[src] = id ?? 'skip';
      }
    }
    state.targets = keep.targets;
    state.byChannel = r.byChannel;
    announce(`Filled ${r.changed.length} channels from your file.${zeroSpend.length ? ` Your file has no spend, so ${zeroSpend.join(', ')} start at zero spend: add it on this step.` : ''}`);
  } else {
    if (!state.plan) setPlan(base, { keepHistory: true });
    state.byChannel = attachHistory(plan(), state.history, state.targets);
    if (currency && currency !== plan().currency) announce(`Your file's amounts are in ${currency} and your plan is in ${plan().currency}. Compare deal sizes with that in mind, or change the plan's currency on step 1.`);
  }
  pending = null;
  $('import').hidden = true;
  state.resultsFor = '';
  void go(2);
}

// ---------- Step 2: channels ----------

function lastYearWon(deals: { closed: Date | null; amount: number | null; outcome: string }[]): { won: number; deals: number; to: Date } | null {
  const won = deals.filter((d) => d.outcome === 'won' && d.closed && d.amount !== null && d.amount > 0);
  if (!won.length) return { won: 0, deals: 0, to: new Date() };
  const to = new Date(Math.max(...won.map((d) => d.closed!.getTime())));
  const from = to.getTime() - 365 * 86_400_000;
  const last = won.filter((d) => d.closed!.getTime() > from);
  return { won: last.reduce((a, d) => a + d.amount!, 0), deals: last.length, to };
}

function renderNudge() {
  const box = $('import-nudge');
  box.hidden = !nudge;
  if (!nudge) return box.replaceChildren();
  const n = nudge;
  const p = plan();
  const tidy = n.won >= 1e6 ? Math.round(n.won / 1e5) * 1e5 : Math.round(n.won / 1e4) * 1e4;
  const when = n.to.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  box.replaceChildren(
    h('h2', { id: 'nudge-h' }, 'Your file cannot set two numbers'),
    h(
      'p',
      {},
      `The target and the sales team are still the starter values: a ${money(p.target)} target and ${p.team.reps} ${p.team.reps === 1 ? 'rep' : 'reps'}. `,
      n.deals ? `In the 12 months to ${when}, your file shows ${money(n.won)} of won new bookings across ${n.deals.toLocaleString('en-US')} ${n.deals === 1 ? 'deal' : 'deals'}.` : 'Your file has no won deals with an amount to start a target from.',
    ),
    h(
      'div',
      { class: 'nudge-actions' },
      n.deals
        ? h('button', { type: 'button', class: 'button secondary small', onclick: () => ((p.target = tidy), changed(), (nudge = null), renderNudge(), $('t-reps').focus(), announce(`Target set to ${money(tidy)}. Now check the number of reps.`)) }, `Use ${money(tidy)} as the target`)
        : null,
      h('button', { type: 'button', class: 'button link small', onclick: () => ((nudge = null), renderNudge(), $('t-reps').focus()) }, 'Set the team now'),
    ),
  );
}

type Row = { input: Lever | 'spend'; label: string; hint: string; unit: 'money' | 'pct' | 'count' | 'days' };
const ROWS: Row[] = [
  { input: 'spend', label: 'Spend per month', hint: 'Money in', unit: 'money' },
  { input: 'leads', label: 'New leads per month', hint: 'People who raise a hand', unit: 'count' },
  { input: 'leadToOpp', label: 'Lead to opportunity, %', hint: 'Leads that become a real sales conversation', unit: 'pct' },
  { input: 'oppToWin', label: 'Win rate, %', hint: 'Opportunities you win', unit: 'pct' },
  { input: 'dealSize', label: 'Deal size', hint: 'First-year value of a won deal', unit: 'money' },
  { input: 'daysToClose', label: 'Days to close', hint: 'From new lead to signed deal', unit: 'days' },
];
const toShown = (unit: Row['unit'], v: number) => (unit === 'pct' ? +(v * 100).toFixed(2) : +v.toFixed(unit === 'money' ? 0 : 1));
const fromShown = (unit: Row['unit'], v: number) => (unit === 'pct' ? v / 100 : v);

function channelSummary(c: Plan['channels'][number]) {
  const g = c.growth ?? 0;
  const grows = g ? ` (${g > 0 ? 'growing' : 'shrinking'} ${+(Math.abs(g) * 100).toFixed(1)}% a month)` : '';
  return `${Math.round(c.leads.likely)} leads a month${grows} · ${rate(c.oppToWin.likely)} win rate · ${money(c.dealSize.likely)} deals · ${Math.round(c.daysToClose.likely)} days`;
}

function renderChannels() {
  const p = plan();
  renderNudge();
  $<HTMLInputElement>('plan-name').value = p.name;
  const box = $('channels');
  const open = new Set([...box.querySelectorAll<HTMLDetailsElement>('details.channel')].filter((d) => d.open).map((d) => d.dataset.id));
  const first = !box.children.length;
  box.replaceChildren(
    ...p.channels.map((c, ci) => {
      const id = (k: string) => `ch-${ci}-${k}`;
      const sum = h('span', { class: 'ch-sum' }, channelSummary(c));
      const name = h('span', { class: 'ch-name' }, c.name);
      const grid = h('div', { class: 'ranges', role: 'group', 'aria-label': `${c.name} numbers` }, h('span', { class: 'corner' }), ...['Low', 'Likely', 'High'].map((x) => h('span', { class: 'head', 'aria-hidden': 'true' }, x)));
      for (const row of ROWS) {
        const r: Range = c[row.input];
        const lab = h('span', { class: 'row-label', id: id(`${row.input}-l`) }, row.label, h('span', { class: 'hint' }, row.hint));
        grid.append(lab);
        for (const k of ['low', 'likely', 'high'] as const) {
          const input = h('input', {
            type: 'number',
            inputmode: 'decimal',
            min: '0',
            step: row.unit === 'pct' ? '0.5' : row.unit === 'money' ? '500' : '1',
            value: String(toShown(row.unit, r[k])),
            'aria-label': `${row.label}, ${k}, ${c.name}`,
          });
          input.addEventListener('change', () => {
            const v = Number(input.value);
            if (!Number.isFinite(v) || v < 0 || (row.unit === 'pct' && v > 100)) {
              input.setAttribute('aria-invalid', 'true');
              $('plan-problems').textContent = `${c.name}: ${row.label.toLowerCase()} needs a number${row.unit === 'pct' ? ' from 0 to 100' : ' of 0 or more'}.`;
              return;
            }
            input.removeAttribute('aria-invalid');
            r[k] = fromShown(row.unit, v);
            sum.textContent = channelSummary(c);
            showProblems();
            changed();
          });
          grid.append(input);
        }
        const hist = state.byChannel[c.id];
        const fromFile = row.input === 'oppToWin' ? hist?.win : row.input === 'dealSize' ? hist?.deal : row.input === 'daysToClose' ? hist?.days : null;
        if (hist && fromFile && row.input !== 'spend') {
          const shownV = row.input === 'oppToWin' ? rate(fromFile.likely) : row.input === 'dealSize' ? money(fromFile.likely) : `${Math.round(fromFile.likely)} days`;
          grid.append(
            h(
              'p',
              { class: 'from-file' },
              `Your file: ${shownV} ${row.input === 'dealSize' ? 'on average' : row.input === 'oppToWin' ? 'overall' : 'in the middle'} (${row.input === 'oppToWin' ? `${hist.won + hist.lost} closed deals` : `${hist.won} won deals`}).`,
              h(
                'button',
                {
                  type: 'button',
                  class: 'button link small',
                  onclick: () => {
                    (c as unknown as Record<string, Range>)[row.input] = { ...fromFile };
                    changed();
                    renderChannels();
                    announce(`${c.name}: ${row.label.toLowerCase()} set from your file.`);
                  },
                },
                'Use it',
              ),
            ),
          );
        }
      }
      const nameInput = h('input', { id: id('name'), type: 'text', value: c.name, maxlength: '60', autocomplete: 'off' });
      nameInput.addEventListener('input', () => {
        c.name = nameInput.value;
        name.textContent = c.name || 'Unnamed channel';
        changed();
      });
      const on = h('input', { type: 'checkbox', id: id('on'), checked: c.on });
      on.addEventListener('change', () => {
        c.on = on.checked;
        details.classList.toggle('off', !c.on);
        showProblems();
        changed();
      });
      const paid = h('input', { type: 'checkbox', id: id('paid'), checked: c.paid });
      paid.addEventListener('change', () => ((c.paid = paid.checked), changed()));
      // Optional: a channel that is still growing brings a little more each month.
      const growth = h('input', { id: id('growth'), type: 'number', inputmode: 'decimal', min: '-20', max: '20', step: '0.5', value: String(+((c.growth ?? 0) * 100).toFixed(2)), 'aria-describedby': id('growth-h') });
      growth.addEventListener('change', () => {
        const v = Number(growth.value);
        if (!Number.isFinite(v) || v < -20 || v > 20) {
          growth.setAttribute('aria-invalid', 'true');
          $('plan-problems').textContent = `${c.name}: lead growth needs a number from -20 to 20.`;
          return;
        }
        growth.removeAttribute('aria-invalid');
        if (v) c.growth = v / 100;
        else delete c.growth;
        showProblems();
        changed();
      });
      const details = h(
        'details',
        { class: `channel${c.on ? '' : ' off'}`, 'data-id': c.id, open: first ? ci === 0 : open.has(c.id) },
        h('summary', {}, name, sum),
        h(
          'div',
          { class: 'channel-body' },
          h(
            'div',
            { class: 'ch-top' },
            h('div', { class: 'field' }, h('label', { for: id('name') }, 'Channel name'), nameInput),
            h('label', { class: 'switch' }, on, h('span', {}, 'In the plan')),
            h('label', { class: 'switch' }, paid, h('span', {}, 'Leads rise and fall with spend')),
            h('div', { class: 'field growth' }, h('label', { for: id('growth') }, 'Lead growth each month, %'), growth, h('span', { class: 'hint', id: id('growth-h') }, '0 for steady. 2 means 2% more leads than the month before.')),
          ),
          grid,
          h(
            'div',
            { class: 'actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'button ghost small',
                onclick: () => {
                  p.channels.splice(ci, 1);
                  changed();
                  renderChannels();
                  showProblems();
                  announce(`Removed ${c.name}.`);
                },
              },
              `Remove ${c.name || 'this channel'}`,
            ),
          ),
        ),
      );
      return details;
    }),
  );
  $<HTMLInputElement>('t-reps').value = String(p.team.reps);
  $<HTMLInputElement>('t-per').value = String(p.team.oppsPerRep);
  $<HTMLInputElement>('t-ramp').value = String(p.team.rampMonths);
  $<HTMLInputElement>('t-cost').value = String(p.team.costPerRep ?? 0);
  $<HTMLInputElement>('t-margin').value = p.grossMargin ? String(+(p.grossMargin * 100).toFixed(1)) : '';
  $<HTMLInputElement>('already').checked = p.alreadyRunning;
  const m = p.market ?? 0.5;
  $<HTMLSelectElement>('m-market').value = m < 0.25 ? '0' : m < 0.65 ? '0.5' : '0.8';
  const loss = p.priceLoss ?? { low: 0.5, likely: 1, high: 1.5 };
  for (const k of ['low', 'likely', 'high'] as const) $<HTMLInputElement>(`m-loss-${k}`).value = String(Math.round(loss[k] * 100));
  showProblems();
}

function showProblems(): boolean {
  if (!state.plan) return false;
  const probs = planProblems(plan());
  $('plan-problems').textContent = probs.join(' ');
  return probs.length === 0;
}

function addChannel() {
  const kind = $<HTMLSelectElement>('add-kind').value as ChannelKind;
  const p = plan();
  let n = p.channels.length + 1;
  while (p.channels.some((c) => c.id === `c${n}`)) n++;
  p.channels.push(channelTemplate(kind, `c${n}`, kind === 'custom' ? 'New channel' : KIND_LABEL[kind]));
  changed();
  renderChannels();
  const last = [...document.querySelectorAll<HTMLDetailsElement>('details.channel')].pop();
  if (last) {
    last.open = true;
    last.querySelector<HTMLInputElement>('input[type=text]')?.focus();
  }
  announce('Added a channel. Starting numbers are filled in; change them to yours.');
}

// ---------- Step 3: odds ----------
function renderTargetFields() {
  const p = plan();
  $<HTMLInputElement>('p-target').value = money(p.target).replace(/^[$£€]/, '');
  $<HTMLInputElement>('p-start').value = p.startMonth;
  $<HTMLSelectElement>('p-months').value = String(p.months);
  if (![...$<HTMLSelectElement>('p-months').options].some((o) => o.value === String(p.months))) $<HTMLSelectElement>('p-months').append(h('option', { value: String(p.months), selected: true }, `${p.months} months`));
  $<HTMLSelectElement>('p-currency').value = p.currency;
}

function renderOdds() {
  const b = state.base;
  if (!b) return;
  const p = plan();
  $('odds').replaceChildren(
    h(
      'div',
      { class: 'odds' },
      h('div', {}, h('p', { class: 'odds-big' }, pct(b.pHit)), h('p', { class: 'odds-label' }, `chance of hitting ${money(p.target)}`), h('p', { class: 'odds-runs' }, `${b.trials.toLocaleString('en-US')} runs of your plan, each with numbers picked from your ranges. A fresh set of random draws would usually land within ${margin(b)} of this.`)),
      h(
        'ul',
        { class: 'bands' },
        h('li', {}, h('span', { class: 'b-label' }, 'A bad year'), h('span', { class: 'b-value' }, money(b.p10)), h('span', { class: 'b-what' }, 'P10: 1 run in 10 is lower')),
        h('li', {}, h('span', { class: 'b-label' }, 'The middle'), h('span', { class: 'b-value' }, money(b.p50)), h('span', { class: 'b-what' }, 'P50: half are lower, half higher')),
        h('li', {}, h('span', { class: 'b-label' }, 'A good year'), h('span', { class: 'b-value' }, money(b.p90)), h('span', { class: 'b-what' }, 'P90: 1 run in 10 is higher')),
      ),
      b.overCapacity > 0.25
        ? h('p', { class: 'odds-warn' }, h('b', {}, 'Your team is the limit. '), `In ${pct(b.overCapacity)} of months there are more opportunities than ${p.team.reps} ${p.team.reps === 1 ? 'rep' : 'reps'} can work, and an opportunity nobody works is counted as lost. Add reps on the Channels step, or try "Hire two more sales reps" on the next step.`)
        : '',
      h('p', { class: 'odds-note' }, `Spend across the period: ${money(b.spend)}. About ${Math.round(b.wins)} won deals, so ${money(b.spend / Math.max(b.wins, 1))} of spend per won deal and ${perUnit(b.mean / Math.max(b.spend, 1))} of new bookings for every ${currencySymbol(p.currency)}1 of spend.${teamCost(p) > 0 ? ` With the sales team's ${money(teamCost(p))}, it is ${money((b.spend + teamCost(p)) / Math.max(b.wins, 1))} per won deal in all.` : ''}${b.overCapacity > 0.05 && b.overCapacity <= 0.25 ? ` In ${pct(b.overCapacity)} of months there are more opportunities than your team can work.` : ''}`),
    ),
    returnsTable(b),
  );
  $('landing').replaceChildren(landingChart(b.monthly, money, p.target));
  $('spread').replaceChildren(spreadChart(b.totals, p.target, money));
  if (state.swings) {
    const value = (sw: Swing, v: number) => (sw.input === 'reps' ? `${v} ${v === 1 ? 'rep' : 'reps'}` : say().value(sw.input as Lever, v));
    $('moves').replaceChildren(movesList(state.swings, b.pHit * 100, value, 8, money));
  } else $('moves').replaceChildren(h('p', { class: 'status' }, 'Working out what moves the odds…'));
}

/** Money back per 1 of spend, such as "$5.80". */
const perUnit = (v: number) => `${currencySymbol(plan().currency)}${v.toFixed(2)}`;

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
    h('p', { class: 'hint' }, `Averages across the runs, for the whole period. Spend per won deal is your marketing cost to win a customer (CAC), before sales salaries. Add what a rep costs on the Channels step to see the cost with the team.${gm ? ` Payback is the months of gross profit, at your ${Math.round(gm * 100)}% margin, that the new deals take to cover the spend that won them.` : ' Add your gross margin there to see payback.'}`),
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
              h('td', { class: 'num' }, c.wins >= 0.5 ? money(c.spend / c.wins) : 'No wins'),
              h('td', { class: 'num' }, c.spend > 0 ? perUnit(c.mean / c.spend) : 'No spend'),
              gm ? h('td', { class: 'num' }, payback(c.spend, c.mean, gm)) : '',
            ),
          ),
        ),
      ),
    ),
  );
}

// ---------- Step 4: what-ifs ----------
function renderWhatIfs() {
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
    return h('span', {}, a ? 'Every run hits ' : 'No run hits ', h('span', { class: m < 0 ? 'down' : m > 0 ? 'up' : '' }, `(middle ${money(from.p50)} to ${money(to.p50)})`));
  }
  return h('span', {}, `${pct(from.pHit)} to ${pct(to.pHit)} `, h('span', { class: d < 0 ? 'down' : d > 0 ? 'up' : '' }, d === 0 ? '(no change)' : `(${d > 0 ? 'up' : 'down'} ${Math.abs(d)} points)`));
}

function addCustom() {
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

function renderPauseOptions() {
  if (!state.plan) return;
  $('w-pause').replaceChildren(h('option', { value: '' }, 'None'), h('option', { value: 'best' }, 'My best channel'), ...plan().channels.filter((c) => c.on).map((c) => h('option', { value: c.id }, c.name)));
}

// ---------- Step 5: board room ----------
function boardCtx(): BoardContext | null {
  if (!state.base || !state.scenarios || !state.swings) return null;
  return { plan: plan(), base: state.base, scenarios: state.scenarios, swings: state.swings, history: state.byChannel };
}

function renderBoard() {
  const ctx = boardCtx();
  if (!ctx) {
    $('board').replaceChildren(h('p', { class: 'status' }, 'Getting your numbers ready for the board…'));
    $('cfo').replaceChildren();
    return;
  }
  const useAi = state.ai && state.aiFor === state.resultsFor;
  const list = useAi ? state.ai!.challenges.map(markAi) : fixedChallenges(ctx);
  const verified = list.map((o) => verify(o, ctx, say()));
  // Each challenge once: a second line that checks the same number is left out.
  const seen = new Set<string>();
  const once = (v: Verified) => {
    const k = checkKey(v.check);
    if (!k) return true;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const dropped = verified.filter((v) => v.status === 'dropped');
  // When the AI gave a persona nothing that survived the checks, that persona keeps the page's own challenges.
  const own = useAi ? fixedChallenges(ctx).map((o) => verify(o, ctx, say())) : [];
  $('board').replaceChildren(
    h('p', { class: 'hint' }, useAi ? `Challenges from the AI board. ${dropped.length ? `${dropped.length} line${dropped.length === 1 ? ' was' : 's were'} dropped for quoting a number not in your plan.` : 'No lines were dropped.'}` : 'Challenges written from your numbers. Add an AI key above for sharper ones.'),
    h(
      'div',
      { class: 'personas' },
      PERSONAS.map((p) => {
        const fromAi = verified.filter((v) => v.persona === p.id && v.status !== 'dropped');
        const mine = (fromAi.length ? fromAi : own.filter((v) => v.persona === p.id && v.status !== 'dropped')).filter(once);
        return h(
          'section',
          { class: 'persona', 'aria-labelledby': `p-${p.id}` },
          h('div', { class: 'persona-head' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, BADGE[p.id]), h('div', {}, h('h2', { id: `p-${p.id}` }, p.name), h('p', { class: 'persona-cares' }, p.cares))),
          useAi && !fromAi.length && mine.length ? h('p', { class: 'hint' }, 'Nothing from the AI for this seat passed the checks, so these are written from your numbers.') : '',
          mine.length ? h('ul', { class: 'challenges' }, mine.map((v, i) => challengeItem(v, ctx, `${p.id}-${i}`))) : h('p', { class: 'hint' }, 'No challenges that could be checked.'),
        );
      }),
    ),
    dropped.length ? h('details', { class: 'dropped' }, h('summary', {}, `Lines we dropped (${dropped.length})`), h('ul', {}, dropped.map((d) => h('li', {}, `"${d.text}" ${d.why ?? ''}`)))) : '',
  );
  renderCfo(ctx, useAi ? state.ai : null, seen);
}

const markAi = (o: Objection): Objection => ({ ...o, ai: true });

/** The label on a line: what the code checked, never more. */
function tagFor(v: Verified): HTMLElement {
  if (v.status !== 'checked') return h('span', { class: 'tag tag-opinion' }, 'Opinion');
  return v.ai ? h('span', { class: 'tag tag-checked' }, 'Number checked') : h('span', { class: 'tag tag-built' }, 'From your numbers');
}

function challengeItem(v: Verified, ctx: BoardContext, key: string, withReply = true): HTMLElement {
  const out = h('div', { class: 'fix-result', hidden: true, 'aria-live': 'polite' });
  const tools = h('div', { class: 'c-tools' });
  if (fixIsValid(ctx.plan, v.fix)) {
    tools.append(
      h(
        'button',
        {
          type: 'button',
          class: 'button secondary small',
          onclick: () => {
            const r = tryFix(ctx, v.fix!);
            out.hidden = false;
            const keep =
              v.fix!.kind === 'levers'
                ? h('button', { type: 'button', class: 'button link small', onclick: () => keepAsWhatIf(v) }, 'Add it to my what-ifs')
                : h('button', { type: 'button', class: 'button link small', onclick: () => keepFix(v) }, 'Keep this change in my plan');
            out.replaceChildren(
              h('span', {}, `${v.fixLabel ?? 'The fix'}. ${chanceShift(r.before, r.after, money).replace(/^\w/, (x) => x.toUpperCase())}.${/P50/.test(chanceShift(r.before, r.after, money)) ? '' : ` Middle result ${money(r.before.p50)} to ${money(r.after.p50)}.`} `),
              keep,
            );
          },
        },
        v.fixLabel ?? 'Try the fix',
      ),
    );
  }
  if (withReply) {
    const ta = h('textarea', { id: `r-${key}`, rows: 2, maxlength: 1500 });
    const answer = h('div', { class: 'reply-text', hidden: true, 'aria-live': 'polite' });
    const form = h(
      'details',
      { class: 'reply' },
      h('summary', { class: 'button link small' }, 'Answer back'),
      h(
        'div',
        { class: 'reply-form' },
        h('label', { for: `r-${key}` }, 'Your answer'),
        ta,
        h('div', {}, h('button', { type: 'button', class: 'button ghost small', onclick: () => void reply(v, ta.value, answer, ctx) }, 'Send')),
        answer,
      ),
    );
    tools.append(form);
  }
  return h(
    'li',
    { class: `challenge ${v.status}` },
    tagFor(v),
    h('p', { class: 'c-text' }, v.text),
    h('p', { class: 'c-evidence' }, v.status === 'checked' ? (v.evidence ?? '') : (v.why ?? '')),
    tools,
    out,
  );
}

async function reply(v: Verified, text: string, box: HTMLElement, ctx: BoardContext) {
  box.hidden = false;
  if (!text.trim()) {
    box.textContent = 'Write your answer first.';
    return;
  }
  if (!aiKey) {
    box.textContent = `${answerCheck(ctx, text)} Without an AI key nobody argues back, but you can test the challenge: ${v.fix ? 'press Try the fix to see what happens if it is right.' : 'change the number on the Channels step and see the odds move.'}`;
    return;
  }
  box.textContent = 'Asking…';
  try {
    const { aiReply } = await import('../../src/board/ai.js');
    const o = await aiReply(aiKey, $<HTMLSelectElement>('ai-model').value, ctx, v.persona as PersonaId, v.text, text);
    const r = verify(markAi(o), ctx, say());
    if (r.status === 'dropped') box.textContent = `The reply was dropped: ${r.why}`;
    else box.replaceChildren(tagFor(r), ' ', r.text, r.evidence ? h('span', { class: 'c-evidence' }, ` ${r.evidence}`) : '');
  } catch (e) {
    box.textContent = (e as Error).message || 'The AI could not be reached.';
  }
}

function keepFix(v: Verified) {
  const f = v.fix!;
  const p = plan();
  if (f.kind === 'range') {
    const c = p.channels.find((x) => x.id === f.channel);
    if (c) c[f.input] = { ...f.to };
  } else if (f.kind === 'reps') p.team.reps = Math.round(f.reps);
  else if (f.kind === 'target') p.target = Math.round(f.target);
  state.ai = null;
  changed();
  announce('Changed your plan. Running it again.');
  void refresh();
}

function keepAsWhatIf(v: Verified) {
  if (v.fix?.kind !== 'levers') return;
  const sc = customScenario(v.fixLabel?.replace(/^Run it:\s*/i, '') || 'From the board', v.fix.levers);
  sc.id = `${sc.id}-${state.custom.length + 1}`;
  state.custom.push(sc);
  if (state.scenarios && state.base) state.scenarios = [...state.scenarios, ...runEach(plan(), [sc], state.base)];
  announce(`Added "${sc.label}" to your what-ifs. Pick it there to stack it with others.`);
}

function renderCfo(ctx: BoardContext, ai: State['ai'], shown = new Set<string>()) {
  const fixed = cfoRead(ctx);
  const v = (o: Objection) => verify(markAi(o), ctx, say());
  const keepGood = (xs: Verified[]) => xs.filter((x) => x.status !== 'dropped');
  const fixFirstAi = ai?.fixFirst ? v(ai.fixFirst) : null;
  const fixFirst = fixFirstAi && fixFirstAi.status !== 'dropped' ? fixFirstAi : fixed.fixFirst;
  // A line the board already showed, or the channel to fix first, is not listed again.
  const skip = new Set([...shown, ...(fixFirst ? [checkKey(fixFirst.check)] : [])]);
  const fresh = (xs: Verified[]) => xs.filter((x) => !checkKey(x.check) || !skip.has(checkKey(x.check)));
  const risky = fresh(ai?.risky.length ? keepGood(ai.risky.map(v)) : fixed.risky);
  const history = fresh(ai?.history.length ? keepGood(ai.history.map(v)) : fixed.history);
  const qsAi = ai?.questions.map((q) => ({ q: q.q, a: v(q.a) })).filter((q) => q.a.status !== 'dropped') ?? [];
  const qs = qsAi.length === 3 ? qsAi : fixed.questions;
  const list = (xs: Verified[], key: string) => h('ul', {}, xs.map((x, i) => challengeItem(x, ctx, `${key}-${i}`, false)));
  $('cfo').replaceChildren(
    h('h3', {}, 'The riskiest assumptions'),
    risky.length ? list(risky, 'risky') : h('p', { class: 'hint' }, ctx.swings.some((s) => Math.abs(s.swing) >= 1) ? 'The board challenges above already cover them.' : 'No single assumption moves the odds much.'),
    h('h3', {}, 'Your plan against your own history'),
    fixed.hasHistory ? (history.length ? list(history, 'hist') : h('p', { class: 'hint' }, fixed.history.length ? 'The gaps with your history are in the board challenges above.' : 'Your plan is close to your history everywhere we could check.')) : h('p', { class: 'hint' }, 'Add a CRM export on the Start step to compare your plan with what really happened.'),
    h('h3', {}, 'The channel to fix first'),
    fixFirst ? list([fixFirst], 'first') : h('p', { class: 'hint' }, 'Nothing stands out.'),
    h('h3', {}, 'Three questions the board will ask'),
    h(
      'ol',
      {},
      qs.map((q, i) => h('li', {}, h('p', { class: 'q' }, q.q), h('ul', {}, challengeItem(q.a, ctx, `q-${i}`, false)))),
    ),
  );
}

async function runAi() {
  const key = $<HTMLInputElement>('ai-key').value.trim();
  const status = $('ai-status');
  if (!key) {
    status.textContent = 'Paste your Anthropic API key first.';
    $('ai-key').focus();
    return;
  }
  aiKey = key;
  if ($<HTMLInputElement>('ai-remember').checked) store('key', key);
  let ctx = boardCtx();
  for (let i = 0; !ctx && i < 600; i++) {
    status.textContent = 'Your numbers are still being worked out. The board will start in a moment.';
    await new Promise((r) => setTimeout(r, 100));
    ctx = boardCtx();
  }
  if (!ctx) {
    status.textContent = 'Your numbers are not ready yet. Try again in a moment.';
    return;
  }
  const btn = $<HTMLButtonElement>('ai-run');
  btn.disabled = true;
  status.textContent = 'The board is reading your plan. This can take a minute.';
  try {
    const { aiBoard } = await import('../../src/board/ai.js');
    state.ai = await aiBoard(key, $<HTMLSelectElement>('ai-model').value, ctx);
    state.aiFor = state.resultsFor;
    status.textContent = 'Done. Every number the AI quoted was checked against your plan.';
    renderBoard();
  } catch (e) {
    status.textContent = (e as Error).message || 'The AI could not be reached.';
  } finally {
    btn.disabled = false;
  }
}

// ---------- Step 6: board page ----------
function renderSheet() {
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
  const reach = (x: number) => (x < 0.005 ? 'No run reaches it' : x > 0.995 ? 'Every run reaches it' : `${pct(x)} of runs reach it`);
  const ask =
    b.pHit >= 0.95
      ? `Agree the ${money(p.target)} target, and ask whether it is set too low: ${reach(b.pHit).toLowerCase()}, and 20% of runs reach ${money(stretch)}.`
      : b.pHit >= 0.8
        ? `Agree the ${money(p.target)} target: ${pct(b.pHit)} of runs reach it.`
        : b.pHit < 0.005
          ? `Change the plan or the target. No run reaches ${money(p.target)}, and even a good year (P90) brings in ${money(b.p90)}. A commit of ${money(commit)} is reached in 80% of runs.`
          : `Agree a commit of ${money(commit)}, or check ${what} first${at && firstMove !== null && Math.round(firstMove * 100) !== Math.round(b.pHit * 100) ? `: if it comes in at ${at}, the chance of ${money(p.target)} ${firstMove < b.pHit ? 'falls' : 'rises'} from ${pct(b.pHit)} to ${pct(firstMove)}` : ''}.`;
  // Commit, target and stretch in order of size, so a target below the commit or above the stretch sits where it falls.
  const headline = [
    { k: 'Commit', v: commit, w: '80% of runs reach it' },
    { k: 'Target', v: p.target, w: `${reach(b.pHit)}${b.pHit >= 0.005 && b.pHit <= 0.995 ? `, give or take ${margin(b)}` : ''}${own ? `; ${pct(own.result.pHit)} on our own history` : ''}` },
    { k: 'Stretch', v: stretch, w: '20% of runs reach it' },
  ]
    .sort((x, y) => x.v - y.v)
    .map((r) => h('p', { class: 'commit' }, h('span', { class: 'k' }, r.k), h('span', { class: 'v' }, money(r.v)), h('span', { class: 'w' }, r.w)));
  sheet.replaceChildren(
    h('h2', {}, p.name),
    h('p', { class: 'sheet-sub' }, `Target ${money(p.target)} of new bookings, ${monthName(p.startMonth)} for ${p.months} months. ${p.channels.filter((c) => c.on).length} channels, ${p.team.reps} sales ${p.team.reps === 1 ? 'rep' : 'reps'}.`),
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
        h('ul', {}, qs.map((q) => h('li', {}, h('b', {}, q.q), ' ', q.a.text))),
      ),
    ),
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
    h('p', { class: 'sheet-foot' }, `Made with FairPipeline on ${today}. Every result here comes from ${b.trials.toLocaleString('en-US')} runs of the plan, each with numbers picked from its low, likely and high ranges. It shows what these assumptions add up to; it is not a forecast.`),
  );
}

// ---------- Save and open ----------
function savePlan() {
  const p = plan();
  const file = { app: 'FairPipeline', version: 1, plan: p, whatIfs: state.custom };
  const name = `${(p.name || 'plan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan'}.json`;
  download(name, JSON.stringify(file, null, 2), 'application/json');
  announce(`Saved ${name} to your downloads.`);
}

async function openPlan(input: HTMLInputElement, statusId: string) {
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  try {
    if (f.size > 2_000_000) throw new Error('That file is too big to be a plan.');
    const data = JSON.parse(await f.text()) as { plan?: unknown; whatIfs?: unknown };
    const p = readPlan(data.plan ?? data);
    setPlan(p);
    if (Array.isArray(data.whatIfs))
      state.custom = (data.whatIfs as Scenario[]).slice(0, 20).flatMap((w, i) => (w && typeof w.label === 'string' && w.levers && typeof w.levers === 'object' ? [{ ...customScenario(w.label.slice(0, 40), sanitizeLevers(w.levers)), id: `custom-open-${i}` }] : []));
    announce(`Opened ${p.name}.`);
    void go(3);
  } catch (e) {
    $(statusId).textContent = (e as Error).message.startsWith('This file') || (e as Error).message.startsWith('That file') ? (e as Error).message : 'That file could not be read as a FairPipeline plan.';
  }
}

function sanitizeLevers(l: Levers): Levers {
  const out: Levers = {};
  const n = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : undefined);
  const set = <K extends keyof Levers>(k: K, v: Levers[K] | undefined) => v !== undefined && (out[k] = v);
  set('spendPct', n(l.spendPct, -1, 5));
  set('leadsPct', n(l.leadsPct, -1, 5));
  set('dealSizePct', n(l.dealSizePct, -1, 5));
  set('winRatePct', n(l.winRatePct, -1, 5));
  set('cycleDays', n(l.cycleDays, -365, 365));
  set('extraReps', n(l.extraReps, -100, 100));
  set('priceRise', n(l.priceRise, -0.9, 5));
  if (Array.isArray(l.pause)) out.pause = l.pause.slice(0, 5).filter((p) => p && typeof p.channel === 'string').map((p) => ({ channel: p.channel, fromMonth: n(p.fromMonth, 0, 36) ?? 0, months: n(p.months, 0, 36) ?? 0 }));
  if (Array.isArray(l.slower)) out.slower = l.slower.slice(0, 5).filter((p) => p && typeof p.channel === 'string').map((p) => ({ channel: p.channel, days: n(p.days, -365, 365) ?? 0 }));
  return out;
}

// ---------- Reading settings ----------
function settings() {
  const root = document.documentElement;
  // Dark follows the device's setting until the visitor picks one here.
  const deviceDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  const DEFAULTS = { big: false, dark: deviceDark, dys: false, calm: false };
  const apply = () => {
    const s = stored('reading', DEFAULTS);
    root.classList.toggle('easy-read', s.big);
    root.classList.toggle('dark', s.dark);
    root.classList.toggle('dys', s.dys);
    root.classList.toggle('calm', s.calm);
    $('comfort').setAttribute('aria-pressed', String(s.big));
    $<HTMLInputElement>('theme').checked = s.dark;
    $<HTMLInputElement>('dys-font').checked = s.dys;
    $<HTMLInputElement>('calm').checked = s.calm;
  };
  const set = (k: 'big' | 'dark' | 'dys' | 'calm', v: boolean) => {
    store('reading', { ...stored('reading', DEFAULTS), [k]: v });
    apply();
  };
  $('comfort').addEventListener('click', () => set('big', $('comfort').getAttribute('aria-pressed') !== 'true'));
  $('theme').addEventListener('change', (e) => set('dark', (e.target as HTMLInputElement).checked));
  $('dys-font').addEventListener('change', (e) => set('dys', (e.target as HTMLInputElement).checked));
  $('calm').addEventListener('change', (e) => set('calm', (e.target as HTMLInputElement).checked));
  apply();
  // The board page always prints on white, whatever the screen setting.
  window.addEventListener('beforeprint', () => root.classList.remove('dark'));
  window.addEventListener('afterprint', apply);
  // The panel closes with Escape or a click elsewhere, and focus goes back to its button.
  const reading = $<HTMLDetailsElement>('reading');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && reading.open) {
      reading.open = false;
      reading.querySelector('summary')!.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (reading.open && !reading.contains(e.target as Node)) reading.open = false;
  });
}

const BADGE: Record<PersonaId, string> = { cfo: 'CFO', ceo: 'CEO', sales: 'HS', investor: 'INV', buyer: 'BUY' };

// ---------- Wiring ----------
function wire() {
  settings();
  $('start-example').addEventListener('click', startExample);
  $('start-blank').addEventListener('click', () => {
    setPlan(blankPlan());
    void go(2);
  });
  $('csv-file').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (f.size > 20_000_000) {
      $('start-status').textContent = 'That file is over 20 MB. Export only the deals and columns you need.';
      return;
    }
    startImport(await f.text(), f.name);
  });
  $('try-example-csv').addEventListener('click', () => startImport(orrinvaleDealsCsv(), 'orrinvale-deals-2026.csv'));
  $('download-example-csv').addEventListener('click', () => download('orrinvale-deals-2026.csv', orrinvaleDealsCsv(), 'text/csv'));
  $('import-use').addEventListener('click', () => useImport(true));
  $('import-cancel').addEventListener('click', () => {
    pending = null;
    $('import').hidden = true;
  });
  // A second button to compare only, next to "use".
  $('import-use').after(h('button', { type: 'button', class: 'button secondary', onclick: () => useImport(false) }, 'Only compare with my plan'));
  $('import-use').textContent = 'Fill my plan from this history';

  $('plan-name').addEventListener('input', (e) => {
    plan().name = (e.target as HTMLInputElement).value || 'My plan';
    renderPlanBar();
  });
  $('add-channel').addEventListener('click', addChannel);
  const team = (id: string, k: 'reps' | 'oppsPerRep' | 'rampMonths' | 'costPerRep') =>
    $(id).addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      const v = Number(el.value);
      if (!Number.isFinite(v) || v < 0) {
        el.setAttribute('aria-invalid', 'true');
        return;
      }
      el.removeAttribute('aria-invalid');
      plan().team[k] = k === 'oppsPerRep' || k === 'costPerRep' ? v : Math.round(v);
      // Reps and ramp months are whole numbers: the box shows the number the plan uses.
      if ((k === 'reps' || k === 'rampMonths') && !Number.isInteger(v)) {
        el.value = String(Math.round(v));
        announce(`${k === 'reps' ? 'Sales reps' : 'Ramp months'} rounded to ${Math.round(v)}.`);
      }
      changed();
    });
  team('t-reps', 'reps');
  team('t-per', 'oppsPerRep');
  team('t-ramp', 'rampMonths');
  team('t-cost', 'costPerRep');
  $('t-margin').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const v = el.value.trim() === '' ? 0 : Number(el.value);
    if (!Number.isFinite(v) || v < 0 || v > 100) {
      el.setAttribute('aria-invalid', 'true');
      $('plan-problems').textContent = 'Gross margin needs a number from 0 to 100, or leave it empty.';
      return;
    }
    el.removeAttribute('aria-invalid');
    $('plan-problems').textContent = '';
    if (v) plan().grossMargin = v / 100;
    else delete plan().grossMargin;
    changed();
  });
  $('already').addEventListener('change', (e) => ((plan().alreadyRunning = (e.target as HTMLInputElement).checked), changed()));
  $('m-market').addEventListener('change', (e) => ((plan().market = Number((e.target as HTMLSelectElement).value)), changed()));
  for (const k of ['low', 'likely', 'high'] as const)
    $(`m-loss-${k}`).addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      const v = Number(el.value);
      if (!Number.isFinite(v) || v < 0 || v > 500) {
        el.setAttribute('aria-invalid', 'true');
        return;
      }
      el.removeAttribute('aria-invalid');
      const cur = plan().priceLoss ?? { low: 0.5, likely: 1, high: 1.5 };
      const next = { ...cur, [k]: v / 100 };
      const [low, likely, high] = [next.low, next.likely, next.high].sort((a, b) => a - b) as [number, number, number];
      plan().priceLoss = { low, likely, high };
      changed();
    });
  $('to-3').addEventListener('click', () => {
    if (showProblems()) void go(3);
    else $('plan-problems').focus();
  });

  $('p-target').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const v = parseMoney(el.value);
    if (v === null || v <= 0) {
      el.setAttribute('aria-invalid', 'true');
      $('p-target-hint').textContent = 'Type the target as a number, such as 2.5M or 800000.';
      return;
    }
    el.removeAttribute('aria-invalid');
    $('p-target-hint').textContent = `Read as ${money(v)}.`;
    plan().target = v;
    changed();
    void refresh();
  });
  $('p-start').addEventListener('change', (e) => {
    const v = (e.target as HTMLInputElement).value;
    if (/^\d{4}-\d{2}$/.test(v)) {
      plan().startMonth = v;
      changed();
      void refresh();
    }
  });
  $('p-months').addEventListener('change', (e) => {
    plan().months = Number((e.target as HTMLSelectElement).value);
    changed();
    void refresh();
  });
  $('p-currency').addEventListener('change', (e) => {
    plan().currency = (e.target as HTMLSelectElement).value as Plan['currency'];
    changed();
    renderTargetFields();
    void refresh();
  });
  $('to-4').addEventListener('click', () => void go(4));
  $('back-2').addEventListener('click', () => void go(2));
  $('to-5').addEventListener('click', () => void go(5));
  $('to-6').addEventListener('click', () => void go(6));
  $('to-6b').addEventListener('click', () => void go(6));
  $('w-add').addEventListener('click', addCustom);
  $('custom').addEventListener('toggle', renderPauseOptions);
  $('print').addEventListener('click', () => window.print());
  $('save-plan').addEventListener('click', savePlan);
  $('save-plan-2').addEventListener('click', savePlan);
  $('open-plan').addEventListener('change', (e) => void openPlan(e.target as HTMLInputElement, 'start-status'));
  $('open-plan-2').addEventListener('change', (e) => void openPlan(e.target as HTMLInputElement, 'start-status'));

  $('ai-model').replaceChildren(...MODELS.map((m) => h('option', { value: m.id, selected: m.id === DEFAULT_MODEL }, m.label)));
  const remembered = stored<string | null>('key', null);
  if (remembered) {
    aiKey = remembered;
    $<HTMLInputElement>('ai-key').value = remembered;
    $<HTMLInputElement>('ai-remember').checked = true;
  }
  $('ai-key').addEventListener('input', (e) => (aiKey = (e.target as HTMLInputElement).value.trim()));
  $('ai-remember').addEventListener('change', (e) => store('key', (e.target as HTMLInputElement).checked && aiKey ? aiKey : null));
  $('ai-run').addEventListener('click', () => void runAi());
  $('ai-forget').addEventListener('click', () => {
    aiKey = '';
    $<HTMLInputElement>('ai-key').value = '';
    $<HTMLInputElement>('ai-remember').checked = false;
    store('key', null);
    $('ai-status').textContent = 'Your key is forgotten on this device.';
  });

  window.matchMedia(NARROW).addEventListener('change', renderOdds);
  renderStepper();
  void go(1, false);
  // After the first paint, so the start screen shows straight away.
  setTimeout(renderPreview, 0);
}

wire();

