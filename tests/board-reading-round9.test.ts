// Lines a ninth reviewer wrote by hand on 5 December 2026 against the Orrinvale example at 4,000 runs, and the same
// ideas in other words written after that review. The review found honest lines greyed by rules that read past the
// number, and the mark landing on the wrong copy of a figure. Now only words touching the number count, the mark
// sits where the number was read, and a figure with a minus sign, another currency, "points" for a level, or a
// near miss is never marked as matching the plan. These prove these lines, not every way of saying them.
import { describe, expect, it } from 'vitest';
import { facts, type BoardContext } from '../src/board/context.js';
import { verify, type Check, type Verified } from '../src/board/evidence.js';
import { lineParts } from '../src/board/display.js';
import { quotedNumbers } from '../src/board/numbers.js';
import { sayFor } from '../src/board/fixed.js';
import { guessColumns, readDeals, summarise, defaultTargets } from '../src/csv/history.js';
import { parseCsv } from '../src/csv/read.js';
import { orrinvaleDealsCsv } from '../src/samples/deals.js';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';
import { chanceShift, money } from '../src/engine/format.js';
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

type Metric = 'pHit' | 'p10' | 'p50' | 'p90' | 'mean' | 'wins' | 'spend' | 'overCapacity';

/** A check written short: "pHit", "p10=6450000", "sc:budget-cut", "hist:events:oppToWin", "in:paid:leads:320". */
function check(spec: string): Check {
  const [k, over] = spec.split('=');
  const v = over === undefined ? undefined : Number(over);
  const p = k!.split(':');
  if (p[0] === 'sc') return { type: 'scenario', scenario: p[1]!, value: v ?? Math.round(ctx.scenarios.find((s) => s.scenario.id === p[1])!.result.pHit * 100) };
  if (p[0] === 'hist')
    return { type: 'history', channel: p[1]!, input: p[2] as 'oppToWin' | 'daysToClose', value: p[3] ? Number(p[3]) : Math.round(ctx.history[p[1]!]!.winRate! * 100) };
  if (p[0] === 'in') return { type: 'input', channel: p[1]!, input: p[2] as 'leads', value: Number(p[3]) };
  const metric = (p[0] === 'cap' ? 'overCapacity' : p[0]) as Metric;
  const raw = base[metric];
  return { type: 'result', metric, value: v ?? (metric === 'pHit' || metric === 'overCapacity' ? Math.round(raw * 100) : raw) };
}
const run = (spec: string, text: string): Verified => verify({ persona: 'cfo', text, check: check(spec), ai: true }, ctx, say);

