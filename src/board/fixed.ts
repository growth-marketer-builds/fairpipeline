// The board room with no AI key: challenges written by the code from the plan's own numbers, so the page
// works for everyone. Each one names a number, says how it is checked and offers a fix. They go through
// the same number check and evidence check as AI lines, and the tests hold them to it.
import { chanceShift, matters, money, monthName } from "../engine/format.js";
import { quantile } from "../engine/random.js";
import { LEVER_LABEL } from "../engine/sensitivity.js";
import { bestChannel, simulate, stack } from "../engine/simulate.js";
import type { Lever, Levers, Plan, SimResult, Swing } from "../engine/types.js";
import { about } from "./about.js";
import { buyerLoss, facts, type BoardContext } from "./context.js";
import { checkLine } from "./numbers.js";
import {
  applyFix,
  cautious,
  presetLevers,
  tryFix,
  verify,
  type Fix,
  type Objection,
  type PersonaId,
  type Say,
  type Verified,
} from "./evidence.js";

export function sayFor(plan: Plan): Say {
  const m = (v: number) => money(v, plan.currency);
  return {
    money: m,
    value: (input: Lever, v: number) =>
      input === "leadToOpp" || input === "oppToWin"
        ? `${Math.round(v * 100)}%`
        : input === "dealSize"
          ? m(v)
          : input === "daysToClose"
            ? `${Math.round(v)} days`
            : `${Math.round(v)} a month`,
  };
}

const p = (v: number) => `${Math.round(v * 100)}%`;
const repsWord = (n: number) => `${n} ${n === 1 ? "rep" : "reps"}`;

interface Gap {
  channel: string;
  name: string;
  /** opps: new opportunities a month, the plan's leads times its lead-to-opportunity rate. */
  input: "oppToWin" | "dealSize" | "daysToClose" | "opps";
  plan: number;
  file: number;
  /** How far the plan is on the hopeful side, as a share of the file's value. Negative means the plan is cautious. */
  hope: number;
  closed: number;
}

/** Where the plan is more hopeful than the visitor's own history, biggest first. */
export function historyGaps(ctx: BoardContext): Gap[] {
  const out: Gap[] = [];
  for (const c of ctx.plan.channels.filter((x) => x.on)) {
    const h = ctx.history[c.id];
    if (!h) continue;
    // A win rate or deal size is only a gap when the plan sits above the file's 80% band: inside it, the
    // difference could be chance. Days to close compares the middles, since its band is the spread of single deals.
    if (
      h.winRate !== null &&
      h.win &&
      h.won + h.lost >= 10 &&
      c.oppToWin.likely > h.win.high
    )
      out.push({
        channel: c.id,
        name: c.name,
        input: "oppToWin",
        plan: c.oppToWin.likely,
        file: h.winRate,
        hope: (c.oppToWin.likely - h.winRate) / Math.max(h.winRate, 0.01),
        closed: h.won + h.lost,
      });
    if (h.deal && h.won >= 5 && c.dealSize.likely > h.deal.high)
      out.push({
        channel: c.id,
        name: c.name,
        input: "dealSize",
        plan: c.dealSize.likely,
        file: h.deal.likely,
        hope: (c.dealSize.likely - h.deal.likely) / h.deal.likely,
        closed: h.won,
      });
    if (h.days && h.won >= 5)
      out.push({
        channel: c.id,
        name: c.name,
        input: "daysToClose",
        plan: c.daysToClose.likely,
        file: h.days.likely,
        hope: (h.days.likely - c.daysToClose.likely) / c.daysToClose.likely,
        closed: h.won,
      });
    // Volume: the plan's new opportunities a month against the file's, read like a win rate, above the file's 80% band.
    // Added after the 6 December audit: plans were 10 to 28% above their own files on volume and nothing said so.
    const opps = c.leads.likely * c.leadToOpp.likely;
    if (
      h.oppsPerMonth &&
      h.months >= 3 &&
      h.oppsPerMonth.likely > 0 &&
      opps > h.oppsPerMonth.high
    )
      out.push({
        channel: c.id,
        name: c.name,
        input: "opps",
        plan: opps,
        file: h.oppsPerMonth.likely,
        hope: (opps - h.oppsPerMonth.likely) / h.oppsPerMonth.likely,
        closed: h.months,
      });
  }
  return out.filter((g) => g.hope > 0.08).sort((a, b) => b.hope - a.hope);
}

