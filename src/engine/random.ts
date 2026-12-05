// Seeded random numbers and the few distributions the simulation needs. A seed makes every run
// repeatable, so the same plan always shows the same odds, and tests can check exact answers.

/** Mulberry32: a small, fast generator with a 32-bit state. Returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The triangular distribution from low, likely and high, read at u (inverse of its cumulative
 * curve). Values near the likely number come up most often; the low and high are the edges.
 */
export function triangular(u: number, low: number, likely: number, high: number): number {
  if (high <= low) return likely;
  const c = Math.min(Math.max(likely, low), high);
  const cut = (c - low) / (high - low);
  return u < cut ? low + Math.sqrt(u * (high - low) * (c - low)) : high - Math.sqrt((1 - u) * (high - low) * (high - c));
}

/**
 * The low and high ends of a triangular range whose P10 and P90 (for q = 0.1) fall on a band's low and
 * high. An 80% band used as the ends would leave out the outer fifth of outcomes. Ends are kept within
 * min and max, such as 0 to 1 for a rate.
 */
export function endsFor(band: { low: number; likely: number; high: number }, q = 0.1, min = 0, max = Infinity): { low: number; likely: number; high: number } {
  const { likely: m } = band;
  if (band.high <= band.low) return { ...band };
  let lo = Math.min(band.low, m);
  let hi = Math.max(band.high, m);
  for (let i = 0; i < 60; i++) {
    lo = Math.max(min, Math.min(m, lo - (triangular(q, lo, m, hi) - band.low)));
    hi = Math.min(max, Math.max(m, hi - (triangular(1 - q, lo, m, hi) - band.high)));
  }
  return { low: lo, likely: m, high: hi };
}

/** The average of a triangular distribution. */
export const triangularMean = (low: number, likely: number, high: number): number =>
  high <= low ? likely : (low + Math.min(Math.max(likely, low), high) + high) / 3;

/** Inverse of the standard normal curve (Acklam's method, accurate to about 1e-9). */
export function normalInv(p: number): number {
  const q0 = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (q0 < lo) {
    const q = Math.sqrt(-2 * Math.log(q0));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (q0 > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - q0));
    return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  const q = q0 - 0.5;
  const r = q * q;
  return ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
}

/** The standard normal curve, through the complementary error function (relative error under 1.2e-7). */
export function normalCdf(z: number): number {
  return 0.5 * erfc(-z / Math.SQRT2);
}

function erfc(x: number): number {
  // Numerical Recipes erfcc, a Chebyshev fit, relative error under 1.2e-7 everywhere.
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/**
 * A Poisson count read at u, so one random number always gives one count. That keeps two runs of
 * the same plan in step, which makes what-if comparisons fair. Large averages use the normal curve.
 */
export function poissonInv(u: number, mean: number): number {
  if (!(mean > 0)) return 0;
  if (mean > 30) return Math.max(0, Math.round(mean + Math.sqrt(mean) * normalInv(u)));
  let k = 0;
  let p = Math.exp(-mean);
  let f = p;
  while (u > f && k < 1000) {
    k++;
    p *= mean / k;
    f += p;
  }
  return k;
}

/** The value at share q (0 to 1) of a sorted list, read between neighbours. */
export function quantile(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (!n) return 0;
  const pos = (n - 1) * q;
  const i = Math.floor(pos);
  const frac = pos - i;
  const a = sorted[i]!;
  const b = sorted[Math.min(i + 1, n - 1)]!;
  return a + (b - a) * frac;
}
