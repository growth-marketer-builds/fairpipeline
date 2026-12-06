// The maths against answers worked out by hand. Seeds are fixed, so every run is repeatable.
import { describe, expect, it } from 'vitest';
import { addMonths, bestChannel, lagMonths, simulate, stack } from '../src/engine/simulate.js';
import { mulberry32, poissonInv, quantile, triangular, triangularMean } from '../src/engine/random.js';
import { PRESETS, customScenario, runEach, runStacked, worstTwo } from '../src/engine/scenarios.js';
import { sensitivity } from '../src/engine/sensitivity.js';
import { blankPlan, planProblems, readPlan, tidyRange } from '../src/engine/plan.js';
import { chanceShift, matters, money, paybackMonths, monthName, oddsChange, pct, rate } from '../src/engine/format.js';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';
import type { Plan } from '../src/engine/types.js';

const fixed = (v: number) => ({ low: v, likely: v, high: v });
/** 100 leads x 20% x 25% = 5 wins a month at $10,000: $50,000 a month. */
const one = (over: Partial<Plan> = {}): Plan => ({
  version: 1,
  name: 'One',
  currency: 'USD',
  startMonth: '2027-01',
  months: 12,
  target: 560000,
  alreadyRunning: false,
  team: { reps: 0, oppsPerRep: 0, rampMonths: 0 },
  channels: [{ id: 'a', name: 'Paid search', kind: 'paid-search', on: true, paid: true, spend: fixed(10000), leads: fixed(100), leadToOpp: fixed(0.2), oppToWin: fixed(0.25), dealSize: fixed(10000), daysToClose: fixed(30) }],
  ...over,
});
const flat = { noise: false, trials: 50 };

describe('random numbers', () => {
  it('repeat for the same seed and differ for another', () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    const c = mulberry32(2);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect(c()).not.toBe(xs[0]);
    for (const x of xs) expect(x).toBeGreaterThanOrEqual(0);
  });

  it('triangular hits its edges and its likely value at the right points', () => {
    expect(triangular(0, 10, 20, 40)).toBe(10);
    expect(triangular(1, 10, 20, 40)).toBe(40);
    // The likely value sits at u = (20 - 10) / (40 - 10) = 1/3.
    expect(triangular(1 / 3, 10, 20, 40)).toBeCloseTo(20, 10);
    expect(triangular(0.5, 5, 5, 5)).toBe(5);
    expect(triangularMean(10, 20, 40)).toBeCloseTo(70 / 3, 10);
  });

  it('triangular samples average (low + likely + high) / 3', () => {
    const rng = mulberry32(9);
    let s = 0;
    for (let i = 0; i < 200000; i++) s += triangular(rng(), 100, 200, 600);
    expect(s / 200000).toBeCloseTo(300, 0);
  });

  it('Poisson counts by hand: at mean 2, P(0) = e^-2 = 0.1353', () => {
    expect(poissonInv(0.13, 2)).toBe(0);
    expect(poissonInv(0.14, 2)).toBe(1);
    // P(0) + P(1) = 3e^-2 = 0.406
    expect(poissonInv(0.40, 2)).toBe(1);
    expect(poissonInv(0.41, 2)).toBe(2);
    expect(poissonInv(0.5, 0)).toBe(0);
    const rng = mulberry32(3);
    let s = 0;
    for (let i = 0; i < 100000; i++) s += poissonInv(rng(), 7.5);
    expect(s / 100000).toBeCloseTo(7.5, 1);
    let big = 0;
    for (let i = 0; i < 50000; i++) big += poissonInv(rng(), 120);
    expect(big / 50000).toBeCloseTo(120, 0);
  });

  it('quantiles read between neighbours', () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([10, 20], 0.1)).toBe(11);
    expect(quantile([], 0.5)).toBe(0);
  });
});

