// Step 2: the channels, with what the file says about each.
import { channelTemplate, KIND_LABEL, planProblems } from '../../src/engine/plan.js';
import { rate, plural } from '../../src/engine/format.js';
import { type ChannelKind, type Lever, type Plan, type Range } from '../../src/engine/types.js';
import { $, h } from './dom.js';
import { LIMITS } from '../../src/engine/limits.js';
import { checkBox, clearBadBoxes } from './boxes.js';
import { state, nudge, currencyNote, plan, money, announce, setNudge, setCurrencyNote, flow } from './state.js';

// ---------- Step 2: channels ----------

export function lastYearWon(deals: { closed: Date | null; amount: number | null; outcome: string }[]): { won: number; deals: number; to: Date } | null {
  const won = deals.filter((d) => d.outcome === 'won' && d.closed && d.amount !== null && d.amount > 0);
  if (!won.length) return { won: 0, deals: 0, to: new Date() };
  const to = new Date(won.reduce((a, d) => Math.max(a, d.closed!.getTime()), -Infinity));
  const from = to.getTime() - 365 * 86_400_000;
  const last = won.filter((d) => d.closed!.getTime() > from);
  return { won: last.reduce((a, d) => a + d.amount!, 0), deals: last.length, to };
}

/** After a file in another currency is compared with the plan: a note that stays on the page until it is closed. */
function renderCurrencyNote() {
  const box = $('currency-note');
  const wasHidden = box.hidden;
  box.hidden = !currencyNote;
  if (!currencyNote) return box.replaceChildren();
  if (wasHidden) announce(`Your file uses another currency. ${currencyNote}`);
  box.replaceChildren(
    h('h2', { id: 'currency-note-h' }, 'Your file uses another currency'),
    h('p', {}, currencyNote),
    h('div', { class: 'nudge-actions' }, h('button', { type: 'button', class: 'button link small', onclick: () => (setCurrencyNote(null), renderCurrencyNote(), $('s2-h').focus()) }, 'Close this note')),
  );
}