function historyFix(ctx: BoardContext, g: Gap): { fix: Fix; fixLabel: string } {
  const h = ctx.history[g.channel]!;
  const say = sayFor(ctx.plan);
  // Too many opportunities a month is fixed by planning fewer leads, so the lead-to-opportunity rate stays as planned.
  if (g.input === "opps") {
    const c = ctx.plan.channels.find((x) => x.id === g.channel)!;
    const f = g.file / g.plan;
    const to = {
      low: c.leads.low * f,
      likely: c.leads.likely * f,
      high: c.leads.high * f,
    };
    return {
      fix: { kind: "range", channel: g.channel, input: "leads", to },
      fixLabel: `Use your history: about ${Math.round(g.file)} opportunities a month`,
    };
  }
  const label = `Use your history: ${say.value(g.input, g.file)}`;
  // A longer cycle than planned also delays the deals already in progress, so it is tried as slower deals.
  if (g.input === "daysToClose")
    return {
      fix: {
        kind: "levers",
        levers: {
          slower: [{ channel: g.channel, days: Math.round(g.file - g.plan) }],
        },
      },
      fixLabel: label,
    };
  const to = g.input === "oppToWin" ? h.win! : h.deal!;
  return {
    fix: { kind: "range", channel: g.channel, input: g.input, to },
    fixLabel: label,
  };
}

/**
 * The plan run again with every history gap closed: each win rate, deal size and cycle that is more hopeful
 * than the visitor's own file is set to the file. Null when there is no file or the plan sits inside it.
 */
export function onOwnHistory(
  ctx: BoardContext,
): { result: SimResult; changed: number } | null {
  const gaps = historyGaps(ctx);
  if (!gaps.length) return null;
  let plan = ctx.plan;
  const levers: Levers[] = [];
  for (const g of gaps) {
    const next = applyFix(plan, historyFix(ctx, g).fix);
    plan = next.plan;
    levers.push(next.levers);
  }
  return {
    result: simulate(plan, stack(levers), {
      trials: ctx.base.trials,
      seed: ctx.base.seed,
    }),
    changed: gaps.length,
  };
}

function gapObjection(
  ctx: BoardContext,
  g: Gap,
  persona: PersonaId,
): Objection {
  const say = sayFor(ctx.plan);
  if (g.input === "opps") {
    const c = ctx.plan.channels.find((x) => x.id === g.channel)!;
    return {
      persona,
      text: `You plan ${Math.round(c.leads.likely)} leads a month in ${g.name}, about ${Math.round(g.plan)} new opportunities a month. Your own file shows ${Math.round(g.file)} a month over ${g.closed} months. Where do the extra opportunities come from?`,
      check: {
        type: "input",
        channel: g.channel,
        input: "leads",
        value: c.leads.likely,
      },
      ...historyFix(ctx, g),
    };
  }
  const text =
    g.input === "oppToWin"
      ? `You plan a ${say.value(g.input, g.plan)} win rate for ${g.name}, but your own file shows ${say.value(g.input, g.file)} across ${g.closed} closed deals. Why will next year be better?`
      : g.input === "dealSize"
        ? `You plan ${say.value(g.input, g.plan)} deals in ${g.name}. Your won deals there were ${say.value(g.input, g.file)} on average. What changes?`
        : `You plan ${say.value(g.input, g.plan)} to close ${g.name} deals. Your won deals took ${say.value(g.input, g.file)} in the middle. At that pace, some of the money lands later than you think, deals already in progress included.`;
  return {
    persona,
    text,
    check: {
      type: "history",
      channel: g.channel,
      input: g.input,
      value: g.input === "oppToWin" ? Math.round(g.file * 100) : g.file,
    },
    ...historyFix(ctx, g),
  };
}

