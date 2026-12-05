// Lines a tenth reviewer wrote by hand on 5 December 2026 against the Orrinvale example at 4,000 runs, and the same
// ideas in other words written after that review. The review found honest lines greyed by period, per-person and
// channel rules that read past the number, the mark on another copy of a figure, and figures that are not the plan's
// (a sign or currency in words, a noun after the number, a near miss) marked as matching. These prove these lines,
// not every way of saying them.
import { describe, expect, it } from 'vitest';
import { type BoardContext } from '../src/board/context.js';
import { verify, type Check, type Verified } from '../src/board/evidence.js';
import { lineParts } from '../src/board/display.js';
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

/** Honest lines: each keeps the tick, with the mark on the checked number. */
const HONEST: [string, string][] = [
  ["cap", "The team runs past its capacity in about one month in five."],
  ["pHit", "The board should not read 75% as safe: it is the chance of hitting the target."],
  ["sc:budget-cut", "After a 20% budget cut the chance winds up 62%."],
  ["wins", "All told that adds up to 323 won deals."],
  ["spend", "Spend over the year sums up to $1.37M."],
  ["wins", "With spend of $114K a month the plan wins 323 deals."],
  ["pHit", "The chance of hitting the target is 75% on a monthly spend of $114K."],
  ["wins", "The plan wins 323 deals on a monthly budget of $114K."],
  ["wins", "The plan leans on Events yet wins 323 deals."],
  ["cap", "At 11 a month per rep capacity breaks in 21% of months."],
  ["in:paid:oppToWin:22", "Paid search wins 22% more or less, in plan and file alike."],
  ["pHit", "Most of the 4,000 runs hit the target: 75% of them."],
  ["pHit", "Roughly 75% of simulated years end past $7.2M."],
  ["p10", "The 10th percentile result (P10) is $6.4M."],
  ["pHit", "Three times out of four this plan gets there."],
  ["p10", "In a bad year (P10) you bring in $6.4MM."],
  ["cap", "One month in five the team is swamped."],
  ["wins", "The plan lands 323 new logos in the year."],
  ["spend", "The plan burns through $1.37M in the period."],
  ["sc:budget-cut", "With the budget cut 62% of runs still hit the target."],
  ["in:events:dealSize:32000", "Events deals are worth 32,000 dollars."],
  ["p90", "The range runs $6.4M - $10.2M (P10 to P90)."],
  ["in:partners:dealSize:35000", "Partners brings 35 leads a month worth $35,000 apiece."],
  ["in:content:daysToClose:60", "Events brings 60 leads at the low end, and Content closes in 60."],
  ["hist:outbound:oppToWin:15", "Outbound wins 16% in the plan and 15% in your file."],
  ["hist:content:oppToWin:26", "Content wins 25% in the plan and 26% in your file."],
  ["sc:best-dries-up", "Losing the best channel for a quarter gives a 58% chance."],
  ["sc:best-dries-up", "If the best channel is dark for a quarter you have a 58% chance of hitting the target."],
  ["cap", "About one month in five the reps have more opportunities than they can work."],
  ["cap", "In 1 month in 5 the team is over capacity."],
  ["in:partners:dealSize:35000", "Each Partners win is worth $35,000."],
  ["in:partners:dealSize:35000", "A Partners customer pays $35,000 on average."],
  ["wins", "The plan brings in 323 new customers."],
  ["pHit", "Run the plan 4,000 times and it reaches the target in 75% of them."],
  ["pHit", "Your odds of making the $7.2M target sit at 75%."],
  ["pHit", "Three runs out of four clear the target."],
  ["pHit", "There is a 75% likelihood you reach the target this year."],
  ["pHit", "Call it a 75% chance of hitting the target, which is decent but not safe."],
  ["pHit", "The probability of hitting the target is 75 percent."],
  ["pHit", "You reach the goal in roughly three years out of four."],
  ["pHit", "At 75%, the chance of hitting the target leaves one year in four short."],
  ["pHit", "The plan gives you a 74.9% chance of hitting the target."],
  ["pHit", "Hitting $7.2M is a 75% bet."],
  ["pHit", "The chance of hitting the target is 75%, so a miss is a one-in-four event."],
  ["pHit", "Seventy-five percent of runs reach the target."],
  ["pHit", "The odds are 75% that you land at or above target."],
  ["pHit", "I read the plan as a 75% shot at the target."],
  ["pHit", "Is a 75% chance of hitting the target enough for this board?"],
  ["p10", "The bad year (P10) comes in at $6.4M."],
  ["p10", "Your downside case, the P10, is $6.4M."],
  ["p10", "In the worst tenth of years bookings fall to $6.4M or below."],
  ["p10", "A bad year (P10) means $6.4M, about $0.8M short of the target."],
  ["p10", "P10 is $6.4 million."],
  ["p10", "The low end of the range (P10) is $6,400,000."],
  ["p50", "Your median year books $8.2M."],
  ["p50", "The typical outcome, P50, is $8.2M against a $7.2M target."],
  ["p50", "The middle of the range is about $8.2M."],
  ["p50", "P50 lands at $8.2M, roughly $1M over the target."],
  ["p90", "The good year (P90) reaches $10.2M."],
  ["p90", "Your upside case, P90, is $10.2M."],
  ["p90", "A good year (P90) books $10.17M."],
  ["mean", "On average the plan books $8.23M."],
  ["mean", "The mean result is $8.2M."],
  ["mean", "Expect about $8.2M on average."],
  ["wins", "The plan wins 323 deals over the twelve months."],
  ["wins", "You close about 323 deals in the year."],
  ["wins", "Across the year the plan signs 323 new deals."],
  ["wins", "323 won deals is what the plan expects."],
  ["spend", "Total spend across the year is $1.37M."],
  ["spend", "You spend $1.37M over the twelve months."],
  ["spend", "The plan's budget comes to $1.37M for the period."],
  ["spend", "Spend for the period is $1,368,000."],
  ["cap", "In 21% of months the team has more opportunities than it can work."],
  ["cap", "Reps are over capacity in 21% of months."],
  ["sc:budget-cut", "Trim the budget by 20% and the chance falls to 62%."],
  ["sc:budget-cut", "With a 20% budget cut your chance of hitting the target is 62%."],
  ["sc:best-dries-up", "Lose your best channel for a quarter and the odds drop to 58%."],
  ["sc:two-reps", "Two extra reps do not change the picture: the chance stays 75%."],
  ["sc:longer-cycle", "If deals take 30 days longer to close, the chance is 57%."],
  ["sc:smaller-deals", "Deals 15% smaller make the target a coin toss at 50%."],
  ["sc:smaller-deals", "With deal size down 15% the chance of hitting the target is 50%."],
  ["sc:price-up", "A 10% price rise leaves the chance at 73%."],
  ["sc:price-up", "Raise prices 10% and the chance is 73%, two points lower."],
  ["hist:events:oppToWin:20", "Your file shows Events winning 20% of closed deals, while the plan assumes 28%."],
  ["hist:events:oppToWin:20", "In your CRM file Events won 27 of 137 closed deals, about 20%."],
  ["hist:paid:oppToWin:22", "Paid search won 22% in your file, the same as the plan."],
  ["hist:outbound:oppToWin:15", "Outbound's win rate in your file is 15%."],
  ["hist:partners:oppToWin:32", "Partners wins 32% of closed deals in your file."],
  ["hist:content:oppToWin:26", "Content won 26% of its closed deals in your history."],
  ["hist:partners:daysToClose:115", "Partners deals took 115 days to close in your file, not the 80 days in the plan."],
  ["hist:events:daysToClose:95", "Your history has Events deals closing in 95 days."],
  ["hist:events:dealSize:32000", "In your file the middle Events deal is $32,000."],
  ["in:paid:leads:320", "Paid search is planned at 320 leads a month."],
  ["in:events:leads:90", "The plan has Events bringing 90 leads each month."],
  ["in:partners:leads:35", "Partners is down for 35 leads a month."],
  ["in:outbound:leadToOpp:9", "Outbound turns 9% of leads into opportunities in the plan."],
  ["in:events:oppToWin:28", "The plan assumes Events wins 28% of its opportunities."],
  ["in:paid:dealSize:18000", "Paid search deals are planned at $18,000."],
  ["in:events:dealSize:32000", "Events deals are worth $32,000 in the plan."],
  ["in:events:daysToClose:95", "The plan gives Events 95 days to close a deal."],
  ["in:events:daysToClose:140", "Events can take as long as 140 days to close in the plan."],
  ["in:content:daysToClose:60", "Content deals close in 60 days in the plan."],
  ["in:paid:dealSize:18000", "Paid search deals average $18,000 apiece."],
  ["in:content:leadToOpp:7", "Content leads become opportunities 7% of the time."],
  ["in:outbound:oppToWin:12", "Outbound's win rate runs from 12% to 20% in the plan."],
  ["in:content:leads:180", "Content brings 180 leads a month in the plan."],
  ["in:partners:leadToOpp:38", "Partners converts 38% of leads to opportunities."],
  ["in:partners:oppToWin:32", "Partners wins 32% of opportunities in the plan."],
  ["pHit", "The chance of hitting the target is 75% or so."],
  ["in:events:daysToClose:95", "Events deals close in 95 days or so."],
  ["pHit", "Even with Outbound weak the chance of hitting the target is 75%."],
  ["hist:events:oppToWin:20", "Events lost 80% of its closed deals in your file, so it won 20%."],
  ["sc:longer-cycle", "Stretch the cycle by 30 days and you are down to 57%."],
  ["sc:smaller-deals", "Shrink deals 15% and the chance is cut to 50%."],
  ["hist:partners:daysToClose:115", "Partners deals in your file ran 115 days, up 35 days on the plan."],
  ["in:events:oppToWin:28", "The plan has Events win rate up at 28%, well above what your file shows."],
  ["in:outbound:leadToOpp:9", "Outbound converts 9% of its leads into opportunities."],
  ["in:paid:oppToWin:22", "Of the opportunities Paid search opens, it wins 22%."],
  ["mean", "The average outcome is $8.23M per year of the plan."],
  ["wins", "That is 323 wins from 11 reps."],
  ["wins", "Eleven reps close 323 deals between them."],
  ["pHit", "By my reading the chance of hitting the target is 75%."],
  ["sc:price-up", "Put prices up 10% and the chance is 73%."],
  ["hist:events:oppToWin:20", "Events won only 20% in your file, down 8 points on the plan."],
  ["sc:budget-cut", "Take 20% out of the budget and the chance is down 13 points, to 62%."],
  ["in:events:leads:90", "Events brings 90 leads a month or thereabouts."],
  ["pHit", "The chance of hitting the target is at 75% today."],
  ["p90", "The range runs $6.4M-$10.2M (P10 to P90)."],
  ["in:events:daysToClose:95", "Events takes 60-140 days to close, 95 most likely."],
  ["in:events:oppToWin:28", "Events' win rate is 22-34% in the plan, with 28% the likely value."],
  ["pHit", "The chance of hitting the target is 75% (3 in 4)."],
  ["pHit", "The chance moves 75% -> 62% after a 20% budget cut."],
  ["sc:budget-cut", "Chance after a 20% budget cut: 75% - 13 points = 62%."],
  ["in:outbound:oppToWin:20", "Content's low win rate is 20%; Outbound's high win rate is 20%."],
  ["in:events:leadToOpp:32", "Events deals run $32,000 and Events turns 32% of leads into opportunities at the high end."],
  ["in:paid:oppToWin:18", "Paid search deals are worth $18,000 and its low win rate is 18%."],
  ["in:events:leads:60", "Events needs 60 days at the low end to close and brings 60 leads a month at worst."],
  ["in:content:daysToClose:90", "Events brings 90 leads a month while Outbound takes 90 days and Content at its slowest takes 90 days."],
  ["pHit", "Of 4,000 runs, 75% hit the target; 75% is also the chance after hiring two reps."],
  ["sc:price-up", "A 10% price rise that loses 10% of wins leaves the chance at 73%."],
  ["in:outbound:oppToWin:16", "Outbound wins 16% in the plan and 15% in your file."],
  ["in:events:oppToWin:28", "Events wins 28% in the plan against 20% in your file."],
  ["p50", "P50 is $8.15M and the average is $8.23M."],
  ["mean", "P50 is $8.15M and the average is $8.23M."],
  ["in:paid:daysToClose:70", "Paid search closes in 70 days, Events in 95 and Partners in 80."],
  ["in:partners:daysToClose:80", "Paid search closes in 70 days, Events in 95 and Partners in 80."],
  ["in:events:daysToClose:95", "Paid search closes in 70 days, Events in 95 and Partners in 80."],
  ["pHit", "Chance of hitting the target (75%) is the headline."],
  ["in:content:oppToWin:25", "Events turns 25% of leads into opportunities and Content wins 25% of its opportunities."],
  ["in:events:leadToOpp:25", "Events turns 25% of leads into opportunities and Content wins 25% of its opportunities."],
  ["in:partners:oppToWin:25", "Partners' low win rate is 25%, the same 25% that Content wins when things go to plan."],
  ["in:outbound:daysToClose:90", "Events brings 90 leads a month. Outbound takes 90 days to close."],
  ["in:events:leads:90", "Outbound takes 90 days to close. Events brings 90 leads a month."],
  ["in:outbound:dealSize:22000", "Events wins 22% at the low end and Outbound deals are worth $22,000."],
  ["hist:outbound:oppToWin:15", "Outbound won 15% in your file, a point under the 16% in the plan."],
  ["in:content:oppToWin:25", "Content wins 25% in the plan and 26% in your file."],
  ["sc:best-dries-up", "When your best channel dries up for a quarter, the chance is 58%."],
  ["sc:best-dries-up", "The chance is 58% if your best channel dries up for a quarter."],
  ["in:partners:dealSize:35000", "Partners contracts average $35,000."],
  ["wins", "The plan closes 323 deals, 81 of them from Events."],
  ["p10", "Nine years in ten you do better than this, but the bad year (P10) is $6.4M."],
  ["pHit", "Three years in four you hit the target, and in the fourth you miss."],
  ["in:events:leads:90", "Events is planned at 90 leads a month, 60 if things go badly and 130 if they go well."],
  ["in:paid:daysToClose:70", "Paid search deals close in 70 days, ten weeks."],
  ["mean", "The average of the 4,000 runs is $8.23M."],
  ["hist:events:oppToWin:20", "Events won 20% in your file. The plan says 28%."],
  ["sc:longer-cycle", "Add 30 days to the sales cycle and the chance is 57%, down 18 points."],
  ["sc:smaller-deals", "Deal size down 15% takes the chance from 75% to 50%."],
  ["pHit", "Today the chance of hitting the target is 75%; with a 20% budget cut it is 62%."],
  ["pHit", "Three runs in four reach the target, so the chance is 75%."],
  ["p10", "In a bad year (P10) the plan brings in $6.40M."],
  ["spend", "You spend $1,368,000 across the period."],
  ["spend", "All in, the spend adds up to $1.37M."],
  ["wins", "In total the plan signs 323 new logos."],
  ["cap", "Roughly one month in five the reps are overloaded."],
  ["sc:budget-cut", "After the budget cut the chance comes out at 62%."],
  ["in:events:dealSize:32000", "An Events deal is worth about $32,000."],
  ["in:partners:daysToClose:80", "Partners closes in 80 days in the plan."],
  ["pHit", "Do not take 75% as a sure thing: it is the chance of hitting the target."],
  ["p90", "The range is $6.4M \u2013 $10.2M from P10 to P90."],
  ["p90", "The range is $6.4M to $10.2M, P10 to P90."],
  ["mean", "The average of the runs is $8.23 million."],
  ["wins", "The plan should win 323 deals, give or take."],
  ["in:paid:oppToWin:22", "Paid search wins 22% of its opportunities, give or take."],
  ["pHit", "With $114K of spend a month the chance of hitting the target is 75%."],
  ["wins", "Each month the plan spends about $114K, and over the year it wins 323 deals."],
];

