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
  const miss = bindsTo(text, o.check, ctx) ?? turnsAround(text, o.check, ctx);
  return miss ? opinion(miss) : v;
}

/** Words that turn a checked number into a different claim when they sit in its clause, before or after it. */
const TURN_CLAUSE = new RegExp(
  String.raw`\b(?:not|never|no longer|isn't|aren't|wasn't|won't|doesn't|don't|can't|cannot|nowhere near` +
    String.raw`|far from|short of|falls? short|miss(?:es|ed|ing)?|fail(?:s|ed|ing)?|lose|loses|losing|lost` +
    String.raw`|opposite|instead of|rather than|hardly|barely|scarcely|anything but|costs? (?:you|us))\b`,
  'i',
);
/** Words that change the claim when they come right before the number: "more than 75%" is not "75%". */
const TURN_NEXT = new RegExp(
  String.raw`\b(?:more than|less than|fewer than|over|under|above|below|at least|at most|nearly|almost|up to` +
    String.raw`|beyond|exceeds?|tops?|(?:far |well |much )?` +
    String.raw`(?:greater|higher|lower|bigger|smaller|better|worse) than|north of|south of|upwards of` +
    String.raw`|in excess of|shy of|well over|well under)\s*(?:the\s+|a\s+|an\s+)?$`,
  'i',
);
/** A number written as a change rather than a level: "falls by 75%", "down 22%". */
const CHANGE_BEFORE = /\b(?:by|down|up|cut|raised|lowered)\s+(?:about\s+|around\s+|roughly\s+|some\s+)?$/i;
/** After the number: "22% lower", "95 days fewer", "75% per quarter", "$6.4M a month". */
const CHANGE_AFTER = /^\s*(?:lower|higher|fewer|more|less|smaller|bigger|longer|shorter|quicker|faster|slower|better|worse)\b/i;
const RATE_AFTER = /^\s*(?:(?:a|per|each|every)\s+(?:month|quarter|week|day)|monthly|quarterly|weekly)\b/i;
/** A condition that makes the number about a different plan from the one checked. */
const CONDITION = new RegExp(
  String.raw`\b(?:without|after|if|even if|even with|with (?:\w+\s+){0,2}(?:more|fewer|less|extra|another|no)` +
    String.raw`|once|unless|assuming|provided|last (?:year|quarter|month)|next (?:year|quarter|month)` +
    String.raw`|in a (?:bad|good|weak|strong) year|in a (?:downturn|recession)|stretch|P80|P20)\b`,
  'i',
);
/** A rank against other channels or plans, which no single check can test. */
const RANK = new RegExp(
  String.raw`\b(?:lowest|highest|best|worst|biggest|smallest|largest|fastest|slowest|quickest|strongest` +
    String.raw`|weakest|cheapest|priciest|every other|any other|all (?:the )?other)\b` +
    String.raw`|\b(?:quicker|faster|slower|better|worse|higher|lower|bigger|smaller|more|less) than ` +
    String.raw`(?:every|any|all|the rest)\b`,
  'i',
);
const UP = /\b(?:rises?|rising|rose|climbs?|climbing|improves?|improving|grows?|growing|goes up|up to|jumps?|increases?|lifts?)\b/i;
const DOWN = /\b(?:falls?|falling|fell|drops?|dropping|dropped|slips?|slipping|sinks?|sank|decreases?|shrinks?|goes down|down to|worsens?|slides?)\b/i;
const SAME_WORDS = /\b(?:unchanged|still|stays?|holds?(?: at)?|no change|flat|the same|steady)\b/i;
const ABOVE_TARGET = /\b(?:above|over|ahead of|beats?|clears?|exceeds?|more than|higher than|past)\s+(?:the\s+|your\s+|our\s+|its\s+)?(?:target|goal)\b/i;
const BELOW_TARGET = /\b(?:below|under|short of|miss(?:es)?|less than|lower than|behind)\s+(?:the\s+|your\s+|our\s+|its\s+)?(?:target|goal)\b/i;
const ABOVE_PLAN = /\b(?:ahead of|above|higher than|better than|beats?|more than|over)\s+(?:the\s+|your\s+|our\s+)?plan\b/i;
const BELOW_PLAN = /\b(?:behind|below|lower than|worse than|under|less than|short of)\s+(?:the\s+|your\s+|our\s+)?plan\b/i;
const SAME_PLAN = /\b(?:same as|in line with|matches|equal to|level with|on)\s+(?:the\s+|your\s+|our\s+)?plan\b/i;

/** The sentence and the clause around a position: clauses end at punctuation and at "so", "but", "which", "and". */
function around(text: string, at: number, len: number): { sentence: string; clause: string; before: string; after: string } {
  const sStart = Math.max(...['.', '?', '!'].map((p) => text.lastIndexOf(p, at - 1))) + 1;
  const ends = ['.', '?', '!'].map((p) => text.indexOf(p, at + len)).filter((i) => i >= 0);
  const sEnd = ends.length ? Math.min(...ends) : text.length;
  const sentence = text.slice(sStart, sEnd);
  const rel = at - sStart;
  const head = sentence.slice(0, rel);
  const tail = sentence.slice(rel + len);
  const cut = /[,;:()]|\b(?:so|(?<!anything )but|which|and|while|though|although|because)\b/gi;
  const heads = [...head.matchAll(cut)];
  const from = heads.length ? heads[heads.length - 1]!.index! + heads[heads.length - 1]![0].length : 0;
  const stop = cut.exec(tail);
  const to = stop ? stop.index : tail.length;
  return { sentence, clause: head.slice(from) + sentence.slice(rel, rel + len) + tail.slice(0, to), before: head.slice(from), after: tail.slice(0, to) };
}