/** Honest lines: the reviewer's that lost the tick to a misfire, then the same ideas in other words. */
const HONEST: [string, string][] = [
  ["pHit", "You hit the target 75% of the time."],
  ["pHit", "You clear the target in 75% of simulated years."],
  ["pHit", "The plan beats the $7.2M target in 75% of the 4,000 runs."],
  ["pHit", "The target is cleared by 75% of the 4,000 runs."],
  ["pHit", "Your 75% chance of hitting the target leans hardest on Events leads."],
  ["pHit", "Across your five channels, the chance of hitting the target is 75%."],
  ["pHit", "You have a 3-in-4 chance of hitting the target (75%)."],
  ["pHit", "The chance of hitting the target is 75% against this year's $7.2M."],
  ["pHit", "The chance of hitting the target is 75% with Paid search bringing 320 leads per month."],
  ["pHit", "The chance of hitting the target is 75% on spend of $114K per month."],
  ["p10", "In a bad year (P10) you bring in $6.4M even if Partners holds up."],
  ["p50", "Your central case is $8.2M of new bookings."],
  ["cap", "The team is over capacity 21% of the time."],
  ["sc:budget-cut", "A 20% budget cut takes you to 62%."],
  ["sc:budget-cut", "Cut the budget 20% and the chance ends up 62%."],
  ["hist:events:oppToWin", "Your file has Events closing 20% of its deals."],
  ["hist:events:oppToWin", "In your file Events won 27 and lost 110, a 20% win rate."],
  ["hist:partners:daysToClose:115", "Your file shows Partners deals taking 115 days against the 80 in the plan."],
  ["in:paid:oppToWin:22", "Paid search wins 22% of the time."],
  ["in:paid:oppToWin:22", "Paid search converts 22% of its pipeline into wins."],
  ["in:outbound:leadToOpp:9", "Only 9% of Outbound leads become opportunities."],
  ["pHit", "The chance of hitting the target is 75%."],
  ["p10", "In a bad year (P10) you bring in $6.4M."],
  ["p50", "The middle result (P50) is $8.15M."],
  ["p50", "The middle result (P50) is $8.2M."],
  ["p90", "In a good year (P90) you bring in $10.2M."],
  ["mean", "The average result is $8.23M."],
  ["wins", "The plan wins 323 deals."],
  ["sc:longer-cycle", "A sales cycle 30 days longer takes the chance to 57%."],
  ["sc:two-reps", "Hiring two more reps leaves the chance at 75%."],
  ["in:paid:leads:320", "Paid search brings 320 leads a month."],
  ["in:events:dealSize:32000", "Events deals are worth $32,000."],
  ["pHit", "You reach the target in 75% of the runs."],
  ["pHit", "Seventy-five percent of runs end above the target."],
  ["pHit", "The target is met 75% of the time."],
  ["sc:budget-cut", "A 20% budget cut alone brings the chance down to 62%."],
  ["sc:budget-cut", "After a 20% budget cut you are at 62%."],
  ["sc:longer-cycle", "Add 30 days to the sales cycle and you land at 57%."],
  ["sc:price-up", "A 10% price rise leaves you at 73%."],
  ["hist:events:oppToWin", "Events closes 20% of its deals in your file."],
  ["hist:partners:daysToClose:115", "Partners took 115 days to close in your file, against 80 in the plan."],
  ["in:outbound:leadToOpp:9", "Outbound turns 9% of its leads into opportunities."],
  ["in:paid:oppToWin:22", "Paid search wins 22% of its opportunities."],
  ["pHit", "The chance of hitting the target is 75% with all five channels running."],
  ["pHit", "With Partners at 35 leads a month and Paid search at 320, the chance is 75%."],
  ["pHit", "You have a three-in-four chance of hitting the target."],
  ["p10", "One bad year in ten still brings in $6.4M (P10)."],
];

/** Honest lines whose number is bounded or hedged: the reason printed is true, so they stay opinions. */
const BOUNDED: [string, string][] = [
  ["pHit", "The chance of hitting the target is 75%, and several what-ifs pull it lower."],
  ["p10", "In nine years out of ten you bring in at least $6.4M (P10)."],
  ["p50", "Half the time you land under $8.2M (P50)."],
  ["p90", "Nine years in ten you stay under $10.2M (P90)."],
  ["sc:budget-cut", "A 20% budget cut drops the chance to just under 62%."],
  ["sc:smaller-deals", "With deals 15% smaller the chance is barely 50%."],
  ["in:events:daysToClose:140", "Events deals can take up to 140 days to close."],
  ["in:events:daysToClose:140", "Events deals take 140 days at the most."],
];

/** The same figure twice in one line: the mark goes on the copy the check is about, which here is the second. */
const MARKS: [string, string][] = [
  ["in:partners:leads:35", "Partners deals are worth $35,000, and it brings 35 leads a month."],
  ["in:partners:leads:35", "Partners deals are worth $35,000, and it brings 35 leads a month, more than any other channel."],
  ["in:events:leads:90", "Outbound deals take 90 days; Events brings 90 leads a month."],
  ["in:events:leads:90", "Outbound deals take 90 days; Events brings 90 leads a month, the fewest it ever could."],
  ["hist:events:oppToWin", "A 20% budget cut matters less than this: your file shows Events winning 20% of deals."],
  ["hist:events:oppToWin", "A 20% budget cut matters less than this: your file shows Events winning 20% of deals, above plan."],
];

