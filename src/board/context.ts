// Everything the board room can quote: the plan, its results, the what-ifs, what moves the odds, and the
// visitor's own history. The list of facts is what the number check allows.
import type { ChannelHistory } from '../csv/history.js';
import { LEVER_LABEL } from '../engine/sensitivity.js';
import { bestChannel, priceLossOf } from '../engine/simulate.js';
import { quantile, triangularMean } from '../engine/random.js';
import { PRESETS, type ScenarioResult } from '../engine/scenarios.js';
import type { Lever, Plan, SimResult, Swing } from '../engine/types.js';
import type { Fact } from './numbers.js';

export interface BoardContext {
  plan: Plan;
  base: SimResult;
  scenarios: ScenarioResult[];
  swings: Swing[];
  /** History per plan channel id, from the visitor's CSV. Empty when there is no file. */
  history: Record<string, ChannelHistory>;
}

/**
 * How many fewer wins a price rise brings in the plan (the likely price loss), and the harder case the buyer
 * asks you to try: the high end of the price loss, or half as much again when the plan gives no spread.
 */
export function buyerLoss(plan: Plan, rise: number): { likely: number; high: number } {
  const loss = priceLossOf(plan);
  const likely = Math.min(1, loss.likely * rise);
  const high = Math.min(0.9, Math.max(loss.high, loss.likely * 1.5) * rise);
  return { likely, high: Math.max(high, likely) };
}

/** An input as people read it: rates as whole percents, money and days as they are. */
export const shown = (input: Lever, v: number) => (input === 'leadToOpp' || input === 'oppToWin' ? v * 100 : v);
export const unitOf = (input: Lever): Fact['unit'] => (input === 'leadToOpp' || input === 'oppToWin' ? 'pct' : input === 'dealSize' ? 'money' : input === 'daysToClose' ? 'days' : 'count');

