// Making, checking and tidying plans: new channels from a template, and a loaded file brought into shape.
import { LIMITS, rangeMessage } from './limits.js';
import type { Channel, ChannelKind, Plan, Range } from './types.js';

export const KIND_LABEL: Record<ChannelKind, string> = {
  'paid-search': 'Paid search',
  events: 'Events',
  partners: 'Partners',
  outbound: 'Outbound',
  content: 'Content',
  custom: 'Custom',
};

const r = (low: number, likely: number, high: number): Range => ({ low, likely, high });

/** Starting values for a new channel, so nobody faces an empty form. Change any of them. */
export function channelTemplate(kind: ChannelKind, id: string, name = KIND_LABEL[kind]): Channel {
  const base = {
    'paid-search': { spend: r(20000, 25000, 30000), paid: true, leads: r(150, 200, 250), leadToOpp: r(0.08, 0.12, 0.15), oppToWin: r(0.15, 0.2, 0.25), dealSize: r(12000, 15000, 20000), daysToClose: r(45, 60, 90) },
    events: { spend: r(15000, 20000, 30000), paid: true, leads: r(40, 60, 90), leadToOpp: r(0.15, 0.22, 0.3), oppToWin: r(0.2, 0.25, 0.3), dealSize: r(20000, 25000, 35000), daysToClose: r(60, 90, 120) },
    partners: { spend: r(3000, 5000, 8000), paid: false, leads: r(15, 25, 35), leadToOpp: r(0.25, 0.35, 0.45), oppToWin: r(0.25, 0.3, 0.38), dealSize: r(20000, 28000, 38000), daysToClose: r(45, 75, 110) },
    outbound: { spend: r(10000, 12000, 15000), paid: false, leads: r(80, 120, 160), leadToOpp: r(0.05, 0.08, 0.11), oppToWin: r(0.12, 0.16, 0.2), dealSize: r(15000, 20000, 26000), daysToClose: r(60, 90, 120) },
    content: { spend: r(5000, 8000, 10000), paid: false, leads: r(100, 150, 200), leadToOpp: r(0.04, 0.06, 0.08), oppToWin: r(0.18, 0.22, 0.28), dealSize: r(10000, 13000, 17000), daysToClose: r(40, 60, 90) },
    custom: { spend: r(5000, 10000, 15000), paid: true, leads: r(30, 50, 70), leadToOpp: r(0.1, 0.15, 0.2), oppToWin: r(0.15, 0.2, 0.25), dealSize: r(10000, 15000, 20000), daysToClose: r(45, 60, 90) },
  }[kind];
  return { id, name, kind, on: true, ...base };
}

export function blankPlan(): Plan {
  return {
    version: 1,
    name: 'My plan',
    currency: 'USD',
    startMonth: nextJanuary(),
    months: 12,
    target: 3400000,
    alreadyRunning: true,
    market: 0.5,
    priceLoss: { low: 0.5, likely: 1, high: 1.5 },
    team: { reps: 6, oppsPerRep: 15, rampMonths: 3 },
    channels: (['paid-search', 'events', 'partners', 'outbound', 'content'] as ChannelKind[]).map((k, i) => channelTemplate(k, `c${i + 1}`)),
  };
}

function nextJanuary(now = new Date()): string {
  return `${now.getFullYear() + 1}-01`;
}

const num = (x: unknown, fallback: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() && Number.isFinite(Number(x)) ? Number(x) : fallback);

/** Puts the three numbers in order and keeps them in bounds. */
export function tidyRange(x: unknown, fallback: Range, min = 0, max: number = LIMITS.money): Range {
  const o = (x ?? {}) as Partial<Record<keyof Range, unknown>>;
  const vals = [num(o.low, fallback.low), num(o.likely, fallback.likely), num(o.high, fallback.high)].map((v) => Math.min(max, Math.max(min, v)));
  const [low, likely, high] = vals.sort((a, b) => a - b) as [number, number, number];
  return { low, likely, high };
}

