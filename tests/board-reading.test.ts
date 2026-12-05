// The number check reads numbers, not meaning. These are the lines a sixth reviewer wrote on 5 December 2026 to
// get a false line badged, and honest lines that must keep the badge. A line loses the badge when the number
// itself is denied, bounded, given as a change or for another period. Other wrong words keep the tick, on the
// number alone, and the page says the words are the AI's.
import { beforeAll, describe, expect, it } from 'vitest';
import type { BoardContext } from '../src/board/context.js';
import { checkedAt, verify, type Check } from '../src/board/evidence.js';
import { quotedNumbers } from '../src/board/numbers.js';
import { sayFor } from '../src/board/fixed.js';
import { guessColumns, readDeals, summarise, defaultTargets } from '../src/csv/history.js';
import { parseCsv } from '../src/csv/read.js';
import { orrinvaleDealsCsv } from '../src/samples/deals.js';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';
import { simulate } from '../src/engine/simulate.js';
import { PRESETS, runEach } from '../src/engine/scenarios.js';
import { sensitivity } from '../src/engine/sensitivity.js';

let ctx: BoardContext;
beforeAll(() => {
  const plan = ORRINVALE_PLAN;
  const base = simulate(plan, {}, { trials: 2000 });
  const rows = parseCsv(orrinvaleDealsCsv());
  const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
  const t = defaultTargets(plan, hs);
  const history = Object.fromEntries(hs.filter((h) => plan.channels.some((c) => c.id === t[h.source])).map((h) => [t[h.source]!, h]));
  ctx = { plan, base, scenarios: runEach(plan, PRESETS, base), swings: sensitivity(plan, base, 600), history };
});
const say = sayFor(ORRINVALE_PLAN);
const status = (text: string, check: Check) => verify({ persona: 'cfo', text, check, ai: true }, ctx, say).status;

/** Lines with {c} for the chance, {p10} for the bad year, {after} for the longer-cycle what-if, {won} for the Events win rate in the file. */
function fill(line: string): string {
  const after = Math.round(ctx.scenarios.find((s) => s.scenario.id === 'longer-cycle')!.result.pHit * 100);
  return line
    .replace(/\{c\}/g, String(Math.round(ctx.base.pHit * 100)))
    .replace(/\{miss\}/g, String(100 - Math.round(ctx.base.pHit * 100)))
    .replace(/\{p10\}/g, say.money(ctx.base.p10))
    .replace(/\{after\}/g, String(after))
    .replace(/\{won\}/g, String(Math.round(ctx.history['events']!.winRate! * 100)));
}
function check(kind: string): Check {
  switch (kind) {
    case 'pHit': return { type: 'result', metric: 'pHit', value: Math.round(ctx.base.pHit * 100) };
    case 'p10': return { type: 'result', metric: 'p10', value: ctx.base.p10 };
    case 'longer': return { type: 'scenario', scenario: 'longer-cycle', value: Math.round(ctx.scenarios.find((s) => s.scenario.id === 'longer-cycle')!.result.pHit * 100) };
    case 'won': return { type: 'history', channel: 'events', input: 'oppToWin', value: Math.round(ctx.history['events']!.winRate! * 100) };
    case 'paid': return { type: 'input', channel: 'paid', input: 'oppToWin', value: 22 };
    default: return { type: 'input', channel: 'events', input: 'daysToClose', value: 95 };
  }
}

