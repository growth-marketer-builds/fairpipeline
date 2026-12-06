// An independent second model of a FairPipeline plan. It does not import the engine. It is written from
// the rules in docs/method.md, with different ways of drawing random numbers, so a mistake in the engine
// is unlikely to be repeated here:
//   - its own generator (sfc32), not the engine's
//   - triangular values by rejection sampling, not by the inverse curve
//   - Poisson counts by multiplying uniforms (Knuth), not by the inverse curve
//   - and, for plans with no team limit, an exact average worked out with no random numbers at all
//
// Rules (from docs/method.md):
//   lag months           = floor(0.5 + days / 30.4375)
//   a month's wins        = leads x lead-to-opp x worked share x min(1, win rate x win change), Poisson around it
//   worked share          = min(1, capacity / expected opportunities that month); capacity = reps x opps per rep,
//                           with extra reps counted from the ramp month on; no limit when opps per rep is 0
//   deals in progress     = when already running, leads from month m < 0 count if m + base lag >= 0;
//                           they use plan values with no what-if except the longer cycle, and the team in place works the
//                           same share of them as of a steady month
//   paid channels         = leads x (1 + spend change)^0.7, so spend has diminishing returns
//   growth                = a channel's leads in month m (from 0) are x (1 + growth)^m
//   in progress, sooner   = a shorter cycle applies to new deals only: a deal in progress keeps its own lag
//   a slower channel      = its extra days add to the cycle of its deals, in progress or new
//   "best" channel        = highest leads x lead-to-opp x win rate x deal size, using the averages of the ranges
//   P10, P50, P90         = sorted results read between neighbours at (n - 1) x q
//   the market            = one shared normal draw per run, mixed into each channel's win rate, lead to opp
//                           and deal size (and the mirror of it into days) with weight r and sqrt(1 - r^2);
//                           here the normal draws come from Box-Muller, the normal curve from an erf series,
//                           and the triangular value from bisection on its cumulative curve
//   a price rise          = deals worth (1 + rise) more; wins x max(0, 1 - loss x rise), loss drawn per run
//   reps who leave        = negative extra reps cut capacity from the first month

const MONTH = 30.4375;
// Written as exp(0.7 x log), not a power, so it is worked out a different way from the engine.
const paidFactor = (spendPct) => (1 + spendPct > 0 ? Math.exp(0.7 * Math.log(1 + spendPct)) : 0);
/** Growth in month m, by multiplying month on month. */
const growthAt = (c, m) => {
  let g = 1;
  for (let k = 0; k < m; k++) g *= 1 + (c.growth || 0);
  return g;
};

/** Two standard normal draws by Box-Muller. */
function normalPair(rand) {
  let u = rand();
  while (u <= 0) u = rand();
  const v = rand();
  const r = Math.sqrt(-2 * Math.log(u));
  return [r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v)];
}