/** Problems with a plan that would make the answer meaningless, in plain words. Empty when the plan can run. */
export function planProblems(plan: Plan): string[] {
  const out: string[] = [];
  if (!(plan.target > 0)) out.push('Add a new bookings target above zero.');
  if (!(plan.months >= 1 && plan.months <= 36)) out.push('The period needs to be between 1 and 36 months.');
  if (!/^\d{4}-\d{2}$/.test(plan.startMonth)) out.push('Pick the month the period starts.');
  if (!plan.channels.some((c) => c.on)) out.push('Switch on at least one channel.');
  for (const c of plan.channels.filter((x) => x.on)) {
    if (!c.name.trim()) out.push('Every channel needs a name.');
    if (c.leadToOpp.high > 1 || c.oppToWin.high > 1) out.push(`${c.name}: rates cannot be above 100%.`);
    if (!(c.dealSize.likely > 0)) out.push(`${c.name}: the deal size needs to be above zero.`);
    const RANGE_NAMES: [keyof Channel, string][] = [['spend', 'spend'], ['leads', 'leads'], ['leadToOpp', 'lead to opportunity'], ['oppToWin', 'win rate'], ['dealSize', 'deal size'], ['daysToClose', 'days to close']];
    for (const [k, label] of RANGE_NAMES) {
      const r = c[k] as Range;
      if (r.low > r.likely || r.likely > r.high) out.push(`${c.name}: put the ${label} numbers in order, lowest first, then likely, then highest.`);
    }
    if (c.growth !== undefined && Math.abs(c.growth) > 0.2) out.push(`${c.name}: monthly growth needs to be between -20% and 20%.`);
  }
  const big = (v: number | undefined, max: number) => v !== undefined && !(v <= max);
  const t = plan.team;
  if (big(plan.target, LIMITS.money)) out.push(`The target is too big. ${rangeMessage(0, LIMITS.money)}`);
  if (big(t.reps, LIMITS.reps) || big(t.oppsPerRep, LIMITS.oppsPerRep) || big(t.rampMonths, LIMITS.rampMonths) || big(t.costPerRep, LIMITS.repCost)) out.push('A sales team number is too big. Check the team boxes.');
  for (const c of plan.channels.filter((x) => x.on)) {
    const over = ([['spend', LIMITS.money], ['leads', LIMITS.count], ['dealSize', LIMITS.money], ['daysToClose', LIMITS.days]] as const).some(([k, max]) => big(c[k].high, max));
    if (over) out.push(`${c.name}: a number is too big. Check the spend, leads, deal size and days to close.`);
  }
  if (plan.team.reps <= 0 && plan.team.oppsPerRep > 0) out.push('Add at least one sales rep, or set opportunities per rep to 0 for no limit.');
  return out;
}

/** Reads a saved plan file, keeping what it can and filling the rest from a blank plan. */
export function readPlan(json: unknown): Plan {
  const o = (json ?? {}) as Record<string, unknown>;
  if (typeof o !== 'object' || !Array.isArray(o.channels)) throw new Error('This file is not a FairPipeline plan.');
  const b = blankPlan();
  const team = (o.team ?? {}) as Record<string, unknown>;
  const currency = o.currency === 'GBP' || o.currency === 'EUR' ? o.currency : 'USD';
  const kinds = Object.keys(KIND_LABEL) as ChannelKind[];
  const channels = (o.channels as unknown[]).slice(0, 20).map((x, i): Channel => {
    const c = (x ?? {}) as Record<string, unknown>;
    const kind = kinds.includes(c.kind as ChannelKind) ? (c.kind as ChannelKind) : 'custom';
    const t = channelTemplate(kind, typeof c.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(c.id) ? c.id : `c${i + 1}`);
    return {
      id: t.id,
      name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 60) : t.name,
      kind,
      on: c.on !== false,
      paid: typeof c.paid === 'boolean' ? c.paid : t.paid,
      spend: tidyRange(c.spend, t.spend),
      leads: tidyRange(c.leads, t.leads, 0, LIMITS.count),
      leadToOpp: tidyRange(c.leadToOpp, t.leadToOpp, 0, 1),
      oppToWin: tidyRange(c.oppToWin, t.oppToWin, 0, 1),
      dealSize: tidyRange(c.dealSize, t.dealSize),
      daysToClose: tidyRange(c.daysToClose, t.daysToClose, 0, LIMITS.days),
      ...(c.growth !== undefined && num(c.growth, 0) !== 0 ? { growth: Math.min(0.2, Math.max(-0.2, num(c.growth, 0))) } : {}),
    };
  });
  const ids = new Set<string>();
  for (const c of channels) {
    let id = c.id;
    for (let k = 2; ids.has(id); k++) id = `${c.id}-${k}`;
    c.id = id;
    ids.add(id);
  }
  return {
    version: 1,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : b.name,
    currency,
    startMonth: typeof o.startMonth === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(o.startMonth) ? o.startMonth : b.startMonth,
    months: Math.round(Math.min(36, Math.max(1, num(o.months, b.months)))),
    target: Math.min(LIMITS.money, Math.max(0, num(o.target, b.target))),
    alreadyRunning: o.alreadyRunning !== false,
    ...(o.grossMargin !== undefined && num(o.grossMargin, 0) > 0 ? { grossMargin: Math.min(1, num(o.grossMargin, 0)) } : {}),
    market: Math.min(0.9, Math.max(0, num(o.market, 0.5))),
    priceLoss: tidyRange(o.priceLoss, { low: 0.5, likely: 1, high: 1.5 }, 0, 5),
    team: {
      reps: Math.round(Math.min(LIMITS.reps, Math.max(0, num(team.reps, b.team.reps)))),
      oppsPerRep: Math.min(LIMITS.oppsPerRep, Math.max(0, num(team.oppsPerRep, b.team.oppsPerRep))),
      rampMonths: Math.round(Math.min(LIMITS.rampMonths, Math.max(0, num(team.rampMonths, b.team.rampMonths)))),
      ...(team.costPerRep !== undefined ? { costPerRep: Math.min(LIMITS.repCost, Math.max(0, num(team.costPerRep, 0))) } : {}),
    },
    channels,
  };
}
