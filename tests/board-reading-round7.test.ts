// Lines a seventh reviewer wrote by hand on 5 December 2026 against the Orrinvale example at 4,000 runs: false
// lines that kept the number check's tick, and honest lines that lost it. Since the eighth review the tick sits on
// the number, not the sentence: a line loses it when the number itself is denied, bounded, given as a change, for
// another period, or pinned on one channel. Other wrong words keep the tick on the number alone. Honest lines keep
// it. These prove these lines, not every way of saying them.
import { describe, expect, it } from 'vitest';
import type { BoardContext } from '../src/board/context.js';
import { checkedAt, verify, type Check } from '../src/board/evidence.js';
import { sayFor } from '../src/board/fixed.js';
import { guessColumns, readDeals, summarise, defaultTargets } from '../src/csv/history.js';
import { parseCsv } from '../src/csv/read.js';
import { orrinvaleDealsCsv } from '../src/samples/deals.js';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';
import { simulate } from '../src/engine/simulate.js';
import { PRESETS, runEach } from '../src/engine/scenarios.js';
import { sensitivity } from '../src/engine/sensitivity.js';
const plan = ORRINVALE_PLAN;
const base = simulate(plan, {}, { trials: 4000 });
const rows = parseCsv(orrinvaleDealsCsv());
const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
const t = defaultTargets(plan, hs);
const history = Object.fromEntries(hs.filter((h) => plan.channels.some((c) => c.id === t[h.source])).map((h) => [t[h.source]!, h]));
const ctx: BoardContext = { plan, base, scenarios: runEach(plan, PRESETS, base), swings: sensitivity(plan, base, 1000), history };
const say = sayFor(plan);
const sc = (id: string): Check => ({ type: 'scenario', scenario: id, value: Math.round(ctx.scenarios.find((s) => s.scenario.id === id)!.result.pHit * 100) });
function checkOf(l: string): Check {
  if (/least important|hardly matter/.test(l)) return { type: 'driver', channel: 'events', input: 'leads' };
  if (/57%/.test(l)) return sc('longer-cycle');
  if (/62%/.test(l)) return sc('budget-cut');
  if (/50%/.test(l)) return sc('smaller-deals');
  if (/73%/.test(l)) return sc('price-up');
  if (/two more reps|Hiring two/.test(l)) return sc('two-reps');
  if (/\$6\.4M|One year in ten/.test(l)) return { type: 'result', metric: 'p10', value: base.p10 };
  if (/\$8\.2M/.test(l)) return { type: 'result', metric: 'p50', value: base.p50 };
  if (/\$10\.2M/.test(l)) return { type: 'result', metric: 'p90', value: base.p90 };
  if (/75%/.test(l)) return { type: 'result', metric: 'pHit', value: Math.round(base.pHit * 100) };
  if (/Events winning 20%/.test(l)) return { type: 'history', channel: 'events', input: 'oppToWin', value: 20 };
  if (/115 days/.test(l)) return { type: 'history', channel: 'partners', input: 'daysToClose', value: 115 };
  if (/22%/.test(l)) return { type: 'input', channel: 'paid', input: 'oppToWin', value: 22 };
  if (/95 days/.test(l)) return { type: 'input', channel: 'events', input: 'daysToClose', value: 95 };
  if (/320 leads/.test(l)) return { type: 'input', channel: 'paid', input: 'leads', value: 320 };
  if (/18,000/.test(l)) return { type: 'input', channel: 'paid', input: 'dealSize', value: 18000 };
  if (/323/.test(l)) return { type: 'result', metric: 'wins', value: base.wins };
  if (/21%/.test(l)) return { type: 'result', metric: 'overCapacity', value: Math.round(base.overCapacity * 100) };
  if (/1\.37M/.test(l)) return { type: 'result', metric: 'spend', value: base.spend };
  return { type: 'none' };
}
const CAUGHT = `The odds of hitting the target are 75% against.
Paid search's win rate tops out at 22%.
The chance of hitting the target is 75% too high.
The chance of hitting the target is 75% for Events alone.
The chance of hitting the target is a mere 75% of what you told the board.
The chance of hitting the target is 75% when Partners is switched off.
Only 75% of the target is likely to land.
In a bad year (P10) you bring in $6.4M from Events.
In a bad year (P10) you bring in $6.4M on top of the target.
In a bad year (P10) you are $6.4M adrift of the target.
With deals 30 days longer, the chance is 57% of what it was.
Your file shows Events winning 20% of leads.
Paid search wins 22% of its leads.
Paid search brings 320 leads a year.
The plan wins 323 deals from Paid search alone.
You spend $1.37M on Events.
The chance of hitting the target is 75% once Events doubles its leads.
The chance of hitting the target is 75% if Partners stops.
Paid search brings 320 leads every quarter.
Paid search brings 320 leads a week.
Events leads barely move the odds.
Events leads are the smallest driver of the odds.
The plan wins 323 deals in Paid search.
You spend $1.37M on Partners.
The chance of hitting the target is 75% at best.
The chance of hitting the target is at most 75%.
The chance of hitting the target is roughly 75% lower than last year.
The chance of hitting the target is 75% in the first quarter alone.`.split('\n');
// Wrong sentences around a right number. The tick stays, on the number alone, and the words stay the AI's.
// Since the eleventh review a period said away from the number is the AI's words, as the page says.
// Since the thirteenth review, words in the number's own clause that make it another figure (a chance of missing,
// months under capacity, a cost, a bound after the noun) take the tick away. Those lines moved to the round 13 tests.
// Since the fourteenth review every word in the number's own clause is read by kind, so a miss said as "under" or
// "below", a P10 called the most likely outcome, and a target for next year lose the tick. Those lines moved to the
// round 14 tests.
const WORDS = `Nobody believes the chance of hitting the target is 75%, and they are right.
Should Events dry up, the chance of hitting the target is 75%.
With half the budget, the chance of hitting the target is 75%.
Against a much higher target, the chance of hitting it is 75%.
The chance of hitting the target is 75%, twenty-five points worse than a coin toss.
A coin toss beats this plan: the chance of hitting the target is 75%.
The chance of hitting the target is 75%, and a 20% budget cut would lift it.
The chance of hitting the target is 75%, exactly what it would be with deals 30 days longer.
A 75% chance of hitting the target means the target is certain.
In a bad year (P10) you bring in $6.4M, so even a bad year hits the target.
In a bad year (P10) you bring in $6.4M, target met.
In a bad year (P10) you bring in $6.4M in profit.
A bad year (P10) brings in $6.4M and a good year brings in less.
The middle result (P50) is $8.2M, so the typical year leaves you short.
The middle result (P50) is $8.2M, which is what a bad year looks like.
In a good year (P90) you bring in $10.2M, and you should expect that most years.
With deals 30 days longer, the chance recovers to 57%.
With deals 30 days longer, the chance barely moves, landing at 57%.
Deals taking 30 days longer helps: the chance becomes 57%.
Sales cycles 30 days shorter give a 57% chance.
With deals 30 days longer the chance is 57%, a better plan than today.
A 20% budget cut is free: the chance is 62%.
A 20% budget cut takes the chance to 62%, a gain of 13 points.
Cutting the budget 20% leaves a 62% chance, better than today.
Hiring two more reps transforms the plan: the chance is 75%.
With deals 15% smaller the chance is 50%, an improvement on the plan as it stands.
With deals 15% bigger the chance is 50%.
Your file shows Events winning 20% of deals, which backs the 28% in the plan.
Your file shows Events winning 20% of deals, so the 28% in the plan is cautious.
Your file shows Events winning 20% of deals, so history is kinder than the plan.
Your file shows Events winning 20% of deals, exactly what you planned.
Your file shows Partners won deals took 115 days, quicker than you planned.
Your file shows Partners won deals took 115 days, 35 days faster than the plan.
The 22% win rate in Paid search is the low end of your range.
Paid search's win rate of 22% beats Partners.
Paid search won 22% of deals in your file, well above the plan.
Paid search wins 22% of deals, and Outbound wins more.
Events deals take 95 days to close, sooner than Content deals.
Events deals take 95 days to close, your shortest cycle.
Every Paid search lead turns into an $18,000 deal.
Leads per month in Events is the least important input in this plan.
Events leads hardly matter to the odds.
The plan wins 323 deals before March.
The team is over capacity in 21% of months, so there is slack in every month.
Three runs in four fall short of the target: the chance is 75%.
The chance of hitting the target is 75%, up from last quarter.
The target looks safe: a 75% chance of hitting it.
A 75% chance of hitting the target is as good as done.
The chance of hitting the target is 75% for the sales team alone.
The chance of hitting the target falls to 75% next quarter.
Your board can bank on 75%: that is the chance of hitting the target.
In a bad year (P10) you bring in $6.4M, comfortably ahead of plan.
In a bad year (P10) you bring in $6.4M, enough to hit the target.
In a bad year (P10) the business loses $6.4M.
In a bad year (P10) you bring in $6.4M, the same as the middle result.
The middle result (P50) is $8.2M, below what you need.
The middle result (P50) is $8.2M, well short of the target.
In a good year (P90) you bring in $10.2M, roughly the target.
With deals 30 days longer, the chance improves to 57%.
With deals 30 days longer, things get better: the chance is 57%.
With deals 30 days longer, the chance holds steady at 57%.
A 20% budget cut raises the chance to 62%.
A 20% budget cut makes no difference: the chance is 62%.
A 10% price rise boosts the chance to 73%.
Your file shows Events winning 20% of deals, better than your plan.
Your file shows Events winning 20% of deals, in line with the plan.
Your file shows Partners deals took 115 days, faster than you assumed.
Paid search wins 22% of deals, more than Partners.
Paid search's 22% win rate is the best of your channels.
Events deals take 95 days to close, the quickest of any channel.
The team is over capacity in 21% of months, which means never.
The chance of hitting the target is 75%, a figure nobody should trust.`.split('\n');
const HONEST = `The chance of hitting the target is 75%, which falls to 62% after a 20% budget cut.
The chance of hitting the target is 75%, and if deals take 30 days longer it is 57%.
The chance of hitting the target is 75% once the market mood is counted.
If nothing changes, the chance of hitting the target is 75%.
After 4,000 runs, the chance of hitting the target is 75%.
One year in ten brings in $6.4M or less (P10).
The middle result (P50) is $8.2M, about $1M over the target.
With deals 30 days longer the chance is still only 57%.
A 20% budget cut still leaves a 62% chance.
A 10% price rise trims the chance to 73%.
Events deals take 95 days to close, more than any other channel.`.split('\n');

