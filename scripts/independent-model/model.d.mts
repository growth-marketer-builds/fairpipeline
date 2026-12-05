import type { Plan, Levers } from '../../src/engine/types.js';
export interface IndependentResult { pHit: number; mean: number; p10: number; p50: number; p90: number }
export function independentSimulate(plan: Plan, levers?: Levers[], opts?: { trials?: number; seed?: number; noise?: boolean }): IndependentResult;
export function exactMean(plan: Plan, levers?: Levers[]): number;