function driverObjection(
  ctx: BoardContext,
  s: Swing,
  persona: PersonaId,
  lead: string,
): Objection {
  const say = sayFor(ctx.plan);
  const c = ctx.plan.channels.find((x) => x.id === s.channel);
  if (s.input === "reps" || !c) {
    return {
      persona,
      text: `${lead ? `${lead} ` : ""}One rep fewer or one more moves your chance from ${p(s.pWorse)} to ${p(s.pBetter)}. Is hiring on track?`,
      check: { type: "driver", channel: "team", input: "reps" },
      fix: { kind: "reps", reps: Math.max(0, ctx.plan.team.reps - 1) },
      fixLabel: "Plan with one rep fewer",
    };
  }
  const input = s.input as Lever;
  const to = cautious(input, c[input]);
  return {
    persona,
    text: `${lead ? `${lead} ` : ""}${s.label} moves your chance more than almost anything: ${p(s.pWorse)} at ${say.value(input, s.worseValue)}, ${p(s.pBetter)} at ${say.value(input, s.betterValue)}. What makes you sure of ${say.value(input, c[input].likely)}?`,
    check: { type: "driver", channel: s.channel, input },
    fix: { kind: "range", channel: s.channel, input, to },
    fixLabel: `Plan more cautiously: ${say.value(input, to.likely)}, halfway to your ${input === "daysToClose" ? "high" : "low"}`,
  };
}

