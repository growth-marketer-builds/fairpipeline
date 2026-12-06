// The simulation. Each run draws one value for every input from its low, likely and high, then walks
// month by month: leads become opportunities, the team works what it can, some are won, and each win
// lands in the month its sales cycle ends. Thousands of runs give the chance of hitting the target.
//
// How a month works, for one channel in one run:
//   expected wins = leads x lead-to-opportunity x share the team can work x opportunity-to-win
//   wins          = a Poisson count around that (deal-by-deal chance), or the expected wins if noise is off
//   revenue       = wins x deal size, landing round(days to close / 30.4375) months later
//
// Deals already in progress: when the channels were already running, leads from earlier months that
// had not closed by the start of the period still close in it, worked by the team in place at the same share as a
// steady month. A longer sales cycle pushes those back too; a shorter one speeds up new deals only.
//
// The market: one draw per run is shared by every channel. With a market setting of r, each channel's
// win rate, lead to opportunity and deal size are read at normalCdf(r x m + sqrt(1 - r^2) x own), where m
// is the shared draw on the normal curve, and days to close at the mirror of it, so a bad market is bad
// everywhere at once. Each input keeps its own triangular range; only how they move together changes.

import { mulberry32, normalCdf, normalInv, poissonInv, quantile, triangular, triangularMean } from './random.js';
import type { Channel, ChannelResult, Lever, Levers, MonthBand, Plan, SimResult } from './types.js';

/** Inputs the shared market moves, and which way: -1 means a bad market makes the number bigger. */
const MARKET_SIGN: Partial<Record<Lever, 1 | -1>> = { leadToOpp: 1, oppToWin: 1, dealSize: 1, daysToClose: -1 };

/** The market setting a plan uses: missing means 0.5, and it stays between 0 and 0.9. */
export const marketOf = (plan: Plan): number => Math.min(0.9, Math.max(0, plan.market ?? 0.5));
/** The price loss a plan uses: missing means 0.5 / 1 / 1.5, so a price rise breaks even on average. */
export const priceLossOf = (plan: Plan) => plan.priceLoss ?? { low: 0.5, likely: 1, high: 1.5 };

/**
 * How leads on a paid channel follow spend: leads scale with spend to this power. 1 would be straight in step;
 * 0.7 is a common middle reading of ad and event returns, where each extra dollar buys a little less.
 */
export const SPEND_RETURN = 0.7;
/** Average days in a month. */
export const MONTH_DAYS = 30.4375;

/** Months from a lead to its deal closing, for a cycle of this many days. */
export const lagMonths = (days: number): number => Math.max(0, Math.floor(0.5 + days / MONTH_DAYS));