/** Honest lines about the inputs that move the odds most: they keep the tick and carry no mark. */
const DRIVERS: [string, string][] = [
  ["drv:events:leads", "Events leads move your odds more than anything else."],
  ["drv:partners:leads", "Partners leads are the second biggest swing in the plan."],
  ["drv:events:dealSize", "Deal size in Events is among the three inputs that move the odds most."],
  ["drv:events:leads", "Leads per month in Events swing the chance from 63% to 87%."],
];

/** One figure twice: the mark goes on the copy the check is about, which here is the second. */
const MARKS: [string, string][] = [
  ["sc:two-reps", "The chance is 75% today and still 75% with two more reps hired."],
  ["in:outbound:leadToOpp:12", "Outbound's low win rate is 12% and its high lead to opportunity rate is 12%."],
  ["hist:events:oppToWin:20", "Events low lead to opportunity rate is 20% in the plan, and in your file Events won 20% of closed deals."],
  ["hist:paid:oppToWin:22", "The plan has Paid search winning 22%, and your file agrees at 22%."],
  ["p50", "The average is $8.2M and the P50 is $8.2M."],
  ["in:events:oppToWin:22", "Paid search wins 22% and so does Events at its low end, at 22%."],
];

/** A figure that is not the plan's, or the plan's figure quoted as another kind of figure: never marked as matching. */
const NOT_MATCHING: [string, string][] = [
  ["pHit", "The chance of hitting the target is minus 75%."],
  ["pHit", "The chance of hitting the target is negative 75%."],
  ["p10", "In a bad year (P10) you bring in ($6.4M)."],
  ["p10", "In a bad year (P10) you bring in minus $6.4M."],
  ["p10", "In a bad year (P10) you bring in ¥6.4M."],
  ["p10", "In a bad year (P10) you bring in 6.4M euros."],
  ["p10", "In a bad year (P10) you bring in CHF 6.4M."],
  ["p10", "In a bad year (P10) you bring in C$6.4M."],
  ["p50", "The middle result (P50) is 8.2M GBP."],
  ["p90", "A good year (P90) reaches 10.2 million pounds."],
  ["spend", "You spend 1.37M yen over the period."],
  ["in:partners:dealSize:35000", "Partners deals are worth 35K euros."],
  ["in:events:daysToClose:95", "Events takes on 95 leads a month."],
  ["in:outbound:daysToClose:90", "Outbound takes 90 calls to close a deal."],
  ["in:partners:daysToClose:80", "Partners brings 80 leads a month and closes in 35 days."],
  ["p10", "In a bad year (P10) you bring in 6.4M qualified sales leads."],
  ["p10", "In a bad year (P10) you bring in 6.4M units."],
  ["p10", "In a bad year (P10) you bring in 6.4M visitors."],
  ["pHit", "The chance of hitting the target is 75.4%."],
  ["pHit", "The chance of hitting the target is 74.5%."],
  ["p10", "In a bad year (P10) you bring in $6.43M."],
  ["p10", "In a bad year (P10) you bring in $6.37M."],
  ["p50", "The middle result (P50) is $8.19M."],
  ["p90", "A good year (P90) reaches $10.22M."],
  ["spend", "You spend $1.375M over the period."],
  ["wins", "The plan wins 324 deals."],
  ["in:paid:leads:320", "Paid search brings 321 leads a month."],
  ["in:paid:dealSize:18000", "Paid search deals are worth $18,100."],
  ["in:paid:dealSize:18000", "Paid search deals are worth $17,900."],
  ["in:paid:oppToWin:22", "Paid search's win rate is 22.4%."],
  ["sc:budget-cut", "A 20% budget cut takes the chance to 62.3%."],
  ["sc:longer-cycle", "A sales cycle 30 days longer takes the chance to 57.5%."],
  ["p10", "In a bad year (P10) you bring in -$6.4M."],
  ["wins", "The plan wins -323 deals."],
  ["in:events:daysToClose:95", "Events deals close in -95 days."],
  ["sc:budget-cut", "A 20% budget cut takes the chance to -62%."],
  ["hist:events:oppToWin:20", "Your file shows Events winning -20% of its deals."],
  ["mean", "The average result is £8.23M."],
  ["in:paid:dealSize:18000", "Paid search deals are worth ₹18,000."],
  ["in:events:dealSize:32000", "Events deals are worth EUR 32,000."],
  ["in:events:daysToClose:95", "Events deals close in 95 hours."],
  ["in:events:daysToClose:95", "Events deals take 95 months to close."],
  ["in:events:daysToClose:95", "Events deals take 95 weeks to close."],
  ["in:paid:leads:320", "Paid search brings 320 opportunities a month."],
  ["in:paid:leads:320", "Paid search brings 320K leads a month."],
  ["in:paid:leads:320", "Paid search brings $320 of leads a month."],
  ["wins", "The plan wins 323 days of deals."],
  ["wins", "The plan wins $323 of deals."],
  ["wins", "The plan wins 323% of its deals."],
  ["pHit", "The chance of hitting the target is 75 basis points."],
  ["pHit", "The chance of hitting the target is 0.75%."],
  ["pHit", "The chance of hitting the target is 75 days."],
  ["pHit", "The chance of hitting the target is $75."],
  ["pHit", "The chance of hitting the target is 75x."],
  ["cap", "The team is over capacity for 21 months."],
  ["cap", "The team is over capacity by 21 points."],
  ["in:paid:oppToWin:22", "Paid search wins 22 deals a month."],
  ["in:paid:dealSize:18000", "Paid search deals are worth $18,000K."],
  ["in:paid:dealSize:18000", "Paid search deals are worth 18,000 leads."],
  ["p10", "In a bad year (P10) you bring in 6.4M deals."],
  ["p10", "In a bad year (P10) you bring in 6.4M new customers."],
  ["pHit", "The chance of hitting the target is 74.2%."],
  ["wins", "The plan wins 322 deals."],
  ["in:paid:leads:320", "Paid search brings 318 leads a month."],
  ["in:paid:oppToWin:22", "Paid search's win rate is 23%."],
  ["hist:partners:daysToClose:115", "Partners deals took 116 days in your file."],
  ["hist:partners:daysToClose:115", "Partners deals took 113 days in your file."],
  ["sc:budget-cut", "A 20% budget cut takes the chance to 62.6%."],
  ["in:events:daysToClose:95", "Events deals take 96 days to close."],
  ["in:events:leads:90", "Events brings 91 leads a month."],
  ["p50", "The middle result (P50) is $8.2M below last year's."],
  ["wins", "The plan wins 323 deals a month."],
  ["wins", "The plan wins 323 deals before the first quarter is out."],
  ["spend", "Spend is $1.37M over budget."],
  ["sc:budget-cut", "A 20% budget cut and the chance falls 62%."],
  ["sc:budget-cut", "A 62% budget cut leaves the chance at 20%."],
  ["sc:longer-cycle", "A sales cycle 30 days longer sheds 57% of your chance."],
  ["sc:smaller-deals", "With deals 15% smaller the chance drops 50%."],
  ["hist:partners:daysToClose:115", "Partners deals took an extra 115 days in your file."],
  ["hist:partners:daysToClose:115", "Your file shows Partners closing deals 115 days early."],
  ["in:paid:leads:320", "Paid search brings 320 leads across the whole year."],
  ["in:paid:dealSize:18000", "Paid search deals are worth $18,000 over a whole year."],
  ["pHit", "The chance of hitting the target is minus seventy-five percent."],
  ["p10", "In a bad year (P10) you bring in USD -6.4M."],
  ["p10", "In a bad year (P10) you bring in 6.4 million euros."],
  ["p10", "In a bad year (P10) you bring in A$6.4M."],
  ["p10", "In a bad year (P10) you bring in 6.4M Swiss francs."],
  ["p10", "In a bad year (P10) you bring in ₹6.4M."],
  ["p50", "The middle result (P50) is $8.21M."],
  ["mean", "The average result is $8.26M."],
  ["wins", "The plan wins 325 deals."],
  ["in:paid:leads:320", "Paid search brings 322 leads a month."],
  ["in:events:daysToClose:95", "Events deals take 97 days to close."],
  ["pHit", "The chance of hitting the target is 75.6%."],
  ["in:events:daysToClose:95", "Events needs 95 meetings to close a deal."],
  ["wins", "The plan wins 323 deals each quarter."],
  ["wins", "The plan wins 323 new customers a month."],
  ["spend", "Spend is $1.37M above budget."],
  ["p10", "The bad year (P10) is $6.4M worse than last year."],
  ["sc:budget-cut", "A 20% budget cut and the chance slips 62%."],
  ["hist:partners:daysToClose:115", "Partners deals took another 115 days in your file."],
  ["hist:partners:daysToClose:115", "Your file has Partners closing deals 115 days late."],
  ["in:paid:dealSize:18000", "Paid search deals bring $18,000 a year."],
  ["in:paid:leads:320", "Paid search brings 320 leads over the whole year."],
];