export function facts(ctx: BoardContext): Fact[] {
  const { plan, base } = ctx;
  const out: Fact[] = [];
  const add = (value: number, unit: Fact['unit'], label: string) => Number.isFinite(value) && out.push({ value, unit, label });
  add(plan.target, 'money', 'your target');
  add(plan.months, 'months', 'months in the period');
  add(plan.months, 'count', 'months in the period');
  add(plan.team.reps, 'count', 'sales reps');
  add(plan.channels.filter((c) => c.on).length, 'count', 'channels in the plan');
  add(plan.team.oppsPerRep, 'count', 'opportunities one rep can work a month');
  add(plan.team.reps * plan.team.oppsPerRep, 'count', 'opportunities the team can work a month');
  add(plan.team.rampMonths, 'months', 'ramp-up months for a new rep');
  add(base.pHit * 100, 'pct', 'chance of hitting the target');
  add(100 - base.pHit * 100, 'pct', 'chance of missing the target');
  add(base.p10, 'money', 'P10 result');
  add(base.p50, 'money', 'P50 result');
  add(base.p90, 'money', 'P90 result');
  // "One year in ten brings in $6.4M or less (P10)": the shares that define P10 and P90.
  for (const k of ['P10', 'P90'] as const) {
    add(10, 'pct', `share of years beyond the ${k} result`);
    add(90, 'pct', `share of years inside the ${k} result`);
  }
  add(base.trials, 'count', 'possible years played out from the plan (runs)');
  // "The middle 80% of runs land between the P10 and the P90", "the commit, which 80% of runs reach".
  add(80, 'pct', 'share of possible years between the P10 and P90 results');
  add(80, 'pct', 'share of possible years that reach the P20 result, the commit');
  if (plan.months % 3 === 0) add(plan.months / 3, 'count', 'quarters in the period');
  add(quantile(base.totals, 0.2), 'money', 'P20 result, the commit');
  add(quantile(base.totals, 0.8), 'money', 'P80 result, the stretch');
  add(base.mean, 'money', 'average result');
  add(plan.target - base.p10, 'money', 'gap from P10 to the target');
  add(Math.abs(base.p50 - plan.target), 'money', 'gap from P50 to the target');
  add(base.spend, 'money', 'spend in the period');
  add(base.spend / plan.months, 'money', 'spend per month');
  add(base.wins, 'count', 'won deals in the period');
  add(base.overCapacity * 100, 'pct', 'months with more opportunities than the team can work');
  if (base.spend > 0) add(base.mean / base.spend, 'count', 'new bookings per unit of spend');
  let opps = 0;
  for (const c of plan.channels.filter((x) => x.on)) {
    for (const input of ['leads', 'leadToOpp', 'oppToWin', 'dealSize', 'daysToClose'] as Lever[]) {
      for (const k of ['low', 'likely', 'high'] as const) add(shown(input, c[input][k]), unitOf(input), `${LEVER_LABEL[input].toLowerCase()} in ${c.name} (${k})`);
    }
    for (const k of ['low', 'likely', 'high'] as const) add(c.spend[k], 'money', `spend per month in ${c.name} (${k})`);
    const o = triangularMean(c.leads.low, c.leads.likely, c.leads.high) * triangularMean(c.leadToOpp.low, c.leadToOpp.likely, c.leadToOpp.high);
    opps += o;
    add(o, 'count', `opportunities a month from ${c.name}`);
    add(c.leads.likely * c.leadToOpp.likely, 'count', `likely opportunities a month from ${c.name}`);
    const r = base.channels.find((x) => x.id === c.id);
    if (r) {
      add(r.mean, 'money', `new bookings from ${c.name}`);
      add(base.mean > 0 ? (r.mean / base.mean) * 100 : 0, 'pct', `share of new bookings from ${c.name}`);
      add(r.wins, 'count', `won deals from ${c.name}`);
      add(r.spend, 'money', `spend on ${c.name} in the period`);
    }
  }
  add(opps, 'count', 'opportunities a month in total');
  for (const m of base.monthly) {
    add(m.mean, 'money', `average bookings landing in ${m.month}`);
    add(m.p50, 'money', `P50 bookings landing in ${m.month}`);
  }
  for (const s of ctx.scenarios) {
    add(s.result.pHit * 100, 'pct', `chance after "${s.scenario.label}"`);
    add(Math.abs(s.deltaPoints), 'points', `change in chance after "${s.scenario.label}"`);
    add(s.result.p50, 'money', `P50 after "${s.scenario.label}"`);
    add(s.result.p10, 'money', `P10 after "${s.scenario.label}"`);
    add(Math.abs(base.p50 - s.result.p50), 'money', `P50 change after "${s.scenario.label}"`);
  }
  // The numbers inside each what-if, read from its levers, so a renamed or custom what-if stays checked.
  for (const { scenario: { label, levers: l } } of ctx.scenarios) {
    if (l.spendPct) add(Math.abs(l.spendPct) * 100, 'pct', `spend change in "${label}"`);
    if (l.leadsPct) add(Math.abs(l.leadsPct) * 100, 'pct', `leads change in "${label}"`);
    if (l.dealSizePct) add(Math.abs(l.dealSizePct) * 100, 'pct', `deal size change in "${label}"`);
    if (l.winRatePct) add(Math.abs(l.winRatePct) * 100, 'pct', `win rate change in "${label}"`);
    if (l.cycleDays) add(Math.abs(l.cycleDays), 'days', `longer cycle in "${label}"`);
    if (l.extraReps) add(Math.abs(l.extraReps), 'count', `reps in "${label}"`);
    for (const x of l.slower ?? []) add(x.days, 'days', `slower channel in "${label}"`);
    for (const x of l.pause ?? []) add(x.months, 'months', `months off in "${label}"`);
    if (l.priceRise) {
      const { likely, high } = buyerLoss(plan, l.priceRise);
      add(l.priceRise * 100, 'pct', `price rise in "${label}"`);
      add(likely * 100, 'pct', `fewer wins at the higher price in "${label}"`);
      add(high * 100, 'pct', `fewer wins at the higher price, harder case, in "${label}"`);
    }
  }
  for (const s of ctx.swings) {
    add(s.pWorse * 100, 'pct', `chance with ${s.label.toLowerCase()} at the worse end`);
    add(s.pBetter * 100, 'pct', `chance with ${s.label.toLowerCase()} at the better end`);
    add(Math.abs(s.swing), 'points', `swing from ${s.label.toLowerCase()}`);
    if (s.input !== 'reps') {
      add(shown(s.input, s.worseValue), unitOf(s.input), `${s.label.toLowerCase()}, worse end`);
      add(shown(s.input, s.betterValue), unitOf(s.input), `${s.label.toLowerCase()}, better end`);
    }
  }
  for (const [id, h] of Object.entries(ctx.history)) {
    const c = plan.channels.find((x) => x.id === id);
    if (!c) continue;
    add(h.deals, 'count', `deals in your file for ${c.name}`);
    add(h.won, 'count', `won deals in your file for ${c.name}`);
    add(h.lost, 'count', `lost deals in your file for ${c.name}`);
    add(h.won + h.lost, 'count', `closed deals in your file for ${c.name}`);
    if (h.winRate !== null) {
      add(h.winRate * 100, 'pct', `win rate in your file for ${c.name}`);
      add(100 - h.winRate * 100, 'pct', `share of closed deals lost in your file for ${c.name}`);
      add(Math.abs(h.winRate - c.oppToWin.likely) * 100, 'points', `gap between plan and file win rate for ${c.name}`);
    }
    if (h.deal) {
      add(h.deal.likely, 'money', `middle deal size in your file for ${c.name}`);
      add(h.deal.low, 'money', `low deal size in your file for ${c.name}`);
      add(h.deal.high, 'money', `high deal size in your file for ${c.name}`);
    }
    if (h.days) {
      add(h.days.likely, 'days', `middle days to close in your file for ${c.name}`);
      add(Math.abs(h.days.likely - c.daysToClose.likely), 'days', `gap in days to close for ${c.name}`);
    }
    if (h.oppsPerMonth) add(h.oppsPerMonth.likely, 'count', `opportunities a month in your file for ${c.name}`);
  }
  return out;
}

