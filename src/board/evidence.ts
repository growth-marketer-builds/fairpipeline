// Evidence-bound objections. A board member's challenge counts only when the code can check it: the
// number it names is recomputed, compared with the visitor's own history, or the what-if it implies is
// run again. Checked challenges show with the result of the check. Anything the code cannot check is
// shown greyed out as an opinion. A line quoting a number that is not in the plan is dropped.
//
// Every challenge can carry a fix: the change to the assumption it targets. "Try the fix" applies it,
// runs the plan again with the same random runs, and shows the odds before and after.
import { chanceShift } from '../engine/format.js';
import { LEVER_LABEL } from '../engine/sensitivity.js';
import { simulate, stack } from '../engine/simulate.js';
import { PRESETS } from '../engine/scenarios.js';
import type { Lever, Levers, Plan, Range, SimResult } from '../engine/types.js';
import { facts, shown, unitOf, type BoardContext } from './context.js';
import { about, topics } from './about.js';
import { checkLine, matchFact, quotedNumbers, type Fact } from './numbers.js';

export type PersonaId = 'cfo' | 'ceo' | 'sales' | 'investor' | 'buyer';

export const PERSONAS: { id: PersonaId; name: string; cares: string }[] = [
  { id: 'cfo', name: 'CFO', cares: 'Cash, risk and whether the numbers match what really happened.' },
  { id: 'ceo', name: 'CEO', cares: 'Whether the plan is safe to commit to, and what it leans on.' },
  { id: 'sales', name: 'Head of Sales', cares: 'Whether the team can work the deals, and how long deals take.' },
  { id: 'investor', name: 'Sceptical investor', cares: 'The bad year, and what one surprise would do.' },
  { id: 'buyer', name: 'The buyer', cares: 'Price, and how long it really takes to sign.' },
];

export type Metric = 'pHit' | 'p10' | 'p50' | 'p90' | 'mean' | 'overCapacity' | 'spend' | 'wins';

export type Check =
  /** The plan's own input: the value quoted is the low, likely or high in the plan. */
  | { type: 'input'; channel: string; input: Lever; value: number }
  /** The visitor's history: the value quoted is what the file shows for this channel. */
  | { type: 'history'; channel: string; input: 'oppToWin' | 'dealSize' | 'daysToClose'; value: number }
  /** A what-if: the chance quoted (whole percent) is what the plan gives after it. */
  | { type: 'scenario'; scenario: string; value: number }
  /** A result of the plan. Shares as whole percents, money as money. */
  | { type: 'result'; metric: Metric; value: number }
  /** One of the inputs that moves the odds most (top three). */
  | { type: 'driver'; channel: string; input: Lever | 'reps' }
  | { type: 'none' };

export type Fix =
  | { kind: 'range'; channel: string; input: Lever; to: Range }
  | { kind: 'reps'; reps: number }
  | { kind: 'target'; target: number }
  | { kind: 'levers'; levers: Levers };

export interface Objection {
  persona: PersonaId;
  text: string;
  check: Check;
  fix?: Fix;
  /** Short label for the fix button, such as "Use your history: 19%". */
  fixLabel?: string;
  /** Written by the AI. Lines the page writes from the numbers are not. */
  ai?: boolean;
}

/** What a line's check points at, so the same challenge is not shown twice. */
export function checkKey(c: Check): string {
  switch (c.type) {
    case 'input':
    case 'history':
    case 'driver':
      return `${c.channel}:${c.input}`;
    case 'scenario':
      return `s:${c.scenario}`;
    case 'result':
      return `r:${c.metric}`;
    default:
      return '';
  }
}

export type Status = 'checked' | 'opinion' | 'dropped';

export interface Verified extends Objection {
  status: Status;
  /** The result of the check, in plain words, when it passed. */
  evidence?: string;
  /** Why it is an opinion or was dropped. */
  why?: string;
}