describe('months and lags', () => {
  it('turn days into months the documented way', () => {
    expect(lagMonths(0)).toBe(0);
    expect(lagMonths(14)).toBe(0);
    expect(lagMonths(16)).toBe(1);
    expect(lagMonths(30)).toBe(1);
    expect(lagMonths(60)).toBe(2);
    expect(lagMonths(95)).toBe(3);
    expect(addMonths('2027-11', 3)).toBe('2028-02');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });
});

describe('the flow of one channel, worked by hand', () => {
  it('from a standing start, 11 of 12 months of deals land: $550,000', () => {
    const r = simulate(one(), {}, flat);
    expect(r.mean).toBeCloseTo(550000, 6);
    expect(r.monthly[0]!.mean).toBe(0);
    expect(r.monthly[1]!.mean).toBeCloseTo(50000, 6);
    expect(r.pHit).toBe(0);
    expect(r.wins).toBeCloseTo(55, 6);
    expect(r.spend).toBeCloseTo(120000, 6);
  });

  it('already running, deals from December land in January: $600,000', () => {
    const r = simulate(one({ alreadyRunning: true }), {}, flat);
    expect(r.mean).toBeCloseTo(600000, 6);
    expect(r.pHit).toBe(1);
  });

  it('a 30-day longer cycle leaves January empty, even for deals in progress', () => {
    const r = simulate(one({ alreadyRunning: true }), { cycleDays: 30 }, flat);
    expect(r.monthly[0]!.mean).toBe(0);
    expect(r.mean).toBeCloseTo(550000, 6);
  });

  it('a budget cut cuts leads on a paid channel but not on an unpaid one', () => {
    // Leads follow spend with diminishing returns: 20% less spend keeps 0.8^0.7, about 86% of the leads.
    expect(simulate(one(), { spendPct: -0.2 }, flat).mean).toBeCloseTo(550000 * 0.8 ** 0.7, 6);
    // The what-if's own words give the same fall the runs use.
    const cut = PRESETS.find((x) => x.id === 'budget-cut')!;
    const kept = simulate(one(), cut.levers, flat).mean / 550000;
    expect(cut.says).toContain(`fall about ${Math.round((1 - kept) * 100)}%`);
    const unpaid = one();
    unpaid.channels[0]!.paid = false;
    const r = simulate(unpaid, { spendPct: -0.2 }, flat);
    expect(r.mean).toBeCloseTo(550000, 6);
    expect(r.spend).toBeCloseTo(96000, 6);
  });

  it('price up 10% with your price loss: break-even loses 10% of wins, half that loses 5%', () => {
    const p = PRESETS.find((s) => s.id === 'price-up')!;
    expect(simulate({ ...one(), priceLoss: { low: 1, likely: 1, high: 1 } }, p.levers, flat).mean).toBeCloseTo(550000 * 1.1 * 0.9, 6);
    expect(simulate({ ...one(), priceLoss: { low: 0.5, likely: 0.5, high: 0.5 } }, p.levers, flat).mean).toBeCloseTo(550000 * 1.1 * 0.95, 6);
  });

  it('deal size down 15%: $467,500', () => {
    const p = PRESETS.find((s) => s.id === 'smaller-deals')!;
    expect(simulate(one(), p.levers, flat).mean).toBeCloseTo(467500, 6);
  });

  it('a paused quarter loses three months of new deals but keeps deals in progress', () => {
    const r = simulate(one({ alreadyRunning: true }), { pause: [{ channel: 'best', fromMonth: 0, months: 3 }] }, flat);
    expect(r.mean).toBeCloseTo(450000, 6);
    expect(r.monthly[0]!.mean).toBeCloseTo(50000, 6);
    expect(r.monthly[1]!.mean).toBe(0);
    expect(r.spend).toBeCloseTo(90000, 6);
  });

  it('more possible years barely move the answer: 40,000 read 74% where 4,000 read 75% (README and method page)', () => {
    expect(Math.round(simulate(ORRINVALE_PLAN, {}).pHit * 100)).toBe(75);
    for (const seed of [1, 2]) expect(Math.round(simulate(ORRINVALE_PLAN, {}, { trials: 40000, seed }).pHit * 100)).toBe(74);
  });
  it('a team limit: 2 reps x 15 = 30 opportunities, with 40 coming in, works 75%', () => {
    const p = one({ team: { reps: 2, oppsPerRep: 15, rampMonths: 2 } });
    p.channels[0]!.leads = fixed(200); // 40 opportunities a month
    const r = simulate(p, {}, flat);
    // 40 x 0.75 x 0.25 = 7.5 wins x $10,000 = $75,000 a month, 11 months.
    expect(r.mean).toBeCloseTo(825000, 6);
    expect(r.overCapacity).toBe(1);
    // Two more reps from month 2 on: capacity 60, everything worked from then.
    const more = simulate(p, { extraReps: 2 }, flat);
    // Month 0 cohort lands in month 1 at 75,000; months 1 to 10 land at 75,000 (month 1) then 100,000.
    expect(more.mean).toBeCloseTo(75000 * 2 + 100000 * 9, 6);
  });

  it('a switched-off channel adds nothing', () => {
    const p = one();
    p.channels[0]!.on = false;
    p.channels.push({ ...one().channels[0]!, id: 'b' });
    expect(simulate(p, {}, flat).mean).toBeCloseTo(550000, 6);
  });
});