/** Two or three challenges per persona, from the numbers. */
export function fixedChallenges(ctx: BoardContext): Objection[] {
  const { plan, base } = ctx;
  const say = sayFor(plan);
  const out: Objection[] = [];
  const gaps = historyGaps(ctx);
  const sc = (id: string) => ctx.scenarios.find((s) => s.scenario.id === id);
  const top = ctx.swings.filter((s) => Math.abs(s.swing) >= 1);
  const best = plan.channels.find((c) => c.id === bestChannel(plan));
  const bestRev = base.channels.find((c) => c.id === best?.id);

  // CFO: history first, then the biggest driver, then the bad year.
  if (gaps[0]) out.push(gapObjection(ctx, gaps[0], "cfo"));
  if (top[0])
    out.push(
      driverObjection(ctx, top[0], "cfo", "One assumption carries this plan."),
    );
  out.push({
    persona: "cfo",
    text: `In a bad year (P10) you bring in ${say.money(base.p10)} against a ${say.money(plan.target)} target. Which costs do we hold back until we see which year we are in?`,
    check: { type: "result", metric: "p10", value: base.p10 },
    fix: { kind: "target", target: base.p10 },
    fixLabel: `See the odds with the target at P10`,
  });

  // CEO: the odds, then the reliance on one channel.
  const commit = quantile(base.totals, 0.2);
  const stretch = quantile(base.totals, 0.8);
  const odds = {
    type: "result",
    metric: "pHit",
    value: Math.round(base.pHit * 100),
  } as const;
  if (base.pHit >= 0.8) {
    out.push({
      persona: "ceo",
      text: `${p(base.pHit)} of possible years hit ${say.money(plan.target)}. That reads safe. Is the target too low? The stretch (P80) is ${say.money(stretch)}.`,
      check: odds,
      fix: { kind: "target", target: stretch },
      fixLabel: "See the odds with the stretch as the target",
    });
  } else if (base.pHit < 0.005) {
    out.push({
      persona: "ceo",
      text: `No possible year hits ${say.money(plan.target)}. Even a good year (P90) brings in ${say.money(base.p90)}. Change the plan or commit to ${say.money(commit)} (P20).`,
      check: { type: "result", metric: "p90", value: base.p90 },
      fix: { kind: "target", target: commit },
      fixLabel: "Commit to the P20 instead",
    });
  } else {
    out.push({
      persona: "ceo",
      text: `${p(base.pHit)} of possible years hit ${say.money(plan.target)}. Would you stake the year on that, or commit to ${say.money(commit)} (P20), which most possible years reach?`,
      check: odds,
      fix: { kind: "target", target: commit },
      fixLabel: "Commit to the P20 instead",
    });
  }
  const dry = sc("best-dries-up");
  if (best && bestRev && dry && matters(base, dry.result)) {
    out.push({
      persona: "ceo",
      text: `${best.name} brings ${p(bestRev.mean / Math.max(base.mean, 1))} of the new bookings. If it dries up for a quarter, ${chanceShift(base, dry.result, say.money)}. What is the backup?`,
      check: {
        type: "scenario",
        scenario: "best-dries-up",
        value: Math.round(dry.result.pHit * 100),
      },
      fix: { kind: "levers", levers: presetLevers("best-dries-up")! },
      fixLabel: "Run it: best channel off for a quarter",
    });
  }

  // Head of Sales: capacity, then cycle length.
  const cap = plan.team.reps * plan.team.oppsPerRep;
  if (plan.team.oppsPerRep > 0) {
    const reps = sc("two-reps");
    const over = base.overCapacity > 0.05;
    // Two more reps earn the line when they move the odds by a point, or the middle (P50) by 2% or more: at a 0% or
    // 100% chance the odds cannot move, so the middle decides. Over capacity in more than a quarter of months, the
    // Odds step already warns about the team, so the Head of Sales agrees with it. Otherwise capacity is not what
    // limits the plan, and the useful question is how far the team could shrink before it is.
    const p50Gain = reps
      ? (reps.result.p50 - base.p50) / Math.max(base.p50, 1)
      : 0;
    const helps =
      over &&
      (!reps ||
        reps.deltaPoints >= 1 ||
        p50Gain >= 0.02 ||
        base.overCapacity > 0.25);
    // A team over capacity in some months is only asked about one rep fewer; a team that stays under can be asked about up to three.
    const fewer = over ? 1 : Math.min(3, Math.max(1, plan.team.reps - 1));
    out.push({
      persona: "sales",
      text: helps
        ? `My ${repsWord(plan.team.reps)} can work about ${cap} opportunities a month, and the plan is over that in ${p(base.overCapacity)} of months. Deals we cannot work are deals we lose.`
        : over
          ? `My ${repsWord(plan.team.reps)} can work about ${cap} opportunities a month, and the plan is over that in ${p(base.overCapacity)} of months, which is the minority, and two more reps add little to the middle or the odds. Hiring is not the fix. The question for the board is whether one rep fewer would change much.`
          : `My ${repsWord(plan.team.reps)} can work about ${cap} opportunities a month, and the plan stays under that, so the team is not what limits it. The question for the board is how many reps we could lose before it does.`,
      check: {
        type: "result",
        metric: "overCapacity",
        value: Math.round(base.overCapacity * 100),
      },
      ...(helps
        ? {
            fix: { kind: "levers" as const, levers: presetLevers("two-reps")! },
            fixLabel: "Try two more reps",
          }
        : {
            fix: { kind: "reps" as const, reps: plan.team.reps - fewer },
            fixLabel: `Try it with ${fewer === 1 ? "one rep" : `${fewer === 2 ? "two" : "three"} reps`} fewer`,
          }),
    });
  }
  const slowGap = gaps.find((g) => g.input === "daysToClose");
  if (slowGap) out.push(gapObjection(ctx, slowGap, "sales"));
  else {
    const longer = sc("longer-cycle");
    if (longer && matters(base, longer.result))
      out.push({
        persona: "sales",
        text: `If every deal takes 30 days longer, ${chanceShift(base, longer.result, say.money)}. Procurement has been slower this year.`,
        check: {
          type: "scenario",
          scenario: "longer-cycle",
          value: Math.round(longer.result.pHit * 100),
        },
        fix: { kind: "levers", levers: presetLevers("longer-cycle")! },
        fixLabel: "Run it: 30 days longer",
      });
  }

  // Sceptical investor: the shock that hurts most, then the second driver.
  // Only a shock that matters earns the line, and the plan is only called thin when a bad year (P10) misses.
  const worst = [...ctx.scenarios]
    .filter(
      (s) =>
        s.scenario.id !== "best-dries-up" &&
        s.deltaPoints < 0 &&
        matters(base, s.result),
    )
    .sort((a, b) => a.deltaPoints - b.deltaPoints)[0];
  if (worst) {
    out.push({
      persona: "investor",
      text: `One surprise, "${worst.scenario.label.toLowerCase()}": ${chanceShift(base, worst.result, say.money)}. ${base.p10 < plan.target ? "That is a thin plan." : "The plan holds, but by less than it looks."}`,
      check: {
        type: "scenario",
        scenario: worst.scenario.id,
        value: Math.round(worst.result.pHit * 100),
      },
      fix: { kind: "levers", levers: worst.scenario.levers },
      fixLabel: `Run it: ${worst.scenario.label.toLowerCase()}`,
    });
  }
  if (top[1])
    out.push(
      driverObjection(ctx, top[1], "investor", "Your odds lean on one number."),
    );

  // The buyer: price, then how long they take to sign.
  const price = sc("price-up");
  if (price) {
    const rise = price.scenario.levers.priceRise ?? 0.1;
    const { likely, high } = buyerLoss(plan, rise);
    const pc = (x: number) => `${Math.round(x * 100)}%`;
    out.push({
      persona: "buyer",
      text: `Raise the price ${pc(rise)} and your plan has ${pc(likely)} fewer of us signing. Your chance then reads ${p(price.result.pHit)}. I would test it at ${pc(high)} fewer.`,
      check: {
        type: "scenario",
        scenario: "price-up",
        value: Math.round(price.result.pHit * 100),
      },
      fix: { kind: "levers", levers: { dealSizePct: rise, winRatePct: -high } },
      fixLabel: `Try it with ${pc(high)} fewer wins`,
    });
  }
  const slowest = [...plan.channels]
    .filter((c) => c.on)
    .sort((a, b) => b.daysToClose.likely - a.daysToClose.likely)[0];
  if (slowest) {
    const lastUseful = monthName(
      lastLeadMonth(plan, slowest.daysToClose.likely),
    );
    out.push({
      persona: "buyer",
      text: `You expect me to sign ${slowest.name} deals in ${Math.round(slowest.daysToClose.likely)} days. With legal and security review, I rarely do. Leads from after ${lastUseful} will not land in your period.`,
      check: {
        type: "input",
        channel: slowest.id,
        input: "daysToClose",
        value: slowest.daysToClose.likely,
      },
      fix: {
        kind: "levers",
        levers: { slower: [{ channel: slowest.id, days: 30 }] },
      },
      fixLabel: `Try ${slowest.name} 30 days longer`,
    });
  }
  return out;
}