function renderNudge() {
  const box = $('import-nudge');
  box.hidden = !nudge;
  if (!nudge) return box.replaceChildren();
  const n = nudge;
  const p = plan();
  // The button offers the very figure the sentence shows, so the two never disagree.
  const tidy = Math.round(n.won);
  const when = n.to.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  box.replaceChildren(
    h('h2', { id: 'nudge-h' }, 'Your file cannot set two numbers'),
    h(
      'p',
      {},
      `The target and the sales team are still the starter values: a ${money(p.target)} target and ${plural(p.team.reps, 'rep')}. `,
      n.deals ? `In the 12 months to ${when}, your file shows ${money(n.won)} of won new bookings across ${plural(n.deals, 'deal')}.` : 'Your file has no won deals with an amount to start a target from.',
    ),
    h(
      'div',
      { class: 'nudge-actions' },
      n.deals
        ? h('button', { type: 'button', class: 'button secondary small', onclick: () => ((p.target = tidy), flow.changed(), setNudge(null), renderNudge(), $('t-reps').focus(), announce(`Target set to ${money(tidy)}. Now check the number of reps.`)) }, `Use ${money(tidy)} as the target`)
        : null,
      h('button', { type: 'button', class: 'button link small', onclick: () => (setNudge(null), renderNudge(), $('t-reps').focus()) }, 'Set the team now'),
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
const maxOf = (unit: Row['unit']) => (unit === 'pct' ? 100 : unit === 'days' ? LIMITS.days : unit === 'count' ? LIMITS.count : LIMITS.money);
const toShown = (unit: Row['unit'], v: number) => (unit === 'pct' ? +(v * 100).toFixed(2) : +v.toFixed(unit === 'money' ? 0 : 1));
const fromShown = (unit: Row['unit'], v: number) => (unit === 'pct' ? v / 100 : v);

function channelSummary(c: Plan['channels'][number]) {
  const g = c.growth ?? 0;
  const grows = g ? ` (${g > 0 ? 'growing' : 'shrinking'} ${+(Math.abs(g) * 100).toFixed(1)}% a month)` : '';
  return `${Math.round(c.leads.likely)} leads a month${grows} · ${rate(c.oppToWin.likely)} win rate · ${money(c.dealSize.likely)} deals · ${Math.round(c.daysToClose.likely)} days`;
}

export function renderChannels() {
  const p = plan();
  clearBadBoxes();
  renderNudge();
  renderCurrencyNote();
  $<HTMLInputElement>('plan-name').value = p.name;
  const box = $('channels');
  const open = new Set([...box.querySelectorAll<HTMLDetailsElement>('details.channel')].filter((d) => d.open).map((d) => d.dataset.id));
  const first = !box.children.length;
  box.replaceChildren(
    ...p.channels.map((c, ci) => {
      const id = (k: string) => `ch-${ci}-${k}`;
      const sum = h('span', { class: 'ch-sum' }, channelSummary(c));
      const name = h('span', { class: 'ch-name' }, c.name);
      const grid = h('div', { class: 'ranges', role: 'group', 'aria-label': `${c.name} numbers` }, h('span', { class: 'corner' }), ...['Lowest', 'Likely', 'Highest'].map((x) => h('span', { class: 'head', 'aria-hidden': 'true' }, x)));
      for (const row of ROWS) {
        const r: Range = c[row.input];
        const lab = h('span', { class: 'row-label', id: id(`${row.input}-l`) }, row.label, h('span', { class: 'hint' }, row.hint));
        grid.append(lab);
        const rowInputs: HTMLInputElement[] = [];
        const msg = h('p', { class: 'error box-error', role: 'alert', hidden: true, id: id(`${row.input}-error`) });
        for (const k of ['low', 'likely', 'high'] as const) {
          const input = h('input', {
            type: 'number',
            inputmode: 'decimal',
            min: '0',
            max: String(maxOf(row.unit)),
            step: row.unit === 'pct' ? '0.5' : row.unit === 'money' ? '500' : '1',
            value: String(toShown(row.unit, r[k])),
            'aria-label': `${row.label}, ${k === 'low' ? 'lowest possible' : k === 'high' ? 'highest possible' : 'likely'}, ${c.name}`,
          });
          rowInputs.push(input);
          input.addEventListener('change', () => {
            const v = checkBox(input, 0, maxOf(row.unit), `${row.label.replace(/, %$/, '')}, ${k === 'low' ? 'lowest' : k === 'high' ? 'highest' : 'likely'}`, msg, rowInputs);
            if (v === null) return;
            r[k] = fromShown(row.unit, v);
            sum.textContent = channelSummary(c);
            showProblems();
            flow.changed();
          });
          grid.append(input);
        }
        grid.append(msg);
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
                    flow.changed();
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
        flow.changed();
      });
      const on = h('input', { type: 'checkbox', id: id('on'), checked: c.on });
      on.addEventListener('change', () => {
        c.on = on.checked;
        details.classList.toggle('off', !c.on);
        showProblems();
        flow.changed();
      });
      const paid = h('input', { type: 'checkbox', id: id('paid'), checked: c.paid });
      paid.addEventListener('change', () => ((c.paid = paid.checked), flow.changed()));
      // Optional: a channel that is still growing brings a little more each month.
      const growth = h('input', { id: id('growth'), type: 'number', inputmode: 'decimal', min: '-20', max: '20', step: '0.5', value: String(+((c.growth ?? 0) * 100).toFixed(2)), 'aria-describedby': id('growth-h') });
      growth.addEventListener('change', () => {
        const v = checkBox(growth, -20, 20, 'Lead growth');
        if (v === null) return;
        if (v) c.growth = v / 100;
        else delete c.growth;
        showProblems();
        flow.changed();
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
                  flow.changed();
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

export function showProblems(): boolean {
  if (!state.plan) return false;
  const probs = planProblems(plan());
  $('plan-problems').textContent = probs.join(' ');
  return probs.length === 0;
}

export function addChannel() {
  const kind = $<HTMLSelectElement>('add-kind').value as ChannelKind;
  const p = plan();
  let n = p.channels.length + 1;
  while (p.channels.some((c) => c.id === `c${n}`)) n++;
  p.channels.push(channelTemplate(kind, `c${n}`, kind === 'custom' ? 'New channel' : KIND_LABEL[kind]));
  flow.changed();
  renderChannels();
  const last = [...document.querySelectorAll<HTMLDetailsElement>('details.channel')].pop();
  if (last) {
    last.open = true;
    last.querySelector<HTMLInputElement>('input[type=text]')?.focus();
  }
  announce('Added a channel. Starting numbers are filled in; change them to yours.');
}