describe('ranges and odds', () => {
  it('give the same answer for the same seed', () => {
    const a = simulate(ORRINVALE_PLAN, {}, { trials: 2000, seed: 4 });
    const b = simulate(ORRINVALE_PLAN, {}, { trials: 2000, seed: 4 });
    expect(a.pHit).toBe(b.pHit);
    expect(a.p50).toBe(b.p50);
  });

  it('keep P10 below P50 below P90, and the monthly bands in order', () => {
    const r = simulate(ORRINVALE_PLAN, {}, { trials: 3000 });
    expect(r.p10).toBeLessThan(r.p50);
    expect(r.p50).toBeLessThan(r.p90);
    for (const m of r.monthly) {
      expect(m.p10).toBeLessThanOrEqual(m.p50);
      expect(m.p50).toBeLessThanOrEqual(m.p90);
    }
    expect(r.monthly).toHaveLength(12);
    expect(r.monthly[0]!.month).toBe('2027-01');
    const sumChannels = r.channels.reduce((a, c) => a + c.mean, 0);
    expect(sumChannels).toBeCloseTo(r.mean, 0);
  });

  it('noise does not move the average, only the spread', () => {
    const a = simulate(ORRINVALE_PLAN, {}, { trials: 20000, noise: true });
    const b = simulate(ORRINVALE_PLAN, {}, { trials: 20000, noise: false });
    expect(Math.abs(a.mean - b.mean) / b.mean).toBeLessThan(0.01);
    expect(a.p90 - a.p10).toBeGreaterThan(b.p90 - b.p10);
  });

  it('a target of zero is always hit, and one far above the best case never', () => {
    expect(simulate({ ...ORRINVALE_PLAN, target: 0 }, {}, { trials: 500 }).pHit).toBe(1);
    expect(simulate({ ...ORRINVALE_PLAN, target: 1e9 }, {}, { trials: 500 }).pHit).toBe(0);
  });
});

