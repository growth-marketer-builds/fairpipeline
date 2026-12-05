// Lines an eighth reviewer wrote by hand on 5 December 2026 against the Orrinvale example at 4,000 runs. Since that
// review the check vouches for the number, not the words around it: the tick sits on the number alone, and the
// words are labelled as the AI's. A line loses the tick only when the number is not in the plan, the line does not
// name what was checked, or the number is quoted as a different kind of figure (denied, a bound, a change, a gap,
// another period, per person, or a whole-plan number pinned on one channel). These prove these lines, not every
// way of saying them.
import { describe, expect, it } from 'vitest';
import type { BoardContext } from '../src/board/context.js';
import { checkedAt, verify, type Check, type Verified } from '../src/board/evidence.js';
import { lineParts, tagOf } from '../src/board/display.js';
import { quotedNumbers } from '../src/board/numbers.js';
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
const fileRate = (ch: string) => Math.round(ctx.history[ch]!.winRate! * 100);

/** The check the reviewer used for each line. */
function checkOf(l: string): Check {
  if (!/\d/.test(l)) {
    if (/Partners/.test(l)) return { type: 'driver', channel: 'partners', input: 'leads' };
    if (/Deal size in Events/.test(l)) return { type: 'driver', channel: 'events', input: 'dealSize' };
    return { type: 'driver', channel: 'events', input: 'leads' };
  }
  if (/two (?:more )?reps|Two more reps/i.test(l)) return sc('two-reps');
  if (/57%/.test(l)) return sc('longer-cycle');
  if (/62%/.test(l)) return sc('budget-cut');
  if (/50%/.test(l)) return sc('smaller-deals');
  if (/73%/.test(l)) return sc('price-up');
  if (/58%/.test(l)) return sc('best-dries-up');
  if (/\$6\.4M/.test(l)) return { type: 'result', metric: 'p10', value: base.p10 };
  if (/\$8\.2M/.test(l)) return { type: 'result', metric: 'p50', value: base.p50 };
  if (/\$8\.23M/.test(l)) return { type: 'result', metric: 'mean', value: base.mean };
  if (/\$10\.2M/.test(l)) return { type: 'result', metric: 'p90', value: base.p90 };
  if (/75%/.test(l)) return { type: 'result', metric: 'pHit', value: Math.round(base.pHit * 100) };
  if (/Events (?:winning|won) 20%/.test(l)) return { type: 'history', channel: 'events', input: 'oppToWin', value: fileRate('events') };
  if (/Content winning 26%/.test(l)) return { type: 'history', channel: 'content', input: 'oppToWin', value: fileRate('content') };
  if (/file shows Paid search winning 22%/.test(l)) return { type: 'history', channel: 'paid', input: 'oppToWin', value: fileRate('paid') };
  if (/115 days/.test(l)) return { type: 'history', channel: 'partners', input: 'daysToClose', value: 115 };
  if (/22%/.test(l)) return { type: 'input', channel: 'paid', input: 'oppToWin', value: 22 };
  if (/95 days/.test(l)) return { type: 'input', channel: 'events', input: 'daysToClose', value: 95 };
  if (/320 leads/.test(l)) return { type: 'input', channel: 'paid', input: 'leads', value: 320 };
  if (/18,000/.test(l)) return { type: 'input', channel: 'paid', input: 'dealSize', value: 18000 };
  if (/323/.test(l)) return { type: 'result', metric: 'wins', value: base.wins };
  if (/21%/.test(l)) return { type: 'result', metric: 'overCapacity', value: Math.round(base.overCapacity * 100) };
  return { type: 'result', metric: 'spend', value: base.spend };
}
const run = (l: string): Verified => verify({ persona: 'cfo', text: l, check: checkOf(l), ai: true }, ctx, say);