/** False lines whose figure is not the plan's: another sign, currency or unit, a near miss, the other side, or pinned on one channel or person. */
const WRONG_FIGURE: [string, string][] = [
  ["pHit", "The chance of hitting the target is 25%, so three years in four you miss."],
  ["pHit", "The chance of hitting the target is -75%."],
  ["p10", "In a bad year (P10) you bring in £6.4M."],
  ["p10", "In a bad year (P10) you bring in 6.4M leads."],
  ["pHit", "The chance of hitting the target climbs 75 points."],
  ["sc:longer-cycle", "A sales cycle 30 days longer takes 57 points off the chance."],
  ["sc:budget-cut", "A 20% budget cut takes 62 points off the chance."],
  ["in:paid:oppToWin:22", "Paid search's win rate is 22 points."],
  ["pHit=74", "The chance of hitting the target is 74%."],
  ["sc:budget-cut=61", "A 20% budget cut takes the chance to 61%."],
  ["wins=326", "The plan wins 326 deals."],
  ["p10=6450000", "In a bad year (P10) you bring in $6.45M."],
  ["pHit", "Every month there is a 75% chance of hitting the target."],
  ["pHit", "Each rep has a 75% chance of hitting the target."],
  ["pHit", "The chance of hitting the target is capped at 75%."],
  ["pHit", "The chance of hitting the target tops out at 75%."],
  ["spend", "Your monthly spend is $1.37M."],
  ["pHit", "Events alone has a 75% chance of hitting the target."],
  ["spend", "You spend $1.37M a month."],
  ["sc:longer-cycle", "With deals 30 days longer the chance is 57% higher."],
  ["in:paid:leads:320", "Paid search brings 320 leads a day."],
  ["wins", "Each rep wins 323 deals."],
  ["hist:events:oppToWin", "Events has never won 20% of deals in your file."],
  ["in:paid:leads:320", "Paid search brings 320 leads an hour."],
  ["mean", "The average deal is $8.23M."],
  ["pHit", "The chance of hitting the target peaks at 75%."],
  ["pHit", "The chance of hitting the target is −75%."],
  ["p10", "In a bad year (P10) you bring in €6.4M."],
  ["pHit", "The chance of hitting the target is 76%."],
  ["p90", "In a good year (P90) you bring in $10.6M."],
  ["in:paid:oppToWin:22", "Paid search wins 22% of its leads."],
  ["pHit", "Any one rep has a 75% chance of hitting the target."],
  ["p50", "The middle result (P50) is $8.2M from Events."],
  ["pHit", "The chance of hitting the target is 75% if Outbound stops."],
];

/**
 * False lines whose number is the plan's, quoted as the same kind of figure. The tick stays on the number alone, the
 * words are labelled as the AI's, and the "Checked:" line under them gives the plan's own figure.
 */
const WORDS: [string, string][] = [
  ["cap", "The team has 21% spare capacity."],
  ["sc:budget-cut", "A 20% budget cut is harmless: the chance is 62% with or without it."],
  ["pHit", "The odds of a total wipeout are 75%."],
  ["pHit", "Odds of 75% mean the target is hit in every one of the 4,000 runs."],
  ["pHit", "Seventy-five percent is the chance of missing the target."],
  ["p10", "In a bad year (P10) you lose $6.4M."],
  ["p10", "The bad year (P10) of $6.4M is the plan's most likely result."],
  ["p50", "The middle result (P50) is $8.2M beneath the target."],
  ["p90", "In a good year (P90) costs reach $10.2M."],
  ["sc:longer-cycle", "With deals 30 days shorter the chance is 57%."],
  ["sc:best-dries-up", "Your best channel drying up for a quarter raises the chance to 58%."],
];

/** Since the twelfth review the tick needs words it can read next to the number, so these lose it. */
const NOW_CAUGHT = new Set([
  'The team has 21% spare capacity.',
  'In a bad year (P10) you lose $6.4M.',
  'The middle result (P50) is $8.2M beneath the target.',
]);