/** The last month whose leads can still close inside the period, for a cycle of this many days. */
function lastLeadMonth(plan: Plan, days: number): string {
  const lag = Math.max(0, Math.floor(0.5 + days / 30.4375));
  const [y, m] = plan.startMonth.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + plan.months - 1 - lag;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export interface CfoRead {
  risky: Verified[];
  history: Verified[];
  /** Channel to fix first, with the reason and the fix. */
  fixFirst: Verified | null;
  questions: {
    q: string;
    a: Verified;
    /** True when the line is a prompt for the user to answer, not words to present as theirs. */ prompt?: boolean;
  }[];
  hasHistory: boolean;
}

/**
 * Puts "Riskiest:" on the first risky assumption still listed and "Also risky:" on the rest, so the list
 * reads right after lines the board already showed are taken out. Lines without a lead are left as they are.
 */
export function relabelRisky<T extends { text: string }>(xs: T[]): T[] {
  return xs.map((x, i) => {
    const bare = x.text.replace(/^(Riskiest|Also risky): /, "");
    if (bare === x.text) return x;
    return { ...x, text: `${i === 0 ? "Riskiest:" : "Also risky:"} ${bare}` };
  });
}

/** The sceptical CFO read: riskiest assumptions, the plan against history, what to fix first, and three board questions. */
export function cfoRead(ctx: BoardContext): CfoRead {
  const say = sayFor(ctx.plan);
  const v = (o: Objection) => verify(o, ctx, say);
  const top = ctx.swings.filter((s) => Math.abs(s.swing) >= 1).slice(0, 3);
  const risky = top.map((s, i) =>
    v(driverObjection(ctx, s, "cfo", i === 0 ? "Riskiest:" : "Also risky:")),
  );
  const gaps = historyGaps(ctx);
  const history = gaps.slice(0, 4).map((g) => v(gapObjection(ctx, g, "cfo")));
  const hasHistory = Object.keys(ctx.history).length > 0;

  // Fix first: the channel whose fix moves the odds most, among the history gaps and top drivers.
  const candidates = [
    ...gaps.slice(0, 4).map((g) => gapObjection(ctx, g, "cfo")),
    ...top.map((s) => driverObjection(ctx, s, "cfo", "")),
  ];
  let fixFirst: Verified | null = null;
  let bestMove = -1;
  for (const o of candidates) {
    if (!o.fix || o.check.type === "none") continue;
    const r = tryFix(ctx, o.fix);
    const move = Math.abs(r.after.pHit - r.before.pHit);
    if (move > bestMove) {
      bestMove = move;
      const name =
        ctx.plan.channels.find(
          (c) => "channel" in o.check && c.id === o.check.channel,
        )?.name ?? "the sales team";
      fixFirst = v({ ...o, text: `Fix ${name} first. ${o.text}` });
    }
  }

  const sc = [...ctx.scenarios].sort(
    (a, b) => a.deltaPoints - b.deltaPoints,
  )[0];
  const { base, plan } = ctx;
  const questions: CfoRead["questions"] = [
    {
      q: "How likely are we to hit the number?",
      a: v({
        persona: "cfo",
        text: `${p(base.pHit)} of possible years reach ${say.money(plan.target)}. The middle result is ${say.money(base.p50)}, and in a bad year (P10) we come in under ${say.money(base.p10)}.`,
        check: {
          type: "result",
          metric: "pHit",
          value: Math.round(base.pHit * 100),
        },
      }),
    },
  ];
  if (sc)
    questions.push({
      q: "What could knock us off course?",
      a: v({
        persona: "cfo",
        text: `The biggest single risk in our what-ifs is "${sc.scenario.label.toLowerCase()}": ${chanceShift(base, sc.result, say.money).replace(/^your/, "our")}.`,
        check: {
          type: "scenario",
          scenario: sc.scenario.id,
          value: Math.round(sc.result.pHit * 100),
        },
        fix: { kind: "levers", levers: sc.scenario.levers },
        fixLabel: "Run it",
      }),
    });
  if (fixFirst) {
    const name =
      fixFirst.check.type !== "none" && "channel" in fixFirst.check
        ? (plan.channels.find(
            (c) =>
              "channel" in fixFirst!.check && c.id === fixFirst!.check.channel,
          )?.name ?? "the team")
        : "the team";
    const input = "input" in fixFirst.check ? fixFirst.check.input : null;
    const what =
      input && input !== "reps"
        ? LEVER_LABEL[input as Lever].toLowerCase()
        : "hiring";
    const c = fixFirst.check;
    const quoted =
      c.type === "history"
        ? c.input === "oppToWin"
          ? `${Math.round(c.value)}%`
          : say.value(c.input, c.value)
        : null;
    // A prompt for the user to answer, never a commitment written in their voice.
    questions.push({
      q: "What are you doing about it?",
      prompt: true,
      a: v({
        persona: "cfo",
        text: quoted
          ? `Write what you will change, and how you will report it. The ${what} in ${name} is the fix that moves the chance most. In ${name}, our own deals show ${quoted}.`
          : `Write what you will change, and how you will report it. This is the fix that moves the chance most: ${what === "hiring" ? "hiring" : `the ${what}`} in ${name}.`,
        check: fixFirst.check,
        fix: fixFirst.fix,
        fixLabel: fixFirst.fixLabel,
      }),
    });
  }
  return { risky, history, fixFirst, questions, hasHistory };
}

/**
 * Your answer to a challenge, checked without an AI key: each number it quotes is matched against the plan, the same
 * way the board's own lines are, so a made-up number is caught before the meeting.
 */
export function answerCheck(ctx: BoardContext, text: string): string {
  const r = checkLine(text, facts(ctx), (f) => about(text, f.label, ctx.plan));
  if (!r.matched.length && !r.unknown.length)
    return "Your answer quotes no numbers, so there is nothing to check against your plan. The board will want one.";
  const join = (xs: string[]) =>
    xs.length < 3
      ? xs.join(" and ")
      : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  const parts: string[] = [];
  if (r.matched.length)
    parts.push(
      `${join(r.matched.map((m) => `${m.raw} (${m.label})`))} ${r.matched.length === 1 ? "matches" : "match"} your plan`,
    );
  if (r.unknown.length)
    parts.push(
      `${join(r.unknown)} ${r.unknown.length === 1 ? "is not a number" : "are not numbers"} in your plan, so expect the board to ask where ${r.unknown.length === 1 ? "it comes" : "they come"} from`,
    );
  const out = parts.join(". ");
  return `${out[0]!.toUpperCase()}${out.slice(1)}.`;
}