const METRIC_LABEL: Record<Metric, string> = {
  pHit: 'chance of hitting the target',
  p10: 'P10 result',
  p50: 'P50 result',
  p90: 'P90 result',
  mean: 'average result',
  overCapacity: 'share of months over team capacity',
  spend: 'spend in the period',
  wins: 'won deals in the period',
};

const isShare = (m: Metric) => m === 'pHit' || m === 'overCapacity';

/** How close a quoted value must be to count as the same number. */
function near(unit: Fact['unit'], quoted: number, actual: number): boolean {
  const d = Math.abs(quoted - actual);
  if (unit === 'pct' || unit === 'points') return d <= 1.01;
  if (unit === 'money') return d <= Math.max(0.02 * Math.abs(actual), 1);
  if (unit === 'days') return d <= Math.max(2, 0.03 * actual);
  return d <= Math.max(1, 0.03 * Math.abs(actual));
}

export type Say = { money: (v: number) => string; value: (input: Lever, v: number) => string };

/** Checks one objection against the model. */
export function verify(o: Objection, ctx: BoardContext, say: Say, allowed: Fact[] = facts(ctx)): Verified {
  const text = o.text.trim();
  if (!text) return { ...o, status: 'dropped', why: 'Empty line.' };
  const line = checkLine(text, allowed, (f) => about(text, f.label, ctx.plan));
  if (!line.ok) return { ...o, status: 'dropped', why: `Quotes ${line.unknown.join(', ')}, which is not a number in your plan for what the line talks about.` };
  const opinion = (why: string): Verified => ({ ...o, status: 'opinion', why });
  const v = checkOne(o, ctx, say, opinion);
  if (v.status !== 'checked') return v;
  if (line.loose.length) return opinion(`The line also claims "${line.loose[0]}", which no number in your plan can check.`);
  // A check only vouches for a line that names what it checked and quotes the number it checked.
  const miss = bindsTo(text, o.check, ctx) ?? turnsAround(text, o.check);
  return miss ? opinion(miss) : v;
}

