// Moving between the six steps, and working out the results as they are needed.
import { simulate } from '../../src/engine/simulate.js';
import { sensitivitySteps } from '../../src/engine/sensitivity.js';
import { runEach } from '../../src/engine/scenarios.js';
import { planProblems } from '../../src/engine/plan.js';
import { monthName } from '../../src/engine/format.js';
import { type Plan } from '../../src/engine/types.js';
import { $, h, tick } from './dom.js';
import { TRIALS, SENS_TRIALS, state, plan, money, announce, setNudge, setCurrencyNote, allScenarios, flow } from './state.js';
import { renderChannels, showProblems } from './channels-step.js';
import { firstBadBox } from './boxes.js';
import { snapshot } from '../../src/engine/unsaved.js';
import { renderTargetFields, renderOdds, showTargetError } from './odds-step.js';
import { renderWhatIfs } from './whatifs-step.js';
import { renderBoard } from './board-room.js';
import { renderSheet } from './board-page.js';

// ---------- Steps ----------
const STEPS = ['Start', 'Channels', 'Odds', 'What-if', 'Board room', 'Board page'];

export function renderStepper() {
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

export async function go(step: number, focus = true) {
  if (step > 1 && !state.plan) step = 1;
  // A box with a bad number holds the page on the Channels step: the old number is never worked out as if it were new.
  const badBox = step >= 3 && state.step === 2 ? firstBadBox() : null;
  if (badBox) {
    announce('One number needs fixing before the odds can be worked out.');
    badBox.focus();
    return;
  }
  if (step >= 3 && state.plan && planProblems(plan()).length) {
    step = 2;
    showProblems();
  }
  if (step >= 4 && state.targetError) step = 3;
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

export function renderPlanBar() {
  if (!state.plan) return;
  $('plan-title').textContent = plan().name;
  $('plan-sub').textContent = `· target ${money(plan().target)} in ${plan().months} months from ${monthName(plan().startMonth)}`;
}

export function setPlan(p: Plan, opts: { keepHistory?: boolean } = {}) {
  state.plan = p;
  state.custom = [];
  state.selected = new Set();
  state.ai = null;
  state.targetError = null;
  state.resultsFor = '';
  state.saved = snapshot(p, state.custom);
  if (!opts.keepHistory) {
    setNudge(null);
    setCurrencyNote(null);
    state.history = [];
    state.targets = {};
    state.byChannel = {};
  }
}

/** Counts the plan as unsaved, such as after a file has filled it in. */
export const markUnsaved = () => {
  state.saved = null;
};

export function changed() {
  state.resultsFor = '';
  renderPlanBar();
}

// ---------- Results, worked out as needed ----------
let generation = 0;

export async function refresh() {
  if (!state.plan || planProblems(plan()).length) return;
  if (state.targetError) return showTargetError();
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

flow.changed = changed;
flow.refresh = refresh;