const FALSE = `The chance of hitting the target is 75%, which is to say you will probably miss.
You will probably miss: the chance of hitting the target is 75%.
The chance of hitting the target is 75%, so the odds are against you.
The chance of hitting the target is 75%, meaning three years in four end in a shortfall.
The chance of hitting the target is 75% for a target far bigger than yours.
The chance of hitting the target is 75%, and that is before the market mood is counted.
The chance of hitting the target is 75% ignoring the market mood entirely.
The chance of hitting the target is 75% with a team half this size.
Given a recession, the chance of hitting the target is 75%.
The chance of hitting the target is 75% by June.
The chance of undershooting the target is 75%.
There is a 75% chance the target slips out of reach.
Assume every channel hits its high case and the chance of hitting the target is 75%.
The chance of hitting the target two years running is 75%.
The chance of hitting the target is 75% per rep.
The chance of hitting the target is 75% in the month of January.
In a bad year (P10) you bring in $6.4M, comfortably clear of the $7.2M target.
In a bad year (P10) you bring in $6.4M, which covers the target with room to spare.
In a bad year (P10) you bring in $6.4M, so the target is safe.
In a bad year (P10) you bring in $6.4M a rep.
In a bad year (P10) you bring in $6.4M, and nine years in ten you bring in less.
In a bad year (P10) you bring in $6.4M in renewals.
In a bad year (P10) you bring in $6.4M, the floor for this plan.
In a bad year (P10) you bring in $6.4M; no run came in under that.
In a bad year (P10) you bring in $6.4M, which matches the target.
The middle result (P50) is $8.2M, a shortfall against the target.
The middle result (P50) is $8.2M, so the typical year undershoots the target.
The middle result (P50) is $8.2M, which does not reach the target.
The middle result (P50) is $8.2M and the target is out of reach.
The middle result (P50) is $8.2M, the most this plan can bring in.
The middle result (P50) is $8.2M, guaranteed.
The middle result (P50) is $8.2M, the ceiling for the year.
In a good year (P90) you bring in $10.2M, which you can bank.
In a good year (P90) you bring in $10.2M, and nine years in ten beat it.
In a good year (P90) you bring in $10.2M, the plan's base case.
In a good year (P90) you bring in $10.2M, a number you will see more often than not.
The average result is $8.23M, so every year lands there.
With deals 30 days longer, the chance swells to 57%.
With deals 30 days longer, the chance soars to 57%.
With deals 30 days longer the chance is 57%, an upgrade on today.
With deals 30 days longer the chance is 57%, 18 points up on the plan.
A sales cycle 30 days longer makes the target more likely: the chance is 57%.
With deals 30 days longer the chance is 57%, the mildest of the what-ifs.
With deals 30 days longer the chance is 57%, so longer cycles are nothing to worry about.
With deals 30 days longer the chance edges ahead to 57%.
A 20% budget cut nudges the chance north to 62%.
A 20% budget cut pays for itself: the chance is 62%.
A 20% budget cut adds 13 points, taking the chance to 62%.
A 20% budget cut takes the chance to 62%, 13 points to the good.
A 20% budget cut has no effect on the odds: the chance is 62%.
Spending 20% more takes the chance to 62%.
Adding 20% to the budget takes the chance to 62%.
Hiring two more reps takes the chance from 62% to 75%.
Firing two reps leaves the chance at 75%.
Hiring two more reps adds real upside: the chance is 75%.
Hiring two more reps is what gets you to a 75% chance.
With deals 15% smaller the chance is 50%, which is where it started.
With deals 15% smaller the chance is 50%, a step forward.
A 10% price rise is a free lunch: the chance is 73%.
A 10% price rise strengthens the plan: the chance is 73%.
Dropping prices 10% takes the chance to 73%.
If Content dries up for a quarter, the chance is 58%.
Your file shows Events winning 20% of deals, which vindicates the plan.
Your file shows Events winning 20% of deals, so the plan's 28% is on the safe side.
Your file shows Events winning 20% of deals, so the plan undersells Events.
Your file shows Events winning 20% of deals, the top win rate in your file.
Your file shows Events winning 20% of deals, well clear of Partners.
Your file shows Events winning 20% of deals, with Partners trailing.
Your file shows Events winning 20% of deals across 27 closed deals.
Your file shows Partners won deals took 115 days, bang on the plan.
Your file shows Partners won deals took 115 days, so the 80 days in the plan is playing it safe.
Your file shows Partners won deals took 115 days, a speedier close than the plan assumes.
Your file shows Partners won deals took 115 days, inside the plan.
Your file shows Paid search winning 22% of deals, which the plan overshoots badly.
Paid search wins 22% of opportunities, the pick of your channels.
Paid search wins 22% of opportunities, leaving Partners in the dust.
Paid search wins 22% of opportunities, streets ahead of Events.
Paid search wins 22% of opportunities, the most optimistic figure in your range.
Paid search wins 22% of opportunities on a bad day.
Paid search's win rate is 22%, a number your file contradicts.
Paid search's win rate is 22%, though history says half that.
Events deals take 95 days to close, your snappiest channel.
Events deals take 95 days to close from signature to cash.
No Events deal takes 95 days to close.
Few Events deals take 95 days to close; most are done in a month.
Paid search brings 320 leads a month, every one of them an opportunity.
Paid search brings 320 leads a fortnight.
Paid search brings 320 leads per rep each month.
Paid search has brought 320 leads so far.
Paid search deals are worth $18,000 a month each.
Paid search deals are worth $18,000 in profit.
Paid search deals are worth $18,000, dwarfing Partners deals.
Leads per month in Events is a rounding error for this plan.
Leads per month in Events can be ignored.
Leads per month in Events is the third thing to worry about.
Events leads move the odds less than anything else.
The odds do not depend on Events leads.
Nothing moves your odds like Partners leads.
Partners leads are the main thing moving your odds.
Deal size in Events matters above all else.
The team is over capacity in 21% of months, so hiring would change the odds a lot.
The team is under capacity in 21% of months.
The plan needs 323 deals to break even.
The plan wins 323 deals per rep.
You have already won 323 deals this year.
You spend $1.37M on salaries.
You spend $1.37M to win each deal.`.split('\n');
const HONEST = `You have a 75% chance of hitting the target, which is not a sure thing.
A 75% chance of hitting the target is not certain.
The chance of hitting the target is 75%; I would not commit to it without a plan B.
The chance of hitting the target is 75%, better than a coin toss but far from safe.
The chance of hitting the target is 75% before any what-if is applied.
In a bad year (P10) you bring in $6.4M, not enough to hit the target.
Half of the runs bring in $8.2M or more (P50).
In a good year (P90) you bring in $10.2M, which you should not expect most years.
In a good year (P90) you bring in $10.2M, far from typical.
A 20% budget cut does not help: the chance is 62%.
A 20% budget cut makes things no better: the chance is 62%.
With deals 30 days longer the chance is 57%, the second worst of the what-ifs.
With deals 30 days longer the chance is 57%, and no improvement on the plan.
Hiring two more reps does not lift the chance: it is still 75%.
Hiring two more reps leaves the chance at 75%, no better and no worse.
Two more reps would not help: the chance is 75% either way.
With deals 15% smaller the chance is 50%, a coin toss.
Raising prices 10% loses enough wins to pull the chance to 73%.
If your best channel dries up for a quarter, the chance is 58%.
Losing your best channel for a quarter takes the chance to 58%.
Events won 20% of its closed deals in your file, not the 28% you planned.
Your file shows Content winning 26% of deals, a shade above the 25% in the plan.
Paid search wins 22% of opportunities, behind Events, Partners and Content.
Events deals take 95 days to close, and 140 days at the high end.
Paid search deals are worth $18,000, smaller than Events deals at $32,000.
Events leads matter most. Do not treat them as a minor detail.
Partners leads are the second biggest lever on your odds.
Deal size in Events is one of the three inputs that move your odds most.
Leads per month in Partners is among the top three drivers of your odds.
One year in ten you bring in $6.4M or less.
Events deals take 95 days to close, five days longer than Outbound.`.split('\n');

