// The run count, the page's state and small helpers every step uses.
import { PRESETS, type ScenarioResult } from '../../src/engine/scenarios.js';
import { type BoardContext } from '../../src/board/context.js';
import { type Plan, type Scenario, type SimResult, type Swing } from '../../src/engine/types.js';
import { type ChannelHistory } from '../../src/csv/history.js';
import { type Objection } from '../../src/board/evidence.js';
import { sayFor } from '../../src/board/fixed.js';
import { plural } from '../../src/engine/format.js';
import { $ } from './dom.js';
import { moneyUi } from '../../src/board/display.js';


export const TRIALS = 4000;
/** The 95% sampling margin on the chance, in whole points, rounded up: at most 2 points at 4,000 runs. */
export const margin = (b: SimResult) => {
  // Rounded up, so the margin shown is never smaller than the real one.
  const n = Math.max(1, Math.ceil(196 * Math.sqrt((b.pHit * (1 - b.pHit)) / b.trials)));
  return plural(n, 'point');
};
/** The sales team's cost across the period, or 0 when no cost per rep is given. */
export const teamCost = (p: Plan) => (p.team.costPerRep ?? 0) * p.team.reps * p.months;
// The drivers use the same number of runs and the same seed as the result and the fixes, so their odds line up.
export const SENS_TRIALS = TRIALS;

// ---------- State ----------
export interface State {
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
  /** Why the target box cannot be used, or null. While set, no result is shown. */
  targetError: string | null;
  /** The plan and what-ifs as last saved, opened or started from, as JSON. Null when there is nothing to compare with. */
  saved: string | null;
}
export const state: State = { plan: null, step: 1, base: null, scenarios: null, swings: null, resultsFor: '', history: [], targets: {}, byChannel: {}, selected: new Set(), custom: [], ai: null, aiFor: '', targetError: null, saved: null };

/**
 * A file fills the channels but not the target or the team. After an import onto the starter plan, step 2 says so
 * and offers the won new bookings of the file's last 12 months as a starting target.
 */
export let nudge: { won: number; deals: number; to: Date } | null = null;
export const setNudge = (v: typeof nudge) => { nudge = v; };

/** Set when a file's amounts are in another currency than the plan: shown as a note on step 2 until closed or the currency is changed. */
export let currencyNote: string | null = null;
export const setCurrencyNote = (v: string | null) => { currencyNote = v; };

/** The visitor's key, kept in this tab's memory. Saved to the device only if they tick remember. */
export let aiKey = '';
export const setAiKey = (v: string) => { aiKey = v; };

export const plan = () => state.plan!;
export const money = (v: number) => moneyUi(v, state.plan?.currency ?? 'USD');
export const say = () => sayFor(plan());
export const announce = (t: string) => {
  const el = $('announce');
  el.textContent = '';
  setTimeout(() => (el.textContent = t), 30);
};

/** Every what-if: the presets, then the visitor's own. */
export const allScenarios = () => [...PRESETS, ...state.custom];

/** What the board room and the board page read, once the odds, what-ifs and drivers are ready. */
export function boardCtx(): BoardContext | null {
  if (!state.base || !state.scenarios || !state.swings) return null;
  return { plan: plan(), base: state.base, scenarios: state.scenarios, swings: state.swings, history: state.byChannel };
}

/**
 * Asks the steps make of the page as a whole: mark the plan changed, or run it again. steps.ts fills these
 * in when it loads, so a step can ask without importing steps.ts back.
 */
export const flow: { changed: () => void; refresh: () => Promise<void> } = { changed: () => {}, refresh: async () => {} };
