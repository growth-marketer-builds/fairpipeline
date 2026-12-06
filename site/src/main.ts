// The FairPipeline page: six steps, all in the browser. Nothing leaves it except the visitor's own AI calls.
// This file wires the page together; each step has its own module in this folder (state, steps, start-step,
// channels-step, odds-step, whatifs-step, board-room, board-page, save-open and settings).
import { blankPlan } from '../../src/engine/plan.js';
import { type Plan } from '../../src/engine/types.js';
import { orrinvaleDealsCsv } from '../../src/samples/deals.js';
import { readTarget } from '../../src/board/display.js';
import { DEFAULT_MODEL, MODELS } from '../../src/board/ai.js';
import { $, download, h, store, stored } from './dom.js';
import { NARROW } from './charts.js';
import { aiKey, plan, money, announce, setAiKey, state } from './state.js';
import { renderStepper, go, renderPlanBar, setPlan, changed, refresh } from './steps.js';
import { renderPreview, startExample, startImport, useImport, setPending } from './start-step.js';
import { showProblems, addChannel } from './channels-step.js';
import { renderTargetFields, renderOdds, showTargetError } from './odds-step.js';
import { addCustom, renderPauseOptions } from './whatifs-step.js';
import { runAi } from './board-room.js';
import { savePlan, openPlan } from './save-open.js';
import { settings } from './settings.js';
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
    setPending(null);
    $('import').hidden = true;
  });
  // A second button to compare only, next to "use".
  $('import-use').after(h('button', { type: 'button', class: 'button secondary', id: 'import-compare', onclick: () => useImport(false) }, 'Only compare with my plan'));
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
    const r = readTarget(el.value);
    if (!r.ok) {
      el.setAttribute('aria-invalid', 'true');
      $('p-target-hint').textContent = r.why;
      state.targetError = r.why;
      state.resultsFor = '';
      showTargetError();
      return;
    }
    el.removeAttribute('aria-invalid');
    state.targetError = null;
    $('p-target-hint').textContent = `Read as ${money(r.value)}.`;
    plan().target = r.value;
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
    setAiKey(remembered);
    $<HTMLInputElement>('ai-key').value = remembered;
    $<HTMLInputElement>('ai-remember').checked = true;
  }
  $('ai-key').addEventListener('input', (e) => setAiKey((e.target as HTMLInputElement).value.trim()));
  $('ai-remember').addEventListener('change', (e) => store('key', (e.target as HTMLInputElement).checked && aiKey ? aiKey : null));
  $('ai-run').addEventListener('click', () => void runAi());
  $('ai-forget').addEventListener('click', () => {
    setAiKey('');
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