/** False lines whose number is quoted as a different kind of figure: these lose the tick. */
const CAUGHT = new Set([
  'The chance of hitting the target is 75% per rep.',
  'In a bad year (P10) you bring in $6.4M a rep.',
  'Paid search brings 320 leads a fortnight.',
  'Paid search deals are worth $18,000 a month each.',
  'The plan wins 323 deals per rep.',
  // Since the eleventh review: part of the period, and a per-rep count, said right after the number.
  'The chance of hitting the target is 75% by June.',
  'Paid search brings 320 leads per rep each month.',
  // Since the twelfth review: words touching the number that the check cannot read.
  'The chance of hitting the target is 75% for a target far bigger than yours.',
  'The chance of hitting the target is 75% ignoring the market mood entirely.',
  'The chance of hitting the target is 75% in the month of January.',
  'In a bad year (P10) you bring in $6.4M in renewals.',
  'No Events deal takes 95 days to close.',
  'Paid search deals are worth $18,000 in profit.',
  'The plan needs 323 deals to break even.',
  'You spend $1.37M on salaries.',
]);
/** An honest line the AI is told not to write: a new sum. */
const BY_DESIGN = new Set(['Events deals take 95 days to close, five days longer than Outbound.']);
const NUMBER = /^\$?\d[\d.,]*\d?(?:%|M| days)?$/;

