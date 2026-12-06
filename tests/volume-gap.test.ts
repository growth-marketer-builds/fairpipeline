import { describe, expect, it } from "vitest";
import { historyGaps, fixedChallenges } from "../src/board/fixed.js";
import { type BoardContext } from "../src/board/context.js";
import {
  guessColumns,
  readDeals,
  summarise,
  defaultTargets,
} from "../src/csv/history.js";
import { parseCsv } from "../src/csv/read.js";
import { orrinvaleDealsCsv } from "../src/samples/deals.js";
import { ORRINVALE_PLAN } from "../src/samples/orrinvale.js";
import { simulate } from "../src/engine/simulate.js";
import { PRESETS, runEach } from "../src/engine/scenarios.js";
import { sensitivity } from "../src/engine/sensitivity.js";

// From the 6 December 2026 audit: the history challenge compared win rate, deal size and cycle, but never volume,
// so a plan 10 to 28% above its own file on new opportunities a month passed without a word.

const plan = ORRINVALE_PLAN;
const base = simulate(plan, {}, { trials: 4000 });
const rows = parseCsv(orrinvaleDealsCsv());
const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
const t = defaultTargets(plan, hs);
const history = Object.fromEntries(
  hs
    .filter((h) => plan.channels.some((c) => c.id === t[h.source]))
    .map((h) => [t[h.source]!, h]),
);
const ctx: BoardContext = {
  plan,
  base,
  scenarios: runEach(plan, PRESETS, base),
  swings: sensitivity(plan, base, 1000),
  history,
};

describe("volume against your own history", () => {
  it("flags a plan with more new opportunities a month than the file shows", () => {
    const opps = historyGaps(ctx).filter((g) => g.input === "opps");
    expect(opps.map((g) => g.name).sort()).toEqual([
      "Events",
      "Outbound",
      "Paid search",
      "Partners",
    ]);
    for (const g of opps) expect(g.plan).toBeGreaterThan(g.file);
  });

  it("stays quiet when the plan is inside the file", () => {
    const lower = {
      ...plan,
      channels: plan.channels.map((c) => ({
        ...c,
        leads: {
          low: c.leads.low * 0.7,
          likely: c.leads.likely * 0.7,
          high: c.leads.high * 0.7,
        },
      })),
    };
    expect(
      historyGaps({ ...ctx, plan: lower }).filter((g) => g.input === "opps"),
    ).toEqual([]);
  });

  it("offers fewer leads, not a lower conversion rate, as the fix", () => {
    const events = historyGaps(ctx).find(
      (g) => g.input === "opps" && g.name === "Events",
    )!;
    expect(events).toBeDefined();
    const all = fixedChallenges(ctx);
    expect(
      all.every(
        (o) =>
          !/leads a month in Events/.test(o.text) ||
          (o.fix?.kind === "range" && o.fix.input === "leads"),
      ),
    ).toBe(true);
  });
});