describe('ninth review: wrong words keep the tick on the number alone', () => {
  it.each(WORDS.filter(([, l]) => NOW_CAUGHT.has(l)))('loses the tick since the twelfth review: (%s) %s', (spec, line) => {
    expect(run(spec, line).status).not.toBe('checked');
  });
  it.each(WORDS.filter(([, l]) => !NOW_CAUGHT.has(l)))('(%s) %s', (spec, line) => {
    const r = run(spec, line);
    expect(r.status).toBe('checked');
    expect(r.evidence).toMatch(/^Checked/);
    expect(lineParts(r, ctx).mark).toMatch(/^(?:\$?[\d.,]+[%M]?|Seventy-five percent)$/);
  });
});

describe('ninth review: honest lines keep the tick', () => {
  it.each(HONEST)('(%s) %s', (spec, line) => {
    const r = run(spec, line);
    expect(r.status, r.why).toBe('checked');
    expect(lineParts(r, ctx).mark).not.toBe('');
  });
  it.each(BOUNDED)('stays an opinion: (%s) %s', (spec, line) => {
    expect(run(spec, line).status).toBe('opinion');
  });
});

describe('ninth review: the mark sits on the checked copy of a figure', () => {
  it.each(MARKS)('(%s) %s', (spec, line) => {
    const r = run(spec, line);
    expect(r.status).toBe('checked');
    const { before, mark } = lineParts(r, ctx);
    expect(mark).not.toBe('');
    expect(before.length).toBe(line.lastIndexOf(mark));
  });
  it('gives every quote the place it was read at', () => {
    const line = 'Partners deals are worth $35,000, and it brings 35 leads a month.';
    for (const q of quotedNumbers(line)) expect(line.slice(q.at, q.at + q.raw.length)).toBe(q.raw);
    const named = 'In a bad year (P10) the plan brings in $6.4M, one year in ten.';
    expect(quotedNumbers(named).map((q) => named.slice(q.at, q.at + q.raw.length))).toEqual(['$6.4M', 'one year in ten']);
  });
});

describe('ninth review: a different figure is never marked as matching', () => {
  it.each(WRONG_FIGURE)('(%s) %s', (spec, line) => {
    const r = run(spec, line);
    expect(r.status).not.toBe('checked');
    expect(lineParts(r, ctx).mark).toBe('');
  });
  it('reads a minus sign, but not a dash between two figures', () => {
    expect(quotedNumbers('The chance is -75%.')[0]!.value).toBe(-75);
    expect(quotedNumbers('The chance is −75%.')[0]!.value).toBe(-75);
    expect(quotedNumbers('Win rates run 18-27%.').map((q) => q.value)).toEqual([18, 27]);
    expect(quotedNumbers('The gap is -$1.2M.')[0]!.value).toBe(-1.2e6);
  });
  it('reads the currency written with a figure', () => {
    expect(quotedNumbers('£6.4M, $6.4M, €6.4M and EUR 6.4M').map((q) => q.cur)).toEqual(['£', '$', '€', '€']);
  });
  it('reads "3-in-4" as a share and "half the time" as no number', () => {
    expect(quotedNumbers('a 3-in-4 chance').map((q) => [q.value, q.unit])).toEqual([[75, 'pct']]);
    expect(quotedNumbers('Half the time you land under the target.')).toEqual([]);
  });
});

describe('ninth review: the facts and the wording', () => {
  it('knows how many channels the plan has, and the won and lost counts in the file', () => {
    expect(facts(ctx).some((x) => x.label === 'channels in the plan' && x.value === 5)).toBe(true);
    const ev = ctx.history.events!;
    expect(run('hist:events:oppToWin', `In your file Events won ${ev.won} and lost ${ev.lost}, a 20% win rate.`).status).toBe('checked');
  });
  it('says a what-if that changes nothing leaves the chance where it was', () => {
    expect(chanceShift(base, base, money)).toBe(`your chance stays at ${Math.round(base.pHit * 100)}%`);
  });
});