/** The fact sheet sent to the AI: ids it may point at, and the numbers it may quote. */
export function factSheet(ctx: BoardContext, money: (v: number) => string): string {
  // Plan and channel names are the visitor's own text: each sits between <<< and >>> so it reads as data.
  const fence = (t: string) => `<<<${t.replace(/<<<|>>>/g, '')}>>>`;
  const { plan, base } = ctx;
  const pctS = (v: number) => `${Math.round(v * 100)}%`;
  const lines: string[] = [];
  lines.push(`Plan: ${fence(plan.name)}. Target ${money(plan.target)} of new bookings (first-year value of new deals) in ${plan.months} months from ${plan.startMonth}. Channels already running before the period: ${plan.alreadyRunning ? 'yes' : 'no'}.`);
  lines.push(`Team: ${plan.team.reps} ${plan.team.reps === 1 ? 'rep' : 'reps'}, each can work ${plan.team.oppsPerRep} new opportunities a month; new reps take ${plan.team.rampMonths} months to ramp.`);
  lines.push(`Result: ${pctS(base.pHit)} chance of hitting the target. P10 ${money(base.p10)}, P50 ${money(base.p50)}, P90 ${money(base.p90)}, average ${money(base.mean)}. Spend ${money(base.spend)}. Months over team capacity: ${pctS(base.overCapacity)}.`);
  lines.push('Channels (id: values as low / likely / high per month):');
  for (const c of plan.channels.filter((x) => x.on)) {
    const r = base.channels.find((x) => x.id === c.id);
    const f = (input: Lever, k: 'low' | 'likely' | 'high') => {
      const v = c[input][k];
      return input === 'leadToOpp' || input === 'oppToWin' ? pctS(v) : input === 'dealSize' ? money(v) : String(Math.round(v));
    };
    const tri = (input: Lever) => `${f(input, 'low')} / ${f(input, 'likely')} / ${f(input, 'high')}`;
    lines.push(
      `- ${c.id} ${fence(c.name)}: leads ${tri('leads')}; lead to opportunity ${tri('leadToOpp')}; win rate ${tri('oppToWin')}; deal size ${tri('dealSize')}; days to close ${tri('daysToClose')}; spend ${money(c.spend.likely)} a month; new bookings in period ${money(r?.mean ?? 0)} (${pctS(base.mean > 0 ? (r?.mean ?? 0) / base.mean : 0)} of total).`,
    );
  }
  lines.push('What-ifs (id: chance after, change):');
  for (const s of ctx.scenarios) lines.push(`- ${s.scenario.id} ${fence(s.scenario.label)}: ${pctS(s.result.pHit)} (${Math.round(s.deltaPoints)} points), P50 ${money(s.result.p50)}.`);
  lines.push('What moves the odds most (channel id, input id: chance at worse end to better end):');
  for (const s of ctx.swings.slice(0, 6)) lines.push(`- ${s.channel}, ${s.input}: ${pctS(s.pWorse)} to ${pctS(s.pBetter)} (${fence(s.label)}).`);
  const hist = Object.entries(ctx.history);
  if (hist.length) {
    lines.push("The visitor's own CRM history (channel id: what really happened):");
    for (const [id, h] of hist) {
      lines.push(
        `- ${id}: ${h.deals} deals, ${h.won} won, ${h.lost} lost${h.winRate !== null ? `, win rate ${pctS(h.winRate)}` : ''}${h.deal ? `, middle deal ${money(h.deal.likely)}` : ''}${h.days ? `, middle days to close ${Math.round(h.days.likely)}` : ''}.`,
      );
    }
  } else lines.push('No CRM history was added.');
  lines.push(`The best channel (most new bookings) is ${bestChannel(plan) ?? 'none'}. Preset what-if ids: ${PRESETS.map((p) => p.id).join(', ')}.`);
  return lines.join('\n');
}
