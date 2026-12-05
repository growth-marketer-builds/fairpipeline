// Runs every case through the engine and the independent model and prints both, side by side.
// `npm run independent`. The same comparison runs as a test in tests/independent.test.ts.
import { simulate, stack } from '../../src/engine/simulate.js';
import type { Plan } from '../../src/engine/types.js';
import { exactMean, independentSimulate } from './model.mjs';
import { CASES } from './scenarios.mjs';

const fmt = (v: number) => Math.round(v).toLocaleString('en-US').padStart(12);
console.log(`${'case'.padEnd(20)} ${'engine odds'.padStart(11)} ${'indep odds'.padStart(11)} ${'engine P50'.padStart(12)} ${'indep P50'.padStart(12)} ${'engine mean'.padStart(12)} ${'check mean'.padStart(12)}`);
for (const c of CASES) {
  const plan = c.plan as Plan;
  const e = simulate(plan, stack(c.levers), { trials: 20000, seed: 11, noise: c.hand === undefined });
  const i = independentSimulate(plan, c.levers, { trials: 20000, seed: 5, noise: c.hand === undefined });
  const check = c.hand ?? (c.exact ? exactMean(plan, c.levers) : i.mean);
  console.log(`${c.id.padEnd(20)} ${(e.pHit * 100).toFixed(1).padStart(10)}% ${(i.pHit * 100).toFixed(1).padStart(10)}% ${fmt(e.p50)} ${fmt(i.p50)} ${fmt(e.mean)} ${fmt(check)}`);
}