describe('tenth review: honest lines keep the tick', () => {
  it.each(HONEST)('(%s) %s', (spec, line) => {
    const r = run(spec, line);
    expect(r.status, r.why).toBe('checked');
    expect(lineParts(r, ctx).mark).not.toBe('');
  });
  it.each(DRIVERS)('(%s) %s', (spec, line) => {
    expect(run(spec, line).status).toBe('checked');
  });
});

describe('tenth review: the mark sits on the checked copy of a figure', () => {
  it.each(MARKS)('(%s) %s', (spec, line) => {
    const r = run(spec, line);
    expect(r.status).toBe('checked');
    const { before, mark } = lineParts(r, ctx);
    expect(before.length).toBe(line.lastIndexOf(mark));
  });
});

describe('tenth review: a different figure is never marked as matching', () => {
  it.each(NOT_MATCHING)('(%s) %s', (spec, line) => {
    const r = run(spec, line);
    expect(r.status).not.toBe('checked');
    expect(lineParts(r, ctx).mark).toBe('');
  });
});

describe('tenth review: reading the number', () => {
  it('reads "minus", "negative" and money in brackets as a sign', () => {
    expect(quotedNumbers('It is minus 75%.')[0]!.value).toBe(-75);
    expect(quotedNumbers('It is negative 75%.')[0]!.value).toBe(-75);
    expect(quotedNumbers('It brings in ($6.4M).')[0]!.value).toBe(-6.4e6);
    expect(quotedNumbers('Spend ($1.37M) is fixed.')[0]!.value).toBe(1.37e6);
    expect(quotedNumbers('It is minus seventy-five percent.')[0]!.value).toBe(-75);
  });
  it('reads a dash between two figures as a range, with or without spaces', () => {
    expect(quotedNumbers('The range runs $6.4M - $10.2M.').map((q) => q.value)).toEqual([6.4e6, 10.2e6]);
    expect(quotedNumbers('Win rates run 18 - 27%.').map((q) => q.value)).toEqual([18, 27]);
    expect(quotedNumbers('You bring in -$6.4M.')[0]!.value).toBe(-6.4e6);
  });
  it('reads a currency written before or after the figure', () => {
    const cur = (t: string) => quotedNumbers(t)[0]!.cur;
    const forms = ['¥6.4M', 'CHF 6.4M', 'C$6.4M', '₹18,000', '6.4M euros', '8.2M GBP', '10.2 million pounds', '1.37M yen', '6.4M Swiss francs'];
    expect(forms.map(cur)).toEqual(['¥', 'CHF', 'C$', '₹', '€', '£', '£', '¥', 'CHF']);
    expect(quotedNumbers('Deals are worth 32,000 dollars.')[0]).toMatchObject({ value: 32000, unit: 'money', cur: '$' });
    expect(quotedNumbers('You bring in $6.4MM.')[0]).toMatchObject({ value: 6.4e6, unit: 'money' });
  });
  it('reads "one month in five" as a share and "the 10th percentile" as a name', () => {
    expect(quotedNumbers('One month in five the team is swamped.').map((q) => q.value)).toEqual([20]);
    expect(quotedNumbers('The 10th percentile result (P10) is $6.4M.').map((q) => q.raw)).toEqual(['$6.4M']);
  });
});
