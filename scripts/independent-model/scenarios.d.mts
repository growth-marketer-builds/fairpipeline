import type { Plan, Levers } from '../../src/engine/types.js';
export interface Case { id: string; plan: Plan; levers: Levers[]; hand?: number; why?: string; exact?: boolean }
export const CASES: Case[];
export const ORRINVALE: Plan;
