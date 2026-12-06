// The one-click what-ifs. Each is a set of levers, so they stack and a custom one is the same shape.
import { simulate, SPEND_RETURN, stack, type SimOptions } from './simulate.js';
import type { Levers, Plan, Scenario, SimResult } from './types.js';

// The budget cut's words come from the same rule the runs use: leads move with spend to the power SPEND_RETURN.
const CUT = 0.2;
const leadsFall = Math.round((1 - (1 - CUT) ** SPEND_RETURN) * 100);

export const PRESETS: Scenario[] = [
  {
    id: 'budget-cut',
    label: 'Budget cut 20%',
    says: `Spend falls ${CUT * 100}% on every channel. Leads from paid channels fall about ${leadsFall}%, because the dollars cut first are the ones that bought the fewest leads.`,
    levers: { spendPct: -CUT },
  },
  {
    id: 'best-dries-up',
    label: 'Best channel dries up for a quarter',
    says: 'The channel that brings the most new bookings brings no leads for the first three months, and you stop spending on it.',
    levers: { pause: [{ channel: 'best', fromMonth: 0, months: 3 }] },
  },
  {
    id: 'two-reps',
    label: 'Hire two more sales reps',
    says: 'Two reps join at the start. They work a full load once their ramp-up months are over. This only helps if the team has more opportunities than it can work.',
    levers: { extraReps: 2 },
  },
  {
    id: 'longer-cycle',
    label: 'Sales cycle 30 days longer',
    says: 'Every deal takes 30 days longer to close, including deals already in progress.',
    levers: { cycleDays: 30 },
  },
  {
    id: 'smaller-deals',
    label: 'Deal size down 15%',
    says: 'New deals are worth 15% less on average.',
    levers: { dealSizePct: -0.15 },
  },
  {
    id: 'price-up',
    label: 'Price up 10%',
    says: 'Deals are worth 10% more, and you win fewer of them. You set how many fewer on the Channels step, under The market. By default you win 10% fewer deals, so bookings stay about the same.',
    levers: { priceRise: 0.1 },
  },
];

export interface ScenarioResult {
  scenario: Scenario;
  result: SimResult;
  /** Change in the chance of hitting the target, in points (0 to 100 scale). */
  deltaPoints: number;
}

/** Runs each what-if on its own against the same base runs, so the change in odds is a fair comparison. */
export function runEach(plan: Plan, scenarios: Scenario[], base: SimResult, opts: SimOptions = {}): ScenarioResult[] {
  return scenarios.map((scenario) => {
    const result = simulate(plan, scenario.levers, { trials: base.trials, seed: base.seed, ...opts });
    return { scenario, result, deltaPoints: (result.pHit - base.pHit) * 100 };
  });
}

/** Runs several what-ifs stacked together. */
export function runStacked(plan: Plan, scenarios: Scenario[], base: SimResult, opts: SimOptions = {}): SimResult {
  return simulate(plan, stack(scenarios.map((s) => s.levers)), { trials: base.trials, seed: base.seed, ...opts });
}

/** The two what-ifs that hurt the odds most, for the board page. Ties go to the lower middle result. */
export function worstTwo(results: ScenarioResult[]): ScenarioResult[] {
  return [...results]
    .sort((a, b) => a.deltaPoints - b.deltaPoints || a.result.p50 - b.result.p50)
    .slice(0, 2);
}

/** A custom what-if from the form: every field is optional. */
export function customScenario(label: string, levers: Levers): Scenario {
  const bits: string[] = [];
  const pct = (x: number) => `${x > 0 ? 'up' : 'down'} ${Math.round(Math.abs(x) * 100)}%`;
  if (levers.spendPct) bits.push(`spend ${pct(levers.spendPct)}`);
  if (levers.leadsPct) bits.push(`leads ${pct(levers.leadsPct)}`);
  if (levers.dealSizePct) bits.push(`deal size ${pct(levers.dealSizePct)}`);
  if (levers.winRatePct) bits.push(`win rate ${pct(levers.winRatePct)}`);
  if (levers.cycleDays) bits.push(`sales cycle ${levers.cycleDays > 0 ? 'longer' : 'shorter'} by ${Math.abs(levers.cycleDays)} days`);
  if (levers.extraReps) bits.push(`${levers.extraReps > 0 ? 'add' : 'lose'} ${Math.abs(levers.extraReps)} ${Math.abs(levers.extraReps) === 1 ? 'rep' : 'reps'}`);
  if (levers.priceRise) bits.push(`price ${pct(levers.priceRise)}`);
  for (const s of levers.slower ?? []) bits.push(`one channel ${s.days} days slower`);
  for (const p of levers.pause ?? []) bits.push(`${p.channel === 'best' ? 'best channel' : 'one channel'} off for ${p.months} months`);
  const says = bits.length ? `${bits.join(', ')}.` : 'No changes yet.';
  return { id: `custom-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, label: label || 'My what-if', says: says[0]!.toUpperCase() + says.slice(1), levers };
}