/** The normal curve from the Taylor series of erf, with the tail fraction past 5. */
function phi(z) {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const x = Math.abs(z) / Math.SQRT2;
  let erf;
  if (x < 3) {
    let term = x;
    let sum = x;
    for (let n = 1; n < 200; n++) {
      term *= (-x * x) / n;
      const add = term / (2 * n + 1);
      sum += add;
      if (Math.abs(add) < 1e-16) break;
    }
    erf = (2 / Math.sqrt(Math.PI)) * sum;
  } else {
    // Continued fraction for erfc.
    let f = 0;
    for (let n = 60; n >= 1; n--) f = (n / 2) / (x + f);
    erf = 1 - Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
  }
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** The triangular value at share p, by bisection on its cumulative curve. */
function triAt(r, p) {
  if (r.high <= r.low) return r.likely;
  const F = (x) => triProb(r, -Infinity, x);
  let lo = r.low;
  let hi = r.high;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (F(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const lag = (days) => Math.max(0, Math.floor(0.5 + days / MONTH));
const triMean = (r) => (r.high <= r.low ? r.likely : (r.low + r.likely + r.high) / 3);

function sfc32(seed) {
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = seed >>> 0;
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 20; i++) next();
  return next;
}

/** Triangular by rejection: pick x evenly between low and high, keep it with chance height(x) / peak height. */
function triRejection(rand, r) {
  if (r.high <= r.low) return r.likely;
  const { low: a, likely: c, high: b } = r;
  for (;;) {
    const x = a + (b - a) * rand();
    const h = x < c ? (c === a ? 1 : (x - a) / (c - a)) : c === b ? 1 : (b - x) / (b - c);
    if (rand() < h) return x;
  }
}

/** Poisson by Knuth's method; for a large average, a sum of smaller Poisson counts. */
function poissonKnuth(rand, mean) {
  if (!(mean > 0)) return 0;
  if (mean > 25) {
    const parts = Math.ceil(mean / 25);
    let s = 0;
    for (let i = 0; i < parts; i++) s += poissonKnuth(rand, mean / parts);
    return s;
  }
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > L);
  return k - 1;
}

function quantileSorted(s, q) {
  if (!s.length) return 0;
  const pos = (s.length - 1) * q;
  const i = Math.floor(pos);
  const j = Math.min(i + 1, s.length - 1);
  return s[i] + (s[j] - s[i]) * (pos - i);
}

function combine(list) {
  const out = { spendPct: 0, leadsPct: 0, dealSizePct: 0, winRatePct: 0, cycleDays: 0, extraReps: 0, priceRise: 0, pause: [], slower: [] };
  for (const l of list) {
    out.spendPct = (1 + out.spendPct) * (1 + (l.spendPct || 0)) - 1;
    out.leadsPct = (1 + out.leadsPct) * (1 + (l.leadsPct || 0)) - 1;
    out.dealSizePct = (1 + out.dealSizePct) * (1 + (l.dealSizePct || 0)) - 1;
    out.winRatePct = (1 + out.winRatePct) * (1 + (l.winRatePct || 0)) - 1;
    out.cycleDays += l.cycleDays || 0;
    out.extraReps += l.extraReps || 0;
    out.priceRise = (1 + out.priceRise) * (1 + (l.priceRise || 0)) - 1;
    out.pause.push(...(l.pause || []));
    out.slower.push(...(l.slower || []));
  }
  return out;
}

const slowerDays = (levers, id) => levers.slower.filter((s) => s.channel === id).reduce((a, s) => a + s.days, 0);

function pausedMonths(plan, levers) {
  const on = plan.channels.filter((c) => c.on !== false);
  let best = null;
  for (const c of on) {
    const v = triMean(c.leads) * triMean(c.leadToOpp) * triMean(c.oppToWin) * triMean(c.dealSize);
    if (!best || v > best.v) best = { id: c.id, v };
  }
  const map = new Map(on.map((c) => [c.id, new Set()]));
  for (const p of levers.pause) {
    const id = p.channel === 'best' ? best?.id : p.channel;
    if (!map.has(id)) continue;
    for (let m = p.fromMonth; m < p.fromMonth + p.months; m++) map.get(id).add(m);
  }
  return map;
}

/** One run of the plan with the given values for each channel. Returns revenue by month. */
function oneRun(plan, levers, values, paused, count) {
  const N = plan.months;
  const out = new Array(N).fill(0);
  const on = plan.channels.filter((c) => c.on !== false);
  const K = plan.alreadyRunning ? Math.max(0, ...on.map((c) => lag(Math.max(c.daysToClose.high, c.daysToClose.likely)))) : 0;
  const reps = plan.team.reps;
  const priceWin = values.priceWin ?? 1;
  for (let m = -K; m < N; m++) {
    let worked = 1;
    if (m < 0 && plan.team.oppsPerRep > 0) {
      // Before the period the team in place works the same share of the steady flow.
      let opps = 0;
      for (const c of on) opps += values.get(c.id).leads * values.get(c.id).leadToOpp;
      const cap = reps * plan.team.oppsPerRep;
      if (opps > cap) worked = cap / opps;
    } else if (m >= 0 && plan.team.oppsPerRep > 0) {
      let opps = 0;
      for (const c of on) {
        if (paused.get(c.id).has(m)) continue;
        const v = values.get(c.id);
        opps += v.leads * growthAt(c, m) * (c.paid ? paidFactor(levers.spendPct) : 1) * (1 + levers.leadsPct) * v.leadToOpp;
      }
      const extra = levers.extraReps < 0 || m >= plan.team.rampMonths ? levers.extraReps : 0;
      const cap = Math.max(0, reps + extra) * plan.team.oppsPerRep;
      if (opps > cap) worked = cap / opps;
    }
    for (const c of on) {
      const v = values.get(c.id);
      const baseLag = lag(v.days);
      const nowLag = lag(v.days + levers.cycleDays + slowerDays(levers, c.id));
      let mean;
      let size;
      if (m < 0) {
        if (m + baseLag < 0) continue;
        mean = v.leads * v.leadToOpp * worked * v.oppToWin;
        size = v.deal;
      } else {
        if (paused.get(c.id).has(m)) continue;
        const leads = v.leads * growthAt(c, m) * (c.paid ? paidFactor(levers.spendPct) : 1) * (1 + levers.leadsPct);
        mean = leads * v.leadToOpp * worked * Math.min(1, Math.max(0, v.oppToWin * (1 + levers.winRatePct) * priceWin));
        size = v.deal * (1 + levers.dealSizePct) * (1 + levers.priceRise);
      }
      const land = m < 0 ? m + Math.max(baseLag, nowLag) : m + nowLag;
      if (land < 0 || land >= N) continue;
      out[land] += count(mean) * size;
    }
  }
  return out;
}

/** The independent Monte Carlo answer: chance of hitting the target, P10, P50, P90 and the average. */
export function independentSimulate(plan, leverList = [], { trials = 20000, seed = 7, noise = true } = {}) {
  const levers = combine(leverList);
  const paused = pausedMonths(plan, levers);
  const rand = sfc32(seed);
  const totals = [];
  let hits = 0;
  const on = plan.channels.filter((c) => c.on !== false);
  const rho = Math.min(0.9, Math.max(0, plan.market ?? 0.5));
  const loss = plan.priceLoss ?? { low: 0.5, likely: 1, high: 1.5 };
  for (let t = 0; t < trials; t++) {
    const mood = rho > 0 ? normalPair(rand)[0] : 0;
    // With a market, an input is read at phi(sign x r x mood + sqrt(1 - r^2) x its own normal draw).
    const moved = (r, sign) => {
      if (rho === 0) return triRejection(rand, r);
      const [own] = normalPair(rand);
      return triAt(r, phi(sign * rho * mood + Math.sqrt(1 - rho * rho) * own));
    };
    const values = new Map(
      on.map((c) => [
        c.id,
        {
          leads: triRejection(rand, c.leads),
          leadToOpp: Math.min(1, moved(c.leadToOpp, 1)),
          oppToWin: Math.min(1, moved(c.oppToWin, 1)),
          deal: moved(c.dealSize, 1),
          days: moved(c.daysToClose, -1),
        },
      ]),
    );
    values.priceWin = levers.priceRise ? Math.max(0, 1 - triRejection(rand, loss) * levers.priceRise) : 1;
    const months = oneRun(plan, levers, values, paused, noise ? (m) => poissonKnuth(rand, m) : (m) => m);
    const total = months.reduce((a, b) => a + b, 0);
    totals.push(total);
    if (total >= plan.target) hits++;
  }
  totals.sort((a, b) => a - b);
  return {
    pHit: hits / trials,
    mean: totals.reduce((a, b) => a + b, 0) / trials,
    p10: quantileSorted(totals, 0.1),
    p50: quantileSorted(totals, 0.5),
    p90: quantileSorted(totals, 0.9),
  };
}

/** Chance that a triangular value lies in [x0, x1). */
function triProb(r, x0, x1) {
  const F = (x) => {
    const { low: a, likely: c, high: b } = r;
    if (b <= a) return x > c ? 1 : 0;
    if (x <= a) return 0;
    if (x >= b) return 1;
    if (x <= c) return ((x - a) * (x - a)) / ((b - a) * (c - a || 1e-12));
    return 1 - ((b - x) * (b - x)) / ((b - a) * (b - c || 1e-12));
  };
  return F(x1) - F(x0);
}

/**
 * The exact average revenue, with no random numbers, for a plan with no team limit (opps per rep 0).
 * Inputs are independent, so the average of a product is the product of averages, and the sales cycle
 * only decides which months count, so we add up the chance of each lag.
 */
export function exactMean(plan, leverList = []) {
  if (plan.team.oppsPerRep > 0) throw new Error('exactMean only works with no team limit.');
  if ((plan.market ?? 0.5) > 0) throw new Error('exactMean needs inputs that move on their own (market 0).');
  const levers = combine(leverList);
  const paused = pausedMonths(plan, levers);
  const N = plan.months;
  const on = plan.channels.filter((c) => c.on !== false);
  const K = plan.alreadyRunning ? Math.max(0, ...on.map((c) => lag(Math.max(c.daysToClose.high, c.daysToClose.likely)))) : 0;
  let total = 0;
  for (const c of on) {
    const flowBefore = triMean(c.leads) * triMean(c.leadToOpp) * triMean(c.oppToWin) * triMean(c.dealSize);
    const winMean = (() => {
      // Average of min(1, win x change): exact when the change keeps every value at or below 1.
      const f = 1 + levers.winRatePct;
      if (c.oppToWin.high * f > 1) throw new Error('exactMean needs win rates that stay below 100%.');
      const loss = plan.priceLoss ?? { low: 0.5, likely: 1, high: 1.5 };
      if (levers.priceRise && loss.high * levers.priceRise > 1) throw new Error('exactMean needs a price loss that leaves some wins.');
      return triMean(c.oppToWin) * f * (1 - triMean(loss) * levers.priceRise);
    })();
    const flowAfter =
      triMean(c.leads) * (c.paid ? paidFactor(levers.spendPct) : 1) * (1 + levers.leadsPct) * triMean(c.leadToOpp) * winMean * triMean(c.dealSize) * (1 + levers.dealSizePct) * (1 + levers.priceRise);
    // Each possible base lag L has a chance; deals then land at m + lag(days + extra).
    const maxLag = lag(c.daysToClose.high) + 1;
    for (let L = 0; L <= maxLag; L++) {
      // Days that give base lag L: from (L - 0.5) months to (L + 0.5) months.
      const d0 = (L - 0.5) * MONTH;
      const d1 = (L + 0.5) * MONTH;
      const steps = 400;
      // Split the days range finely so the new lag (days + extra) is known in each slice.
      for (let s = 0; s < steps; s++) {
        const x0 = d0 + ((d1 - d0) * s) / steps;
        const x1 = d0 + ((d1 - d0) * (s + 1)) / steps;
        const p = triProb(c.daysToClose, x0, x1);
        if (!p) continue;
        const nowLag = lag((x0 + x1) / 2 + levers.cycleDays + slowerDays(levers, c.id));
        for (let m = -K; m < N; m++) {
          const land = m < 0 ? m + Math.max(L, nowLag) : m + nowLag;
          if (land < 0 || land >= N) continue;
          if (m < 0) {
            if (m + L < 0) continue;
            total += p * flowBefore;
          } else {
            if (paused.get(c.id).has(m)) continue;
            total += p * flowAfter * growthAt(c, m);
          }
        }
      }
    }
  }
  return total;
}