export function addMonths(ym: string, k: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

export interface SimOptions {
  trials?: number;
  seed?: number;
  /** Deal-by-deal chance on top of the ranges. On by default; off gives the plain expected flow. */
  noise?: boolean;
  /** Holds one input at a fixed value in every run, for the "what moves the odds" list. */
  fix?: { channel: string; input: Lever; value: number };
  /** Changes the number of reps for the whole period, for the "what moves the odds" list. */
  repsDelta?: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const LEVERS: Lever[] = ['leads', 'leadToOpp', 'oppToWin', 'dealSize', 'daysToClose'];

/** The likely revenue a channel brings per month, from the averages of its ranges. Used to find the "best" channel. */
export function expectedMonthly(c: Channel): number {
  const m = (r: { low: number; likely: number; high: number }) => triangularMean(r.low, r.likely, r.high);
  return m(c.leads) * m(c.leadToOpp) * m(c.oppToWin) * m(c.dealSize);
}

/** The id of the channel that brings the most revenue, on average. */
export function bestChannel(plan: Plan): string | null {
  let best: Channel | null = null;
  for (const c of plan.channels) if (c.on && (!best || expectedMonthly(c) > expectedMonthly(best))) best = c;
  return best?.id ?? null;
}

/** Puts stacked what-ifs together: shares multiply, days and reps add, pauses join. */
export function stack(list: Levers[]): Levers {
  const out: Levers = {};
  const mul = (a: number | undefined, b: number | undefined) => (a === undefined && b === undefined ? undefined : (1 + (a ?? 0)) * (1 + (b ?? 0)) - 1);
  for (const l of list) {
    out.spendPct = mul(out.spendPct, l.spendPct);
    out.leadsPct = mul(out.leadsPct, l.leadsPct);
    out.dealSizePct = mul(out.dealSizePct, l.dealSizePct);
    out.winRatePct = mul(out.winRatePct, l.winRatePct);
    if (l.cycleDays) out.cycleDays = (out.cycleDays ?? 0) + l.cycleDays;
    if (l.extraReps) out.extraReps = (out.extraReps ?? 0) + l.extraReps;
    if (l.priceRise) out.priceRise = (1 + (out.priceRise ?? 0)) * (1 + l.priceRise) - 1;
    if (l.pause?.length) out.pause = [...(out.pause ?? []), ...l.pause];
    if (l.slower?.length) out.slower = [...(out.slower ?? []), ...l.slower];
  }
  for (const k of Object.keys(out) as (keyof Levers)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** Runs the plan, with any what-ifs, and returns the odds and spread. */
export function simulate(plan: Plan, levers: Levers = {}, opts: SimOptions = {}): SimResult {
  const trials = Math.max(1, Math.floor(opts.trials ?? 4000));
  const seed = opts.seed ?? 20270101;
  const noise = opts.noise ?? true;
  const N = Math.max(1, Math.floor(plan.months));
  const channels = plan.channels.filter((c) => c.on);
  const C = channels.length;
  // How far back deals already in progress can start: the longest likely-high cycle in the plan.
  const K = plan.alreadyRunning ? Math.max(0, ...channels.map((c) => lagMonths(Math.max(c.daysToClose.high, c.daysToClose.likely)))) : 0;

  const best = bestChannel(plan);
  const paused: boolean[][] = channels.map((c) => {
    const row = new Array<boolean>(N).fill(false);
    for (const p of levers.pause ?? []) {
      const id = p.channel === 'best' ? best : p.channel;
      if (id !== c.id) continue;
      for (let m = Math.max(0, p.fromMonth); m < Math.min(N, p.fromMonth + p.months); m++) row[m] = true;
    }
    return row;
  });

  const spendMul = 1 + (levers.spendPct ?? 0);
  // Leads on a paid channel follow spend with diminishing returns: the cheapest clicks and the best events
  // are bought first, so double the budget brings about 1.6 times the leads, and half brings about 0.6.
  const paidMul = spendMul > 0 ? spendMul ** SPEND_RETURN : 0;
  // A channel that is growing brings a little more each month: growth 0.02 is 2% more leads than the month before.
  const grow = channels.map((c) => Array.from({ length: N }, (_, m) => (1 + (c.growth ?? 0)) ** m));
  const leadsMul = 1 + (levers.leadsPct ?? 0);
  const dealMul = 1 + (levers.dealSizePct ?? 0);
  const winMul = 1 + (levers.winRatePct ?? 0);
  const extraDays = levers.cycleDays ?? 0;
  const slowerBy = channels.map((c) => (levers.slower ?? []).filter((x) => x.channel === c.id).reduce((a, x) => a + x.days, 0));
  const reps = Math.max(0, plan.team.reps + (opts.repsDelta ?? 0));
  // New reps count from the end of their ramp; reps who leave are gone from the first month.
  const extraReps = levers.extraReps ?? 0;
  const perRep = plan.team.oppsPerRep;
  const capacity = (m: number) => Math.max(0, reps + (extraReps < 0 || m >= plan.team.rampMonths ? extraReps : 0)) * perRep;
  const rho = marketOf(plan);
  const rest = Math.sqrt(1 - rho * rho);
  const priceRise = levers.priceRise ?? 0;
  const loss = priceLossOf(plan);

  const rng = mulberry32(seed);
  // The market and the price loss use their own streams, so turning them on leaves every other draw in step.
  const marketRng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const priceRng = mulberry32((seed ^ 0x27d4eb2f) >>> 0);
  const totals = new Float64Array(trials);
  const monthly: Float64Array[] = Array.from({ length: N }, () => new Float64Array(trials));
  const chRev = new Float64Array(C);
  const chWins = new Float64Array(C);
  const chSpend = new Float64Array(C);
  let hits = 0;
  let overMonths = 0;

  const spend = new Float64Array(C);
  const leads = new Float64Array(C);
  const l2o = new Float64Array(C);
  const o2w = new Float64Array(C);
  const deal = new Float64Array(C);
  const lagBase = new Int32Array(C);
  const lagNow = new Int32Array(C);

  for (let t = 0; t < trials; t++) {
    const mood = rho > 0 ? normalInv(marketRng()) : 0;
    const pu = priceRng();
    const priceWin = priceRise ? Math.max(0, 1 - triangular(pu, loss.low, loss.likely, loss.high) * priceRise) : 1;
    // One draw per input per channel, always in the same order, so runs stay in step across what-ifs.
    for (let i = 0; i < C; i++) {
      const c = channels[i]!;
      const draw = (input: Lever | 'spend', r: { low: number; likely: number; high: number }) => {
        let u = rng();
        if (opts.fix && opts.fix.channel === c.id && opts.fix.input === input) return opts.fix.value;
        const sign = input === 'spend' ? undefined : MARKET_SIGN[input];
        if (rho > 0 && sign) u = normalCdf(sign * rho * mood + rest * normalInv(u));
        return triangular(u, r.low, r.likely, r.high);
      };
      spend[i] = draw('spend', c.spend);
      leads[i] = draw('leads', c.leads);
      l2o[i] = clamp01(draw('leadToOpp', c.leadToOpp));
      o2w[i] = clamp01(draw('oppToWin', c.oppToWin));
      deal[i] = draw('dealSize', c.dealSize);
      const days = draw('daysToClose', c.daysToClose);
      lagBase[i] = lagMonths(days);
      lagNow[i] = lagMonths(days + extraDays + slowerBy[i]!);
    }
    let total = 0;
    for (let m = -K; m < N; m++) {
      // The share of opportunities the team can work this month. Before the period, the team in place works the
      // same share of the steady flow of opportunities, so a short team never closes more deals in progress than
      // it could have worked, and a longer cycle can never raise the total by reaching back further.
      let worked = 1;
      if (m < 0 && perRep > 0) {
        let opps = 0;
        for (let i = 0; i < C; i++) opps += leads[i]! * l2o[i]!;
        const cap = reps * perRep;
        if (opps > cap) worked = opps > 0 ? cap / opps : 1;
      } else if (m >= 0 && perRep > 0) {
        let opps = 0;
        for (let i = 0; i < C; i++) {
          const c = channels[i]!;
          if (paused[i]![m]) continue;
          opps += leads[i]! * grow[i]![m]! * (c.paid ? paidMul : 1) * leadsMul * l2o[i]!;
        }
        const cap = capacity(m);
        if (opps > cap) {
          worked = opps > 0 ? cap / opps : 1;
          overMonths++;
        }
      }
      for (let i = 0; i < C; i++) {
        const c = channels[i]!;
        const u = rng();
        let expected: number;
        let size: number;
        if (m < 0) {
          // Leads from before the period count only if their deal had not closed by the start.
          if (m + lagBase[i]! < 0) continue;
          expected = leads[i]! * l2o[i]! * worked * o2w[i]!;
          size = deal[i]!;
        } else {
          if (paused[i]![m]) continue;
          const monthLeads = leads[i]! * grow[i]![m]! * (c.paid ? paidMul : 1) * leadsMul;
          expected = monthLeads * l2o[i]! * worked * clamp01(o2w[i]! * winMul * priceWin);
          size = deal[i]! * dealMul * (1 + priceRise);
        }
        // A shorter cycle speeds up new deals only. A deal already in progress keeps its own pace, so a what-if can
        // never pile the whole pipeline into the first month; a longer cycle still pushes it back.
        const land = m < 0 ? m + Math.max(lagBase[i]!, lagNow[i]!) : m + lagNow[i]!;
        if (land >= N) continue;
        const wins = noise ? poissonInv(u, expected) : expected;
        if (!wins) continue;
        const rev = wins * size;
        monthly[land]![t]! += rev;
        total += rev;
        chRev[i]! += rev;
        chWins[i]! += wins;
      }
    }
    for (let i = 0; i < C; i++) {
      let s = 0;
      for (let m = 0; m < N; m++) if (!paused[i]![m]) s += spend[i]! * spendMul;
      chSpend[i]! += s;
    }
    totals[t] = total;
    if (total >= plan.target) hits++;
  }

  const sorted = totals.slice().sort();
  // Landed so far: each run's running total at the end of each month, read across runs the same way.
  const running = new Float64Array(trials);
  const bands: MonthBand[] = monthly.map((arr, m) => {
    const s = arr.slice().sort();
    let sum = 0;
    for (let t = 0; t < trials; t++) {
      sum += arr[t]!;
      running[t]! += arr[t]!;
    }
    const c = running.slice().sort();
    return { month: addMonths(plan.startMonth, m), mean: sum / trials, p10: quantile(s, 0.1), p50: quantile(s, 0.5), p90: quantile(s, 0.9), soFar: { p10: quantile(c, 0.1), p50: quantile(c, 0.5), p90: quantile(c, 0.9) } };
  });
  let sum = 0;
  for (const v of totals) sum += v;
  const chResults: ChannelResult[] = channels.map((c, i) => ({ id: c.id, name: c.name, mean: chRev[i]! / trials, wins: chWins[i]! / trials, spend: chSpend[i]! / trials }));
  return {
    trials,
    seed,
    target: plan.target,
    pHit: hits / trials,
    mean: sum / trials,
    p10: quantile(sorted, 0.1),
    p50: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    monthly: bands,
    channels: chResults,
    spend: chResults.reduce((a, c) => a + c.spend, 0),
    wins: chResults.reduce((a, c) => a + c.wins, 0),
    overCapacity: perRep > 0 ? overMonths / (trials * N) : 0,
    totals: sorted,
  };
}

export { LEVERS };