describe('what-ifs', () => {
  const base = simulate(ORRINVALE_PLAN, {}, { trials: 3000 });
  const each = runEach(ORRINVALE_PLAN, PRESETS, base);

  it('every preset moves the odds the way you would expect', () => {
    const d = Object.fromEntries(each.map((r) => [r.scenario.id, r.deltaPoints]));
    expect(d['budget-cut']).toBeLessThan(0);
    expect(d['best-dries-up']).toBeLessThan(0);
    expect(d['longer-cycle']).toBeLessThan(0);
    expect(d['smaller-deals']).toBeLessThan(0);
    // The example team can work what it gets, so more reps add little; a team over capacity gains.
    expect(d['two-reps']).toBeGreaterThanOrEqual(0);
    const small = { ...ORRINVALE_PLAN, team: { ...ORRINVALE_PLAN.team, reps: 9 } };
    expect(simulate(small, { extraReps: 2 }, { trials: 3000 }).pHit).toBeGreaterThan(simulate(small, {}, { trials: 3000 }).pHit);
    // A price rise breaks even on average by default, so it barely moves the odds; a lower loss helps.
    expect(Math.abs(d['price-up']!)).toBeLessThan(5);
    const cheap = { ...ORRINVALE_PLAN, priceLoss: { low: 0.3, likely: 0.5, high: 0.7 } };
    const b2 = simulate(cheap, {}, { trials: 3000 });
    expect(simulate(cheap, { priceRise: 0.1 }, { trials: 3000 }).pHit).toBeGreaterThan(b2.pHit);
  });

  it('a market that moves every channel together widens the spread', () => {
    const on = (m: number) => simulate({ ...ORRINVALE_PLAN, market: m }, {}, { trials: 4000 });
    const apart = on(0);
    const together = on(0.8);
    expect(together.p90 - together.p10).toBeGreaterThan(1.3 * (apart.p90 - apart.p10));
    expect(Math.abs(together.mean - apart.mean) / apart.mean).toBeLessThan(0.03);
  });

  it('reps who leave cut capacity from the first month', () => {
    const tight = { ...ORRINVALE_PLAN, team: { reps: 5, oppsPerRep: 12, rampMonths: 3 } };
    const base2 = simulate(tight, {}, { trials: 2000 });
    expect(simulate(tight, { extraReps: -2 }, { trials: 2000 }).p50).toBeLessThan(base2.p50);
  });

  it('the best channel is the one with the most revenue on average', () => {
    expect(bestChannel(ORRINVALE_PLAN)).toBe('events');
  });

  it('stacked what-ifs combine: shares multiply, days add, pauses join', () => {
    const s = stack([{ spendPct: -0.2, cycleDays: 30 }, { spendPct: -0.1, cycleDays: 15, pause: [{ channel: 'a', fromMonth: 0, months: 1 }] }]);
    expect(s.spendPct).toBeCloseTo(0.8 * 0.9 - 1, 10);
    expect(s.cycleDays).toBe(45);
    expect(s.pause).toHaveLength(1);
    const both = runStacked(ORRINVALE_PLAN, [PRESETS[0]!, PRESETS[3]!], base);
    const cut = each.find((r) => r.scenario.id === 'budget-cut')!.result;
    expect(both.pHit).toBeLessThan(cut.pHit);
  });

  it('the two that hurt most are picked for the board page', () => {
    const two = worstTwo(each);
    expect(two).toHaveLength(2);
    const sorted = [...each].sort((a, b) => a.deltaPoints - b.deltaPoints);
    expect(two.map((t) => t.scenario.id)).toEqual(sorted.slice(0, 2).map((t) => t.scenario.id));
  });

  it('a custom what-if says what it does in plain words', () => {
    const c = customScenario('Lean year', { spendPct: -0.3, cycleDays: 15, extraReps: 1 });
    expect(c.says).toBe('Spend down 30%, sales cycle longer by 15 days, add 1 rep.');
    expect(customScenario('', {}).says).toBe('No changes yet.');
  });
});

