// How numbers are written on screen. The number check on AI lines reads numbers back the same way.
import type { Plan } from './types.js';

const SYMBOL: Record<Plan['currency'], string> = { USD: '$', GBP: '£', EUR: '€' };

export const currencySymbol = (c: Plan['currency']) => SYMBOL[c];

/** Short money, one style throughout: $4.2M, $850K, $8.5K, $950. */
export function money(v: number, currency: Plan['currency'] = 'USD'): string {
  const s = SYMBOL[currency];
  const a = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (a >= 999_500) return `${sign}${s}${trim((a / 1e6).toFixed(a >= 1e7 ? 1 : 2))}M`;
  if (a >= 9_950) return `${sign}${s}${Math.round(a / 1e3)}K`;
  if (a >= 1e3) return `${sign}${s}${trim((a / 1e3).toFixed(1))}K`;
  return `${sign}${s}${Math.round(a).toLocaleString('en-US')}`;
}

/** Full money: $4,213,400. */
export const moneyFull = (v: number, currency: Plan['currency'] = 'USD') => `${v < 0 ? '-' : ''}${SYMBOL[currency]}${Math.round(Math.abs(v)).toLocaleString('en-US')}`;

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

/** A signed change in points: "-31 points". */
export const points = (d: number) => `${d > 0 ? '+' : d < 0 ? '-' : ''}${Math.abs(Math.round(d))} points`;
