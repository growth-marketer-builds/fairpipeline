// Kinds of line found by a frozen set written in a session that never saw the rules (5 December 2026), checked here
// with fresh wordings rather than the set's own lines: a figure said of someone else (a rival, the industry, the
// market) or in a currency named earlier in the sentence is not the plan's figure; a channel's singular ("Partner
// deals") names that channel; and "one year in ten brings in $10.2M or more" is the P90.
import { describe, expect, it } from 'vitest';
import { type BoardContext } from '../src/board/context.js';
import { verify, type Check, type Verified } from '../src/board/evidence.js';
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

type Metric = 'pHit' | 'p10' | 'p50' | 'p90' | 'mean' | 'wins' | 'spend' | 'overCapacity';

/** A check written short: "pHit", "p10=6450000", "sc:budget-cut", "hist:events:oppToWin", "in:paid:leads:320". */
function check(spec: string): Check {
  const [k, over] = spec.split('=');
  const v = over === undefined ? undefined : Number(over);
  const p = k!.split(':');
  if (p[0] === 'drv') return { type: 'driver', channel: p[1]!, input: p[2] as 'leads' | 'dealSize' };
  if (p[0] === 'sc') return { type: 'scenario', scenario: p[1]!, value: v ?? Math.round(ctx.scenarios.find((s) => s.scenario.id === p[1])!.result.pHit * 100) };
  if (p[0] === 'hist')
    return { type: 'history', channel: p[1]!, input: p[2] as 'oppToWin' | 'daysToClose', value: p[3] ? Number(p[3]) : Math.round(ctx.history[p[1]!]!.winRate! * 100) };
  if (p[0] === 'in') return { type: 'input', channel: p[1]!, input: p[2] as 'leads', value: Number(p[3]) };
  const metric = (p[0] === 'cap' ? 'overCapacity' : p[0]) as Metric;
  const raw = base[metric];
  return { type: 'result', metric, value: v ?? (metric === 'pHit' || metric === 'overCapacity' ? Math.round(raw * 100) : raw) };
}
const run = (spec: string, text: string): Verified => verify({ persona: 'cfo', text, check: check(spec), ai: true }, ctx, say);

const ticked: [string, string][] = [
  ['pHit', 'The odds of hitting the target are 75%.'],
  ['p50', 'In dollars, the middle year is $8.2M.'],
  ['p50', 'The median year is $8.2M.'],
  ['p90', 'One year in ten brings in $10.2M or more.'],
  ['in:partners:dealSize:35000', 'Partner deal size is $35,000.'],
  ['in:events:dealSize:32000', 'Our Events deal size in the plan is $32,000.'],
  ['spend', 'Our combined channel spend is $1.37M.'],
];
const notTicked: [string, string][] = [
  ['pHit', 'The industry odds of hitting the target are 75%.'],
  ['pHit', "Our closest competitor's chance of hitting target is 75%."],
  ['hist:events:oppToWin', "The market's win rate at events is 20%."],
  ['p50', 'In euros, the middle year is $8.2M.'],
  ['p50', 'Measured in sterling, the median comes to 8.2M.'],
  // Added after the final review: a rival as the sentence's subject, after "at", or named with "a competitor" beside it.
  ['pHit', 'A rival cut prices and still had a 75% chance of hitting the target.'],
  ['spend', 'Total spend at our competitor came to $1.37M.'],
  ['pHit', 'Merrowfield, a competitor, has a 75% chance of hitting the target.'],
];

describe('frozen-set kinds', () => {
  it.each(ticked)('%s ticks: %s', (spec, text) => expect(run(spec, text).status).toBe('checked'));
  it.each(notTicked)('%s does not tick: %s', (spec, text) => expect(run(spec, text).status).not.toBe('checked'));
  it('says a rival line is about the rival', () => {
    expect(run('pHit', 'Merrowfield, a competitor, has a 75% chance of hitting the target.').why).toBe(
      'The line gives 75% for Merrowfield, and the check is of your plan.',
    );
  });
});