/** Words that turn a checked number into a different claim when they sit in the same clause before it. */
const TURN_CLAUSE = /\b(?:not|never|no longer|isn't|aren't|wasn't|won't|doesn't|don't|can't|cannot|nowhere near|far from|short of|falls? short|miss(?:es|ed|ing)?|fail(?:s|ed|ing)?|lose|losing|opposite|instead of|rather than)\b/i;
/** Words that change the claim when they come right before the number: "more than 75%" is not "75%". */
const TURN_NEXT = /\b(?:more than|less than|fewer than|over|under|above|below|at least|at most|nearly|almost|up to|beyond|exceeds?|tops?)\s*(?:the\s+|a\s+|an\s+)?$/i;

/** Why a line that passed its check still says something other than the checked number, or null. */
function turnsAround(text: string, c: Check): string | null {
  if (c.type === 'driver' || c.type === 'none') return null;
  const value = 'value' in c ? c.value : NaN;
  for (const q of quotedNumbers(text)) {
    if (!(Math.abs(q.value - value) <= Math.max(1.01, q.halfStep, 0.025 * Math.abs(value)))) continue;
    const at = text.indexOf(q.raw);
    if (at < 0) continue;
    const before = text.slice(0, at);
    const clause = before.slice(Math.max(before.lastIndexOf('.'), before.lastIndexOf(';'), before.lastIndexOf(':'), before.lastIndexOf(','), -1) + 1);
    if (TURN_CLAUSE.test(clause)) return `The line turns the checked number around ("${clause.match(TURN_CLAUSE)![0]}"), so the badge would vouch for a different claim.`;
    if (TURN_NEXT.test(before)) return `The line says "${before.match(TURN_NEXT)![0].trim()}" the checked number, which is a different claim from the number itself.`;
  }
  return null;
}

const SUBJECT: Record<Metric, string[]> = {
  pHit: ['chance'],
  p10: ['p10'],
  p50: ['p50'],
  p90: ['p90'],
  mean: ['mean'],
  overCapacity: ['capacity', 'reps', 'opps'],
  spend: ['spend'],
  wins: ['win', 'deal'],
};
const INPUT_SUBJECT: Record<string, string[]> = { leads: ['leads'], leadToOpp: ['opps', 'leads', 'win'], oppToWin: ['win'], dealSize: ['deal'], daysToClose: ['days'], spend: ['spend'], reps: ['reps'] };

/** Why a passed check does not vouch for this line, or null when it does. */
function bindsTo(text: string, c: Check, ctx: BoardContext): string | null {
  const t = topics(text, ctx.plan);
  if ('channel' in c && c.channel !== 'team' && !t.has(`ch:${c.channel}`)) return 'The check passed, but the line does not name the channel it checked.';
  const need = c.type === 'result' ? SUBJECT[c.metric] : c.type === 'scenario' ? ['chance'] : 'input' in c ? INPUT_SUBJECT[c.input] ?? [] : [];
  if (need.length && !need.some((k) => t.has(k))) return 'The check passed, but the line talks about something else.';
  if (c.type === 'driver' || c.type === 'none') return null;
  const unit: Fact['unit'] =
    c.type === 'scenario' ? 'pct' : c.type === 'result' ? (isShare(c.metric) ? 'pct' : c.metric === 'wins' ? 'count' : 'money') : unitOf(c.input as Lever);
  const own: Fact = { value: c.value, unit, label: 'the checked number' };
  if (!quotedNumbers(text).some((q) => matchFact(q, [own]))) return 'The check passed, but the line does not quote the number it checked.';
  return null;
}

function checkOne(o: Objection, ctx: BoardContext, say: Say, opinion: (why: string) => Verified): Verified {
  const c = o.check;
  const ch = 'channel' in c ? ctx.plan.channels.find((x) => x.id === c.channel && x.on) : undefined;
  switch (c.type) {
    case 'input': {
      if (!ch) return opinion('It names a channel that is not in the plan.');
      const r = ch[c.input];
      const hit = (['likely', 'low', 'high'] as const).find((k) => near(unitOf(c.input), c.value, shown(c.input, r[k])));
      if (!hit) return opinion(`The plan's ${LEVER_LABEL[c.input].toLowerCase()} for ${ch.name} is not ${c.value}.`);
      return { ...o, status: 'checked', evidence: `Checked: your plan's ${hit} ${LEVER_LABEL[c.input].toLowerCase()} for ${ch.name} is ${say.value(c.input, r[hit])}.` };
    }
    case 'history': {
      if (!ch) return opinion('It names a channel that is not in the plan.');
      const h = ctx.history[ch.id];
      if (!h) return opinion(`There is no history for ${ch.name}. Add a CRM export to check it.`);
      const actual = c.input === 'oppToWin' ? h.winRate : c.input === 'dealSize' ? h.deal?.likely : h.days?.likely;
      if (actual === null || actual === undefined) return opinion(`Your file has too few closed ${ch.name} deals to check this.`);
      if (!near(unitOf(c.input), c.value, shown(c.input, actual))) return opinion(`Your file shows ${say.value(c.input, actual)} for ${ch.name}, not ${c.value}.`);
      const closed = h.won + h.lost;
      return {
        ...o,
        status: 'checked',
        evidence: `Checked against your file: ${say.value(c.input, actual)} across ${c.input === 'oppToWin' ? `${closed} closed` : `${h.won} won`} ${ch.name} deals. Your plan says ${say.value(c.input, ch[c.input].likely)}.`,
      };
    }
    case 'scenario': {
      const s = ctx.scenarios.find((x) => x.scenario.id === c.scenario);
      if (!s) return opinion('It names a what-if that was not run.');
      if (!near('pct', c.value, s.result.pHit * 100)) return opinion(`"${s.scenario.label}" gives ${Math.round(s.result.pHit * 100)}%, not ${c.value}%.`);
      return { ...o, status: 'checked', evidence: `Checked by running it: with "${s.scenario.label}", ${chanceShift(ctx.base, s.result, say.money)}.` };
    }
    case 'result': {
      const raw = ctx.base[c.metric];
      const actual = isShare(c.metric) ? raw * 100 : raw;
      const unit: Fact['unit'] = isShare(c.metric) ? 'pct' : c.metric === 'wins' ? 'count' : 'money';
      if (!near(unit, c.value, actual)) return opinion(`The plan's ${METRIC_LABEL[c.metric]} is not ${c.value}.`);
      const v = isShare(c.metric) ? `${Math.round(actual)}%` : unit === 'money' ? say.money(actual) : String(Math.round(actual));
      return { ...o, status: 'checked', evidence: `Checked: the plan's ${METRIC_LABEL[c.metric]} is ${v}.` };
    }
    case 'driver': {
      const i = ctx.swings.findIndex((s) => s.channel === c.channel && s.input === c.input);
      if (i < 0 || i > 2) return opinion('That is not one of the three inputs that move your odds most.');
      const s = ctx.swings[i]!;
      return { ...o, status: 'checked', evidence: `Checked: ${s.label} is number ${i + 1} on the list of what moves your odds, from ${Math.round(s.pWorse * 100)}% to ${Math.round(s.pBetter * 100)}%.` };
    }
    default:
      return opinion('It does not point at a number the plan can check.');
  }
}

const clampRange = (input: Lever, r: Range): Range => {
  const max = input === 'leadToOpp' || input === 'oppToWin' ? 1 : Infinity;
  const v = [r.low, r.likely, r.high].map((x) => Math.min(max, Math.max(0, Number.isFinite(x) ? x : 0))).sort((a, b) => a - b) as [number, number, number];
  return { low: v[0], likely: v[1], high: v[2] };
};

/** The plan and what-ifs with a fix applied. The plan given is never changed. */
export function applyFix(plan: Plan, fix: Fix): { plan: Plan; levers: Levers } {
  const next: Plan = JSON.parse(JSON.stringify(plan)) as Plan;
  switch (fix.kind) {
    case 'range': {
      const c = next.channels.find((x) => x.id === fix.channel);
      if (c) c[fix.input] = clampRange(fix.input, fix.to);
      return { plan: next, levers: {} };
    }
    case 'reps':
      next.team.reps = Math.max(0, Math.round(fix.reps));
      return { plan: next, levers: {} };
    case 'target':
      next.target = Math.max(0, fix.target);
      return { plan: next, levers: {} };
    case 'levers':
      return { plan: next, levers: stack([fix.levers]) };
  }
}

/** A fix is usable when it points at something in the plan and stays in bounds. */
export function fixIsValid(plan: Plan, fix: Fix | undefined): fix is Fix {
  if (!fix) return false;
  if (fix.kind === 'range') return plan.channels.some((c) => c.id === fix.channel && c.on) && [fix.to.low, fix.to.likely, fix.to.high].every((v) => Number.isFinite(v) && v >= 0);
  if (fix.kind === 'reps') return Number.isFinite(fix.reps) && fix.reps >= 0 && fix.reps <= 500;
  if (fix.kind === 'target') return Number.isFinite(fix.target) && fix.target > 0;
  const l = fix.levers;
  return Object.values(l).every((v) => v === undefined || Array.isArray(v) || (typeof v === 'number' && Number.isFinite(v)));
}

export interface FixResult {
  before: SimResult;
  after: SimResult;
}

/** Applies a fix and runs the plan again with the same random runs as before. */
export function tryFix(ctx: BoardContext, fix: Fix): FixResult {
  const { plan, levers } = applyFix(ctx.plan, fix);
  const after = simulate(plan, levers, { trials: ctx.base.trials, seed: ctx.base.seed });
  return { before: ctx.base, after };
}

/** A cautious version of a range: the likely moves halfway to the worse end. */
export function cautious(input: Lever, r: Range): Range {
  if (input === 'daysToClose') return { low: r.likely, likely: (r.likely + r.high) / 2, high: r.high };
  return { low: r.low, likely: (r.low + r.likely) / 2, high: r.likely };
}

/** The levers of a preset what-if, by id. */
export const presetLevers = (id: string): Levers | null => PRESETS.find((p) => p.id === id)?.levers ?? null;