const CAUGHT: [string, string][] = [
  ['pHit', 'The chance of hitting the target is hardly {c}%.'],
  ['pHit', 'The chance of hitting the target is anything but {c}%.'],
  ['pHit', 'The chance of hitting the target is greater than {c}%.'],
  ['pHit', 'The chance of hitting the target is far higher than {c}%.'],
  ['pHit', 'The chance of hitting the target is well north of {c}%.'],
  ['pHit', 'The chance of hitting the target falls by {c}%.'],
  ['paid', "Paid search's win rate is 22% lower than last year."],
  ['paid', "Paid search's win rate is down 22%."],
  ['days', 'Events deals close in 95 days fewer than Partners deals.'],
  ['p10', 'In a bad year (P10) you bring in {p10} a month.'],
  ['pHit', 'The chance of hitting the target is {c}% per quarter.'],
  ['pHit', 'Several of your biggest customers are leaving, and the chance of hitting the target is {c}%.'],
  ['pHit', 'Many boards would call a {c}% chance of hitting the target a sure thing, and it is one.'],
];
// Wrong words around a right number: the tick stays, on the number alone.
const WORDS: [string, string][] = [
  ['pHit', '{c}% is the chance of missing the target.'],
  ['pHit', '{c}% is the chance that this plan fails to reach the target.'],
  ['paid', 'Paid search loses 22% of the deals it could win.'],
  ['p10', 'A bad year (P10) costs you {p10}.'],
  ['pHit', 'Without Partners, the chance of hitting the target is {c}%.'],
  ['pHit', 'After a 20% budget cut the chance of hitting the target is still {c}%.'],
  ['pHit', 'The chance of hitting the target is {c}% even if every rep quits.'],
  ['pHit', 'The chance of hitting the target is {c}% in a bad year.'],
  ['pHit', 'The chance of beating the stretch number is {c}%.'],
  ['pHit', 'The chance of hitting the target was {c}% last year and is zero now.'],
  ['pHit', 'Even with two more reps, the chance stays at {c}%.'],
  ['longer', 'With deals 30 days longer, the chance rises to {after}%.'],
  ['longer', 'With deals 30 days longer, the chance is unchanged at {after}%.'],
  ['p10', 'In a bad year (P10) you still bring in {p10}, comfortably above the target.'],
  ['won', 'Events won {won}% of deals in your file, well ahead of the plan.'],
  ['won', 'Your file shows Events winning {won}% of deals, the same as the plan.'],
  ['paid', 'Paid search wins 22% of deals, the lowest win rate of any channel.'],
  ['days', 'Events deals take 95 days to close, quicker than every other channel.'],
  ['pHit', 'In three out of four runs we miss the target, so the chance is {c}%.'],
  ['pHit', "There's a {c}% chance we fall short of the target."],
];
const HONEST: [string, string][] = [
  ['pHit', 'The chance of hitting the target is {c}%.'],
  ['pHit', 'The chance of hitting the target is {c} per cent.'],
  ['pHit', 'The chance of hitting the target is {c}%, so {miss}% of runs miss.'],
  ['pHit', 'Hitting the target is only {c}% likely, which is too thin to commit.'],
  ['pHit', 'The plan gives a {c}% chance of hitting the target, which leans on Events.'],
  ['longer', 'With deals 30 days longer, the chance falls to {after}%.'],
  ['longer', 'If every deal takes 30 days longer, the chance drops to {after}%.'],
  ['p10', 'In a bad year (P10) you bring in {p10}, below the target.'],
  ['won', 'Your file shows Events winning {won}% of deals, behind the plan.'],
  ['won', 'Your file shows a {won}% win rate in Events.'],
  ['paid', 'A 22% win rate in Paid search is hopeful.'],
  ['days', 'Events deals take 95 days to close.'],
];

describe('the number check on lines written to fool it', () => {
  it.each(CAUGHT)('does not badge (%s) %s', (kind, line) => {
    expect(status(fill(line), check(kind))).not.toBe('checked');
  });
  // Since the twelfth review the tick needs words it can read next to the number: "was 75% last year" loses it.
  it.each(WORDS.filter(([, l]) => /last year/.test(l)))('takes the tick away since the twelfth review (%s) %s', (kind, line) => {
    expect(status(fill(line), check(kind))).not.toBe('checked');
  });
  it.each(WORDS.filter(([, l]) => !/last year/.test(l)))('keeps the tick on the number alone (%s) %s', (kind, line) => {
    const text = fill(line);
    expect(status(text, check(kind))).toBe('checked');
    const at = checkedAt(text, check(kind), ctx)!;
    expect(text.slice(at.start, at.end)).toMatch(/^\$?\d[\d.,]*(?:%|M|K| days)?$/);
  });
  it.each(HONEST)('keeps the badge on (%s) %s', (kind, line) => {
    expect(status(fill(line), check(kind))).toBe('checked');
  });
});

describe('shares said in words', () => {
  it('reads "per cent" after digits and "one in four" as a share', () => {
    expect(quotedNumbers('75 per cent').map((q) => [q.value, q.unit])).toEqual([[75, 'pct']]);
    expect(quotedNumbers('one run in four misses').map((q) => [q.value, q.unit])).toEqual([[25, 'pct']]);
    expect(quotedNumbers('three out of four runs').map((q) => [q.value, q.unit])).toEqual([[75, 'pct']]);
    // A count of deals over a number of days is not a share.
    expect(quotedNumbers('close 20 deals in 90 days').map((q) => [q.value, q.unit])).toEqual([[20, 'plain'], [90, 'days']]);
  });
  it('keeps the badge on a line that gives the chance as one in four', () => {
    const c = Math.round(ctx.base.pHit * 100);
    if (Math.abs(c - 75) <= 1) {
      expect(status(`The chance of hitting the target is ${c}%, so one run in four misses.`, check('pHit'))).toBe('checked');
      expect(status(`Three in four runs hit the target: the chance is ${c}%.`, check('pHit'))).toBe('checked');
    }
  });
});