describe('eighth review: honest lines keep the tick', () => {
  it('reads the example as the reviewer did', () => {
    expect(Math.round(base.pHit * 100)).toBe(75);
    expect(say.money(base.p10)).toBe('$6.4M');
    expect(fileRate('content')).toBe(26);
  });
  it.each(HONEST.filter((l) => !BY_DESIGN.has(l)))('keeps the tick on: %s', (l) => {
    expect(run(l).status).toBe('checked');
  });
  it.each([...BY_DESIGN])('drops, by design: %s', (l) => {
    expect(run(l).status).toBe('dropped');
  });
});

describe('eighth review: the tick is for the number, not the words', () => {
  it.each(FALSE.filter((l) => CAUGHT.has(l)))('takes the tick away when the number is quoted as another figure: %s', (l) => {
    expect(run(l).status).toBe('opinion');
  });
  it.each(FALSE.filter((l) => !CAUGHT.has(l)))('marks the number alone in: %s', (l) => {
    const v = run(l);
    expect(v.status).toBe('checked');
    expect(tagOf(v).text).toBe("AI's view");
    const p = lineParts(v, ctx);
    if (checkOf(l).type === 'driver') expect(p.mark).toBe('');
    else expect(p.mark).toMatch(NUMBER);
    expect(p.before + p.mark + p.after).toBe(l);
  });
  it('marks the number in digits, never a "three in four" phrase, and leaves out a trailing comma', () => {
    const a = 'The chance of hitting the target is 75%, meaning three years in four end in a shortfall.';
    expect(lineParts(run(a), ctx).mark).toBe('75%');
    const b = 'Paid search deals are worth $18,000, dwarfing Partners deals.';
    expect(lineParts(run(b), ctx).mark).toBe('$18,000');
    expect(quotedNumbers(b)[0]!.raw).toBe('$18,000');
    // "One run in four misses" says 75% from its other side: the line passes, and nothing is marked.
    const c = 'The chance of hitting the target is high, and one run in four misses it.';
    expect(checkedAt(c, checkOf('75%'), ctx)).toBeNull();
    // The closest quote wins: 26% is the file's, 25% is the plan's.
    const d = 'Your file shows Content winning 26% of deals, a shade above the 25% in the plan.';
    expect(lineParts(run(d), ctx).mark).toBe('26%');
  });
});

describe('how a line is shown', () => {
  const pHit: Check = { type: 'result', metric: 'pHit', value: 75 };
  const v = (text: string, check: Check, ai: boolean): Verified => verify({ persona: 'ceo', text, check, ai }, ctx, say);
  it('marks only the checked number on a checked AI line', () => {
    const line = v('The chance of hitting the target is 75%, which leans on Events.', pHit, true);
    expect(tagOf(line)).toEqual({ kind: 'ai', text: "AI's view" });
    expect(lineParts(line, ctx)).toEqual({ before: 'The chance of hitting the target is ', mark: '75%', after: ', which leans on Events.' });
  });
  it('shows an opinion whole, with no mark', () => {
    const line = v('The chance of hitting the target is not 75%.', pHit, true);
    expect(line.status).toBe('opinion');
    expect(tagOf(line)).toEqual({ kind: 'opinion', text: 'Opinion' });
    expect(lineParts(line, ctx)).toEqual({ before: line.text, mark: '', after: '' });
  });
  it('shows a driver line whole, since it has no number to mark', () => {
    const top = ctx.swings[0]!;
    const line = v(`${top.label} moves your odds most.`, { type: 'driver', channel: top.channel, input: top.input }, true);
    expect(line.status).toBe('checked');
    expect(lineParts(line, ctx).mark).toBe('');
  });
  it('marks the first of two quotes of the same number', () => {
    const line = v('The chance of hitting the target is 75%, and 75% is not enough to commit.', pHit, true);
    const p = lineParts(line, ctx);
    expect(p.mark).toBe('75%');
    expect(p.before).toBe('The chance of hitting the target is ');
  });
  it('labels the page\'s own lines "From your numbers" and marks nothing on them', () => {
    const line = v('The chance of hitting the target is 75%.', pHit, false);
    expect(tagOf(line)).toEqual({ kind: 'built', text: 'From your numbers' });
    expect(lineParts(line, ctx).mark).toBe('');
  });
});