describe('what moves the odds most', () => {
  it('ranks inputs by how far they swing the odds, with the worse end first', () => {
    const base = simulate(ORRINVALE_PLAN, {}, { trials: 1000 });
    const s = sensitivity(ORRINVALE_PLAN, base, 600);
    expect(s.length).toBeGreaterThan(10);
    for (let i = 1; i < s.length; i++) expect(Math.abs(s[i - 1]!.swing)).toBeGreaterThanOrEqual(Math.abs(s[i]!.swing));
    // A better value can lower the odds when the team is full (more leads in one channel crowd out others), so only the sign is checked.
    for (const x of s) expect(x.swing).toBeCloseTo((x.pBetter - x.pWorse) * 100, 10);
    expect(s[0]!.swing).toBeGreaterThan(0);
    const days = s.find((x) => x.input === 'daysToClose')!;
    expect(days.worseValue).toBeGreaterThan(days.betterValue);
    expect(s.some((x) => x.input === 'reps')).toBe(true);
  });

  it('holding an input fixed really fixes it', () => {
    const p = one();
    p.channels[0]!.dealSize = { low: 5000, likely: 10000, high: 15000 };
    const r = simulate(p, {}, { ...flat, fix: { channel: 'a', input: 'dealSize', value: 15000 } });
    expect(r.mean).toBeCloseTo(825000, 6);
  });
});

describe('plans', () => {
  it('a blank plan can run, and problems are named in plain words', () => {
    expect(planProblems(blankPlan())).toEqual([]);
    expect(planProblems({ ...blankPlan(), target: 0 })).toContain('Add a new bookings target above zero.');
    const off = blankPlan();
    for (const c of off.channels) c.on = false;
    expect(planProblems(off)).toContain('Switch on at least one channel.');
  });

  it('ranges are put in order and kept in bounds', () => {
    expect(tidyRange({ low: 30, likely: 10, high: 20 }, fixed(0))).toEqual({ low: 10, likely: 20, high: 30 });
    expect(tidyRange({ low: -1, likely: 0.5, high: 3 }, fixed(0), 0, 1)).toEqual({ low: 0, likely: 0.5, high: 1 });
    expect(tidyRange({ low: '5', likely: 'x', high: 7 }, fixed(6))).toEqual({ low: 5, likely: 6, high: 7 });
  });

  it('a saved plan reads back the same', () => {
    const back = readPlan(JSON.parse(JSON.stringify(ORRINVALE_PLAN)));
    expect(back).toEqual(ORRINVALE_PLAN);
  });

  it('a damaged file is refused or repaired, never trusted', () => {
    expect(() => readPlan({ hello: 1 })).toThrow('not a FairPipeline plan');
    const fixedUp = readPlan({ channels: [{ kind: 'nonsense', leadToOpp: { low: 2, likely: 3, high: 4 } }, { id: 'x' }, { id: 'x' }], months: 99, currency: 'XYZ' });
    expect(fixedUp.months).toBe(36);
    expect(fixedUp.currency).toBe('USD');
    expect(fixedUp.channels[0]!.kind).toBe('custom');
    expect(fixedUp.channels[0]!.leadToOpp.high).toBe(1);
    expect(new Set(fixedUp.channels.map((c) => c.id)).size).toBe(3);
  });
});

describe('formatting', () => {
  it('writes money, shares and months plainly', () => {
    expect(money(4213400)).toBe('$4.21M');
    expect(money(12500000)).toBe('$12.5M');
    expect(money(850000, 'GBP')).toBe('£850K');
    expect(money(9400, 'EUR')).toBe('€9.4K');
    expect(money(8000)).toBe('$8K');
    expect(money(950)).toBe('$950');
    expect(money(999_999)).toBe('$1M');
    expect(money(4000000)).toBe('$4M');
    expect(pct(0.642)).toBe('64%');
    expect(rate(0.065)).toBe('6.5%');
    expect(rate(0.22)).toBe('22%');
    // 0.07 x 100 is 7.000000000000001 in floating point; it still reads 7%.
    expect(rate(0.07)).toBe('7%');
    expect(oddsChange(0.72, 0.41)).toBe('72% to 41%');
    expect(monthName('2027-03')).toBe('March 2027');
    expect(monthName('2027-03', true)).toBe('Mar');
  });
});

