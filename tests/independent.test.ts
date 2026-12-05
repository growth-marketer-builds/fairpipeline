// The engine against a separate plain model (scripts/independent-model) that never imports it.
// Hand-worked cases must match exactly; plans with no team limit must match an exact average worked
// out with no random numbers; every case must match the independent simulation within a small margin.
import { describe, expect, it } from 'vitest';
import { simulate, stack } from '../src/engine/simulate.js';
import { exactMean, independentSimulate } from '../scripts/independent-model/model.mjs';
import { CASES, ORRINVALE } from '../scripts/independent-model/scenarios.mjs';
import { readFileSync } from 'node:fs';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';

const TRIALS = 12000;

describe('engine against the independent model', () => {
  it('covers at least ten cases', () => expect(CASES.length).toBeGreaterThanOrEqual(10));

  it('says how many cases it covers, correctly, in the README and the method', () => {
    for (const f of ['README.md', 'docs/method.md']) expect(readFileSync(f, 'utf8')).toContain(`${CASES.length} plans and what-ifs`);
  });

  it('uses the same example plan as the site', () => expect({ ...ORRINVALE, name: '' }).toEqual({ ...ORRINVALE_PLAN, name: '' }));

  for (const c of CASES) {
    it(`${c.id}${c.why ? `: ${c.why}` : ''}`, () => {
      const levers = stack(c.levers);
      if (c.hand !== undefined) {
        // Fixed inputs and no deal-by-deal chance: the answer is exact.
        const e = simulate(c.plan, levers, { trials: 20, noise: false });
        const i = independentSimulate(c.plan, c.levers, { trials: 20, noise: false });
        expect(e.mean).toBeCloseTo(c.hand, 4);
        expect(i.mean).toBeCloseTo(c.hand, 4);
        return;
      }
      const e = simulate(c.plan, levers, { trials: TRIALS, seed: 101 });
      const i = independentSimulate(c.plan, c.levers, { trials: TRIALS, seed: 202 });
      // Two separate random samples of the same plan: odds within 2.5 points; the average, P10, P50 and P90
      // within 3% of the middle result (a plan with few big deals moves in whole deals, so P10 is lumpy).
      expect(Math.abs(e.pHit - i.pHit) * 100).toBeLessThan(2.5);
      for (const k of ['mean', 'p10', 'p50', 'p90'] as const) expect(Math.abs(e[k] - i[k]) / i.p50).toBeLessThan(0.03);
      if (c.exact) {
        const exact = exactMean(c.plan, c.levers);
        expect(Math.abs(e.mean - exact) / exact).toBeLessThan(0.01);
        expect(Math.abs(i.mean - exact) / exact).toBeLessThan(0.01);
      }
    });
  }
});
