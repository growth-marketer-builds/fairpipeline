// Step 1: start from the example or import a file of past deals.
import { simulate } from '../../src/engine/simulate.js';
import { importNotes, looksLikeText, thinNote } from '../../src/csv/messages.js';
import { blankPlan, KIND_LABEL } from '../../src/engine/plan.js';
import { pct, rate, plural, money as fmtMoney } from '../../src/engine/format.js';
import { type ChannelKind, type Plan } from '../../src/engine/types.js';
import { ORRINVALE_PLAN } from '../../src/samples/orrinvale.js';
import { orrinvaleDealsCsv } from '../../src/samples/deals.js';
import { parseCsv, type DateOrder } from '../../src/csv/read.js';
import { applyHistory, attachHistory, defaultTargets, FIELD_LABEL, guessColumns, readDeals, summarise, type Field, type Mapping } from '../../src/csv/history.js';
import { $, h } from './dom.js';
import { state, plan, money, announce, setNudge, setCurrencyNote } from './state.js';
import { go, markUnsaved, setPlan } from './steps.js';
import { lastYearWon } from './channels-step.js';

// ---------- Step 1: start ----------
/** The example's odds on the start screen, worked out live from the same engine. */
export function renderPreview() {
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


export function startExample() {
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
export let pending: PendingImport | null = null;
export const setPending = (v: PendingImport | null) => { pending = v; };

export function startImport(text: string, name: string) {
  if (!looksLikeText(text)) {
    // A refused file never leaves the last file's panel open with its "Fill my plan" button.
    pending = null;
    $('import').hidden = true;
    $('start-status').textContent = 'This does not look like a CSV file. Export your deals as a CSV from your CRM and choose that file.';
    return;
  }
  const rows = parseCsv(text, { keepBlank: true });
  const headerAt = rows.findIndex((r) => r.some((c) => c));
  if (headerAt < 0 || rows.length - headerAt < 2) {
    pending = null;
    $('import').hidden = true;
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
  const notes = importNotes(read);
  const askDates = !read.dateOrderSure || !!p.dateOrder;
  const rowsNote = notes.rowsNote;
  // Open deals are read, but they only count toward opportunities a month, so the summary says so.
  const openN = read.deals.filter((d) => d.outcome === 'open').length;
  const openNote = openN
    ? ` ${openN.toLocaleString('en-US')} ${openN === 1 ? 'deal is' : 'deals are'} still open: ${openN === 1 ? 'it counts' : 'they count'} toward opportunities a month, not toward win rates, deal sizes or days to close. Deals already in progress are covered by the "already running" switch on the Channels step.`
    : '';
  $('import-summary').textContent = `${p.name}: ${plural(read.deals.length, 'deal')} read${rowsNote}.${openNote} ${
    notes.nothingToUse ? '' : unsure.size || askDates ? 'Look at the items marked "Please check" below before you go on.' : 'Every column matched a known export. Have a look before you go on.'
  }`.trim();
  $('import-warnings').replaceChildren(...[notes.nothingToUse, notes.duplicateWarning, notes.dateHelp, notes.rangeHelp].filter((t): t is string => !!t).map((t) => h('p', { class: 'odds-warn', role: 'alert' }, t)));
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
    // On a phone the channel picker sits off the right edge, so say the table scrolls, as the odds table does.
    h('p', { class: 'hint scroll-hint' }, 'This table is wider than the screen. Swipe it sideways to see every column and pick where each source goes.'),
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
  const thin = thinNote(hs);
  if (thin) $('import-sources').append(h('p', { class: 'hint' }, thin));
  state.history = hs;
  $<HTMLButtonElement>('import-use').disabled = !notes.canFill || p.mapping.columns.created === null;
  $<HTMLButtonElement>('import-compare').disabled = !notes.canCompare || p.mapping.columns.created === null;
  $('import-status').textContent = p.mapping.columns.created === null ? 'Pick the column with the date each deal was created.' : '';
}

export function useImport(fill: boolean) {
  if (!pending) return;
  const base = state.plan ?? blankPlan();
  // A plan nobody has touched is only the starter: channels the file does not fill are switched off.
  const starter = JSON.stringify(base) === JSON.stringify(blankPlan());
  const read = readDeals(pending.rows, pending.mapping, pending.dateOrder);
  const currency = read.currency;
  setNudge(null);
  setCurrencyNote(null);
  if (fill && starter) setNudge(lastYearWon(read.deals));
  if (fill) {
    const r = applyHistory(base, state.history, state.targets);
    if (starter) for (const c of r.plan.channels) if (!r.byChannel[c.id]) c.on = false;
    if (currency) r.plan.currency = currency;
    const zeroSpend = r.plan.channels.filter((c) => c.on && r.byChannel[c.id] && c.spend.likely === 0).map((c) => c.name);
    const keep = { history: state.history, targets: { ...state.targets } };
    setPlan(r.plan, { keepHistory: true });
    markUnsaved();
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
    if (currency && currency !== plan().currency) setCurrencyNote(`Your file's amounts are in ${currency} and your plan is in ${plan().currency}. Compare deal sizes with that in mind, or change the plan's currency on the Odds step (step 3).`);
  }
  pending = null;
  $('import').hidden = true;
  state.resultsFor = '';
  void go(2);
}
