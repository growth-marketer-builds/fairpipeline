// "What moves the odds most": hold one input at its P10, then at its P90, with everything else still
// ranging, and see how far the chance of hitting the target moves. The same random runs are used each
// time, so the only difference is the input being held. The biggest swings are the assumptions to check.
import { triangular } from './random.js';
import { LEVERS, simulate } from './simulate.js';
import type { Lever, Plan, SimResult, Swing } from './types.js';

export const LEVER_LABEL: Record<Lever, string> = {
  leads: 'Leads per month',
  leadToOpp: 'Lead to opportunity rate',
  oppToWin: 'Win rate',
  dealSize: 'Deal size',
  daysToClose: 'Days to close',
};

/** The runs, one input at a time, so the page can pause between them and stay responsive. */
export function* sensitivitySteps(plan: Plan, base: SimResult, trials = 4000): Generator<void, Swing[]> {
  const opts = { trials, seed: base.seed };
  const out: Swing[] = [];
  for (const c of plan.channels.filter((x) => x.on)) {
    for (const input of LEVERS) {
      const r = c[input];
      if (r.high <= r.low) continue;
      // Held at the P10 and P90 of the range, not its edges, which the range gives almost no weight.
      // For days to close, the high end is the worse one.
      const p10 = triangular(0.1, r.low, r.likely, r.high);
      const p90 = triangular(0.9, r.low, r.likely, r.high);
      const [worseValue, betterValue] = input === 'daysToClose' ? [p90, p10] : [p10, p90];
      const worse = simulate(plan, {}, { ...opts, fix: { channel: c.id, input, value: worseValue } });
      const better = simulate(plan, {}, { ...opts, fix: { channel: c.id, input, value: betterValue } });
      yield;
      out.push({
        channel: c.id,
        channelName: c.name,
        input,
        label: `${LEVER_LABEL[input]} in ${c.name}`,
        worseValue,
        betterValue,
        pWorse: worse.pHit,
        pBetter: better.pHit,
        p50Worse: worse.p50,
        p50Better: better.p50,
        swing: (better.pHit - worse.pHit) * 100,
      });
    }
  }
  if (plan.team.oppsPerRep > 0 && plan.team.reps > 0) {
    const worse = simulate(plan, {}, { ...opts, repsDelta: -1 });
    const better = simulate(plan, {}, { ...opts, repsDelta: 1 });
    out.push({
      channel: 'team',
      channelName: 'Sales team',
      input: 'reps',
      label: 'Sales reps, one fewer or one more',
      worseValue: plan.team.reps - 1,
      betterValue: plan.team.reps + 1,
      pWorse: worse.pHit,
      pBetter: better.pHit,
      p50Worse: worse.p50,
      p50Better: better.p50,
      swing: (better.pHit - worse.pHit) * 100,
    });
  }
  return sortSwings(out);
}

export function sensitivity(plan: Plan, base: SimResult, trials = 4000): Swing[] {
  const it = sensitivitySteps(plan, base, trials);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

function sortSwings(out: Swing[]): Swing[] {
  // Sort by the swing in odds; when the odds barely move (a plan far above or below target), by the swing in the middle result.
  return out.sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing) || Math.abs(b.p50Better - b.p50Worse) - Math.abs(a.p50Better - a.p50Worse));
}