describe('plan problems', () => {
  it('stops a plan with no deal size or no reps to work the opportunities', async () => {
    const { blankPlan, planProblems } = await import('../src/engine/plan.js');
    const p = blankPlan();
    p.channels[0]!.dealSize = { low: 0, likely: 0, high: 0 };
    p.team.reps = 0;
    const out = planProblems(p);
    expect(out.some((x) => /deal size needs to be above zero/.test(x))).toBe(true);
    expect(out.some((x) => /at least one sales rep/.test(x))).toBe(true);
    expect(planProblems(blankPlan())).toEqual([]);
  });
});

describe('saying a change in the chance', () => {
  it('names the middle when every run or no run hits before and after', () => {
    expect(chanceShift({ pHit: 1, p50: 8e6 }, { pHit: 0.999, p50: 8.6e6 }, (v) => money(v))).toBe('every possible year still hits the target (a 100% chance), and the middle (P50) goes from $8M to $8.6M');
    expect(chanceShift({ pHit: 0, p50: 3e6 }, { pHit: 0.001, p50: 2.5e6 }, (v) => money(v))).toMatch(/^still no possible year hits the target \(a 0% chance\)/);
    expect(chanceShift({ pHit: 0.74, p50: 8e6 }, { pHit: 0.51, p50: 7e6 }, (v) => money(v))).toBe('your chance goes from 74% to 51%');
  });
  it('raises a change only at 3 points or 3% of the middle', () => {
    expect(matters({ pHit: 0.5, p50: 1e6 }, { pHit: 0.48, p50: 0.99e6 })).toBe(false);
    expect(matters({ pHit: 0.5, p50: 1e6 }, { pHit: 0.47, p50: 1e6 })).toBe(true);
    expect(matters({ pHit: 1, p50: 1e6 }, { pHit: 1, p50: 0.96e6 })).toBe(true);
  });
});

describe('payback', () => {
  it('is months of gross profit to cover the spend that won the deals', () => {
    // $120K spent to win $600K of first-year bookings at 80% margin: $480K of gross profit a year, $40K a month.
    expect(paybackMonths(120000, 600000, 0.8)).toBeCloseTo(3, 10);
    expect(paybackMonths(120000, 0, 0.8)).toBeNull();
    expect(paybackMonths(120000, 600000, 0)).toBeNull();
  });
  it('a plan file keeps a gross margin between 0 and 100%', () => {
    expect(readPlan({ ...ORRINVALE_PLAN, grossMargin: 0.78 }).grossMargin).toBe(0.78);
    expect(readPlan({ ...ORRINVALE_PLAN, grossMargin: 4 }).grossMargin).toBe(1);
    expect(readPlan({ ...ORRINVALE_PLAN, grossMargin: -1 }).grossMargin).toBeUndefined();
  });
});

describe('deals in progress and a short team', () => {
  // Added after the final audit on 6 December 2026: deals already in progress were always worked, so with a short
  // team a longer sales cycle reached further back and raised the total.
  it('a longer cycle never raises the total when the team is the limit', () => {
    const one = {
      ...ORRINVALE_PLAN,
      alreadyRunning: true,
      market: 0,
      team: { reps: 1, oppsPerRep: 5, rampMonths: 3 },
      // Every input fixed, so the totals differ only by the cycle, not by which random draws each one used.
      channels: [
        {
          ...ORRINVALE_PLAN.channels[0]!,
          on: true,
          leads: { low: 300, likely: 300, high: 300 },
          leadToOpp: { low: 0.1, likely: 0.1, high: 0.1 },
          oppToWin: { low: 0.2, likely: 0.2, high: 0.2 },
          dealSize: { low: 20000, likely: 20000, high: 20000 },
        },
      ],
    };
    const at = (days: number) =>
      simulate({ ...one, channels: [{ ...one.channels[0]!, daysToClose: { low: days, likely: days, high: days } }] }, {}, { trials: 200, noise: false }).mean;
    const totals = [60, 90, 120, 150].map(at);
    for (let i = 1; i < totals.length; i++) expect(totals[i]!).toBeLessThanOrEqual(totals[i - 1]! + 1e-6);
  });
});