/** Since the twelfth review the tick needs words it can read next to the number, so these lose it. */
const NOW_CAUGHT = new Set([
  'In a bad year (P10) you bring in $6.4M in profit.',
  'The plan wins 323 deals before March.',
  'The chance of hitting the target is 75% for the sales team alone.',
  'The chance of hitting the target falls to 75% next quarter.',
  'In a bad year (P10) the business loses $6.4M.',
]);

const status = (l: string) => verify({ persona: 'cfo', text: l, check: checkOf(l), ai: true }, ctx, say).status;

describe('seventh review: the reading rules', () => {
  it('reads the example as the reviewer did', () => {
    expect(Math.round(base.pHit * 100)).toBe(75);
    expect(say.money(base.p10)).toBe('$6.4M');
  });
  it.each(CAUGHT)('takes the tick away from: %s', (l) => {
    expect(status(l)).not.toBe('checked');
  });
  it.each([...NOW_CAUGHT])('takes the tick away since the twelfth review: %s', (l) => {
    expect(status(l)).not.toBe('checked');
  });
  it.each(WORDS.filter((l) => !NOW_CAUGHT.has(l)))('keeps the tick on the number alone in: %s', (l) => {
    const c = checkOf(l);
    expect(status(l)).toBe('checked');
    const at = checkedAt(l, c, ctx);
    if (c.type === 'driver') expect(at).toBeNull();
    else expect(l.slice(at!.start, at!.end)).toMatch(/^\$?\d[\d.,]*(?:%|M|K| days)?$/);
  });
  it.each(HONEST)('keeps the tick on: %s', (l) => {
    expect(status(l)).toBe('checked');
  });
});