/**
 * Why a line that passed its check still says something other than the checked number, or null. The check
 * reads numbers and the words around them, not meaning, so it catches common ways of turning a number
 * around and, where the plan has the facts, checks a stated direction or comparison against them.
 */
function turnsAround(text: string, c: Check, ctx: BoardContext): string | null {
  if (c.type === 'none') return null;
  if (c.type === 'driver') {
    // "The biggest lever" is a claim about first place, not the top three.
    if (/\b(?:biggest|largest|most|top|number one|first)\b/i.test(text) && ctx.swings.findIndex((s) => s.channel === c.channel && s.input === c.input) !== 0) return 'The line calls it the biggest, but it is not first on the list of what moves your odds.';
    return null;
  }
  const value = c.value;
  for (const q of quotedNumbers(text)) {
    if (!(Math.abs(q.value - value) <= Math.max(1.01, q.halfStep, 0.025 * Math.abs(value)))) continue;
    const at = text.indexOf(q.raw);
    if (at < 0) continue;
    const { sentence, clause, before, after } = around(text, at, q.raw.length);
    const turn = TURN_CLAUSE.exec(clause);
    if (turn) return `The line turns the checked number around ("${turn[0]}"), so the badge would vouch for a different claim.`;
    const next = TURN_NEXT.exec(text.slice(0, at));
    if (next) return `The line says "${next[0].trim()}" the checked number, which is a different claim from the number itself.`;
    if (CHANGE_BEFORE.test(text.slice(0, at)) || CHANGE_AFTER.test(after)) return 'The line gives the checked number as a change, and the check is of a level.';
    if (c.type !== 'input' && RATE_AFTER.test(after)) return 'The line gives the checked number per month or per quarter, which is not how the plan measures it.';
    const rank = RANK.exec(sentence);
    if (c.type === 'scenario') {
      const s = ctx.scenarios.find((x) => x.scenario.id === c.scenario);
      // "The biggest risk in the what-ifs" is checked: it must be the what-if that leaves the lowest chance.
      if (rank) {
        const worst = Math.min(...ctx.scenarios.map((x) => x.result.pHit));
        if (!/\b(?:biggest|largest|worst)\b/i.test(rank[0]) || !s || s.result.pHit > worst) return `The line ranks the what-if ("${rank[0]}"), and it is not the worst of the ones run.`;
      }
      const diff = s ? Math.round(s.result.pHit * 100) - Math.round(ctx.base.pHit * 100) : 0;
      const says = SAME_WORDS.test(before) ? 0 : UP.test(sentence) ? 1 : DOWN.test(sentence) ? -1 : SAME_WORDS.test(sentence) ? 0 : null;
      if (says !== null && Math.sign(diff) !== says) return `The line says the chance ${says > 0 ? 'rises' : says < 0 ? 'falls' : 'stays the same'}, but the what-if moves it ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'not at all'}.`;
      continue;
    }
    if (rank) return `The line ranks the number ("${rank[0]}"), which the check does not test.`;
    const own = c.type === 'result' && (c.metric === 'p10' ? /\bin a (?:bad|weak) year\b|\bP10\b/gi : c.metric === 'p90' ? /\bin a (?:good|strong) year\b|\bP90\b/gi : null);
    const cond = CONDITION.exec(own ? sentence.replace(own, ' ') : sentence);
    if (cond) return `The line adds a condition ("${cond[0]}"), so the number it quotes is for a different plan from the one checked.`;
    if (c.type === 'result' && (c.metric === 'p10' || c.metric === 'p50' || c.metric === 'p90' || c.metric === 'mean')) {
      const v = ctx.base[c.metric];
      if (ABOVE_TARGET.test(sentence) && v < ctx.plan.target) return 'The line says this is above the target, and it is below it.';
      if (BELOW_TARGET.test(sentence) && v >= ctx.plan.target) return 'The line says this is below the target, and it is not.';
    }
    if (c.type === 'history') {
      const ch = ctx.plan.channels.find((x) => x.id === c.channel);
      const h = ctx.history[c.channel];
      const actual = h && (c.input === 'oppToWin' ? h.winRate : c.input === 'dealSize' ? h.deal?.likely : h.days?.likely);
      if (ch && actual !== null && actual !== undefined) {
        const plan = shown(c.input, ch[c.input].likely);
        const file = shown(c.input, actual);
        const same = near(unitOf(c.input), file, plan);
        if (SAME_PLAN.test(sentence) && !same) return 'The line says your file matches the plan, and it does not.';
        if (ABOVE_PLAN.test(sentence) && (c.input === 'daysToClose' || same || file < plan)) return 'The line says your file is ahead of the plan, and it is not.';
        if (BELOW_PLAN.test(sentence) && (c.input === 'daysToClose' || same || file > plan)) return 'The line says your file is behind the plan, and it is not.';
      }
    }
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
