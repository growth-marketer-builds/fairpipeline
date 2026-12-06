// The biggest numbers a box accepts, so a typing slip such as 1e308 never reaches the engine or a chart.
import type { SimResult } from './types.js';

export const LIMITS = {
  /** Any money box: $1 trillion. */
  money: 1_000_000_000_000,
  /** Leads or people a month. */
  count: 1_000_000,
  /** Days to close. */
  days: 1000,
  /** Sales reps. */
  reps: 10_000,
  /** New opportunities one rep can work a month. */
  oppsPerRep: 1000,
  /** Months before a new rep works a full load. */
  rampMonths: 60,
  /** What one rep costs a month. */
  repCost: 1_000_000,
} as const;

const n = (v: number) => v.toLocaleString('en-US');

/** The plain message beside a number box: what it takes, in words. */
export const rangeMessage = (min: number, max: number) => `Use a number from ${n(min)} to ${n(max)}.`;

export type BoxRead = { ok: true; value: number } | { ok: false; why: string };

/**
 * Reads what a number box holds. `raw` is the text, `badInput` is true when the browser could not read it as a
 * number at all. An empty box reads as 0.
 */
export function readBox(raw: string, min: number, max: number, badInput = false): BoxRead {
  const text = raw.trim();
  const v = text === '' ? (badInput ? Number.NaN : 0) : Number(text);
  if (!Number.isFinite(v) || v < min || v > max) return { ok: false, why: rangeMessage(min, max) };
  return { ok: true, value: v };
}

/** Whether every number a result carries is a real number, so nothing infinite or missing is drawn. */
export function resultIsFinite(r: SimResult): boolean {
  const flat = [r.pHit, r.p10, r.p50, r.p90, r.mean, r.spend, r.wins, r.overCapacity];
  const band = (b: { p10: number; p50: number; p90: number }) => [b.p10, b.p50, b.p90];
  return [
    ...flat,
    ...r.totals,
    ...r.monthly.flatMap((m) => [m.mean, m.p50, ...band(m.soFar)]),
    ...r.channels.flatMap((c) => [c.mean, c.spend, c.wins]),
  ].every(Number.isFinite);
}