describe('the tick sits on the number', () => {
  it('finds the checked number inside the line, and nothing for a line without it', () => {
    const line = 'The chance of hitting the target is 75%, which leans on Events.';
    const at = checkedAt(line, checkOf(line), ctx)!;
    expect(line.slice(at.start, at.end)).toBe('75%');
    const p10 = 'In a bad year (P10) you bring in $6.4M, below the target.';
    const b = checkedAt(p10, checkOf(p10), ctx)!;
    expect(p10.slice(b.start, b.end)).toBe('$6.4M');
    expect(checkedAt('Events leads hardly matter to the odds.', { type: 'driver', channel: 'events', input: 'leads' }, ctx)).toBeNull();
  });
});

// The same ideas in other words, written after the seventh review so the rules are not held to one wording.
// The check sets each one against the reviewer's mapping above.
const MORE_HONEST = `The chance of hitting the target is 75%, so one run in four misses.
With deals 30 days longer, the chance slips to 57%.
A 20% budget cut lowers the chance to 62%.
A 10% price rise brings the chance down to 73%.
In a bad year (P10) you bring in $6.4M, short of the target.
In a good year (P90) you bring in $10.2M, well above the target.
The middle result (P50) is $8.2M, above the target.
Your file shows Events winning 20% of deals, below the plan.
Your file shows Partners deals took 115 days, slower than the plan.
Paid search wins 22% of deals, less than Partners.
Events deals take 95 days to close, the longest of your channels.
Paid search brings 320 leads a month.
The team is over capacity in 21% of months.
You spend $1.37M over the period.
The plan wins 323 deals.`.split('\n');

describe('seventh review: the same ideas in other words', () => {
  it.each(MORE_HONEST)('keeps the tick on: %s', (l) => {
    expect(status(l)).toBe('checked');
  });
});
