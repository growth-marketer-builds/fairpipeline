// How numbers are written on screen. The number check on AI lines reads numbers back the same way.
import type { Plan } from './types.js';

const SYMBOL: Record<Plan['currency'], string> = { USD: '$', GBP: '£', EUR: '€' };

export const currencySymbol = (c: Plan['currency']) => SYMBOL[c];

/** Short money, one style throughout: $1.2T, $1.2B, $4.2M, $850K, $8.5K, $950. */
export function money(v: number, currency: Plan['currency'] = 'USD'): string {
  const s = SYMBOL[currency];
  const a = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  // Never exponent notation, never "NaN" or "Infinity": anything past a thousand trillion reads as "999T+".
  if (!Number.isFinite(a) || a >= 999_950_000_000_000_000) return `${sign}${s}999T+`;
  if (a >= 999_950_000_000) return `${sign}${s}${trim((a / 1e12).toFixed(a >= 1e13 ? 1 : 2))}T`;
  if (a >= 999_950_000) return `${sign}${s}${trim((a / 1e9).toFixed(a >= 1e10 ? 1 : 2))}B`;
  if (a >= 999_500) return `${sign}${s}${trim((a / 1e6).toFixed(a >= 1e7 ? 1 : 2))}M`;
  if (a >= 9_950) return `${sign}${s}${Math.round(a / 1e3)}K`;
  if (a >= 1e3) return `${sign}${s}${trim((a / 1e3).toFixed(1))}K`;
  return `${sign}${s}${Math.round(a).toLocaleString('en-US')}`;
}

/** Full money: $4,213,400. */
export const moneyFull = (v: number, currency: Plan['currency'] = 'USD') =>
  Number.isFinite(v) && Math.abs(v) < 1e21 ? `${v < 0 ? '-' : ''}${SYMBOL[currency]}${Math.round(Math.abs(v)).toLocaleString('en-US')}` : `${SYMBOL[currency]}999T+`;

const trim = (s: string) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

/** A share from 0 to 1 as a whole percent: 0.642 is "64%". */
export const pct = (v: number) => `${Math.round(v * 100)}%`;

/** A rate from 0 to 1 with one decimal when small: 0.065 is "6.5%". */
export const rate = (v: number) => {
  const p = Math.round(v * 1000) / 10;
  return `${p < 10 && !Number.isInteger(p) ? p.toFixed(1) : Math.round(p)}%`;
};

export const count = (v: number) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : trim(v.toFixed(v < 10 ? 1 : 0)));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2027-03" as "March 2027", or "Mar" when short. */
export function monthName(ym: string, short = false): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const name = MONTHS[m - 1] ?? '';
  return short ? name.slice(0, 3) : `${name} ${y}`;
}

/** "72% to 41%" style change in odds. */
export const oddsChange = (from: number, to: number) => `${pct(from)} to ${pct(to)}`;

/** A plan's result, before or after a change. */
export interface Outcome {
  pHit: number;
  p50: number;
}

/**
 * A change in the chance, never "100% to 100%": when no run or every run hits the target before and after, the
 * middle (P50) carries the change instead.
 */
export function chanceShift(from: Outcome, to: Outcome, m: (v: number) => string): string {
  const a = Math.round(from.pHit * 100);
  const b = Math.round(to.pHit * 100);
  if (a === b && (a === 0 || a === 100)) return `${a ? 'every possible year still hits the target' : 'still no possible year hits the target'} (a ${a}% chance), and the middle (P50) goes from ${m(from.p50)} to ${m(to.p50)}`;
  return a === b ? `your chance stays at ${a}%` : `your chance goes from ${a}% to ${b}%`;
}

/** Whether a change is big enough to raise with the board: 3 points of chance, or 3% of the middle (P50). */
export const matters = (from: Outcome, to: Outcome) => Math.abs(to.pHit - from.pHit) * 100 >= 3 || Math.abs(to.p50 - from.p50) >= 0.03 * Math.max(from.p50, 1);

/** "1 deal", "2 deals": the count with the right form of the word. Pass the plural when it is not just an added "s". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** A signed change in points: "-31 points", "+1 point". */
export const points = (d: number) => `${d > 0 ? '+' : d < 0 ? '-' : ''}${plural(Math.abs(Math.round(d)), 'point')}`;

/**
 * Payback: the months of gross profit the deals a channel wins take to cover the spend that won them. Deal size is
 * first-year value, so a year of gross profit is bookings times margin. Null with no bookings or no margin.
 */
export function paybackMonths(spend: number, bookings: number, grossMargin: number): number | null {
  if (bookings <= 0 || grossMargin <= 0) return null;
  return (12 * Math.max(0, spend)) / (bookings * grossMargin);
}
