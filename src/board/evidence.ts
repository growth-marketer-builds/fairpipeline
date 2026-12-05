// Evidence-bound objections. A board member's challenge counts only when the code can check it: the
// number it names is recomputed, compared with the visitor's own history, or the what-if it implies is
// run again. Checked challenges show with the result of the check. Anything the code cannot check is
// shown greyed out as an opinion. A line quoting a number that is not in the plan is dropped. The check
// vouches for the number, not for the words around it.
//
// Every challenge can carry a fix: the change to the assumption it targets. "Try the fix" applies it,
// runs the plan again with the same random runs, and shows the odds before and after.
import { chanceShift, currencySymbol } from '../engine/format.js';
import { LEVER_LABEL } from '../engine/sensitivity.js';
import { simulate, stack } from '../engine/simulate.js';
import { PRESETS } from '../engine/scenarios.js';
import type { Lever, Levers, Plan, Range, SimResult } from '../engine/types.js';
import { facts, shown, unitOf, type BoardContext } from './context.js';
import { about, topics } from './about.js';
import { checkLine, matchFact, quotedNumbers, type Fact, type Quoted } from './numbers.js';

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
  if (!line.ok) {
    // A line that names a channel but no measure ("Outbound's plan says 16%") cannot be tied to a fact, and says so.
    const t = [...topics(text, ctx.plan)];
    const said = t.filter((k) => !k.startsWith('ch:') && !['period', 'change', 'gap', 'history'].includes(k));
    if (!said.length && t.some((k) => k.startsWith('ch:')))
      return { ...o, status: 'dropped', why: `Quotes ${line.unknown.join(', ')} without saying what it measures, so it cannot be tied to a number in your plan.` };
    return { ...o, status: 'dropped', why: `Quotes ${line.unknown.join(', ')}, which is not a number in your plan for what the line talks about.` };
  }
  const opinion = (why: string): Verified => ({ ...o, status: 'opinion', why });
  const v = checkOne(o, ctx, say, opinion);
  if (v.status !== 'checked') return v;
  // "Most of the runs hit the target: 75% of them" puts a figure on "most", so the share is what gets checked.
  const c = o.check;
  const share = c.type !== 'none' && c.type !== 'driver' && unitOfCheck(c) === 'pct' && c.value > 50 && !!checkedAt(text, c, ctx);
  const loose = line.loose.filter((w) => !(share && /^(?:most of|the majority|a majority)$/i.test(w)));
  if (loose.length) return opinion(`The line also claims "${loose[0]}", which no number in your plan can check.`);
  // A check only vouches for a line that names what it checked and quotes the number it checked, as that number.
  const miss = bindsTo(text, o.check, ctx) ?? asQuoted(text, o.check, ctx) ?? nearMiss(text, o.check, ctx, say);
  return miss ? opinion(miss) : v;
}

// The check reads numbers, not meaning. It vouches for one number in the line: the number is in the plan, the
// line names what was checked, and the line quotes that number as the same kind of figure (a level, for the same
// period). The words around the number are the AI's and are not checked, and the page says so.

/** A bound said right before the number: "more than 75%" is not 75%. */
const BOUND_BEFORE = new RegExp(
  String.raw`\b(?:more than|less than|fewer than|over|under|above|below|at least|at most|(?<!\b(?:adds?|added|sums?|summed|comes?|came|totals?|totalled|works?|worked)\s)up to|beyond|exceeds?|tops?` +
    String.raw`|(?:far |well |much )?(?:greater|higher|lower|bigger|smaller|better|worse) than|north of|south of` +
    String.raw`|upwards of|in excess of|shy of|(?:capped|tops?\s+out|peaks?|maxe?s?\s+out|limited|ceiling)\s+(?:at|of))\s*$`,
  'i',
);
/** A denial said right before the number: "is not 75%", "nowhere near 75%". */
const DENIED_BEFORE = /\b(?:not|never|nowhere near|anything but|hardly|barely|scarcely|far from|no longer)\s+(?:quite\s+|even\s+|exactly\s+|really\s+)?(?:[a-z]+\s+)?$/i;
/** A change said right before the number: "falls by 75%", "down 22%". */
const CHANGE_BEFORE = new RegExp(
  String.raw`\b(?:by|down|(?<!\b(?:ends?|ended|winds?|wound|comes?|came|turns?|turned|shows?|showed)\s)up` +
    String.raw`|(?<!\b(?:budget|price|cost|spend)\s)cut|raised|lowered|another|(?:an?\s+)?(?:extra|additional|further)` +
    String.raw`|falls?|fell|drops?|dropped|dips?|slips?|sheds?|rises?|rose|climbs?|jumps?|grows?|shrinks?` +
    String.raw`|improves?|halves)\s+(?:about\s+|around\s+|roughly\s+|some\s+|another\s+)?$`,
  'i',
);
/** "Cleared by 75% of the runs" is a share of the runs, not a change by 75%. */
const OF_RUNS = /^\s*of\s+(?:the\s+|all\s+|its\s+)?(?:[\d,]+\s+)?(?:[\w-]+\s+)?(?:runs?|simulations?|trials?|years?|outcomes?|time)\b/i;
/** A whole-plan result said of one person before the number: "Each rep has a 75% chance". */
const PER_HEAD_BEFORE = /\b(?:each|every|any\s+one|the\s+average|a\s+typical|the\s+typical)\s+(?:sales\s+)?(?:rep|seller|salesperson|person|deal|customer|invoice)\s+(?:[a-z]+\s+){0,2}(?:a\s+|an\s+)?$/i;
/** A change or a share of something else said right after the number: "22% lower", "57% of what it was". */
const CHANGE_AFTER = new RegExp(
  String.raw`^\s*(?:lower|higher|fewer|more(?!\s+or\s+less)|less|smaller|bigger|longer|shorter|quicker|faster|slower|better|worse` +
    String.raw`|early|late|sooner|later|ahead|(?:budget\s+)?(?:cut|rise|increase|reduction|hike|discount)\b` +
    String.raw`|(?:below|above|under|over|up\s+on|down\s+on)\s+(?:last|the\s+previous|the\s+prior|what\b)` +
    String.raw`|too\s+(?:high|low|much|little|many|few)` +
    String.raw`|against\s*$|of\s+(?:what\b|last\s+(?:year|quarter|month)|(?:the|your|our)\s+(?:plan|target|goal|market|budget)\b|(?:its|their|the)\s+(?:old|previous|former|original|earlier)\b))`,
  'i',
);
/** A period right after the number: "75% per quarter", "$18,000 a month". */
const RATE_AFTER = new RegExp(
  String.raw`^\s*(?:(?:new\s+|won\s+)?(?:deals?|wins?|customers?|logos?|runs?|chance|in\s+bookings|in\s+revenue)\s+)?` +
    String.raw`(?:(?:in\s+)?(?:a|an|per|each|every)\s+(?:single\s+)?(?:month|quarter|week|day|fortnight|hour)` +
    String.raw`|monthly|quarterly|weekly|daily|hourly` +
    String.raw`|(?:before|by|in|within)\s+(?:the\s+)?(?:first|end\s+of\s+the|next|one|a\s+single)\s+(?:month|quarter|week))\b`,
  'i',
);
/** A period after a deal size or a cycle, which are per deal: "$18,000 a year", "$18,000 over a whole year". */
const PERIOD_AFTER = /^\s*(?:[a-z]+\s+)?(?:(?:a|an|per|each|every)\s+(?:year|month|quarter|week)|over\s+(?:a|the)\s+(?:whole\s+|full\s+)?(?:year|month|quarter)|annually|yearly|monthly|quarterly)\b/i;
/** A period said up to three words before the number in its clause: "Your monthly spend is $1.37M". */
const RATE_BEFORE = /\b(?:monthly|quarterly|weekly|daily|(?:each|every|per)\s+(?:single\s+)?(?:month|quarter|week|day))\b(?:\s+[\w']+){0,3}\s*$/i;
/** A period later in the clause with no other number before it: "75% chance of hitting the target in every quarter". */
const RATE_LATER = /\b(?:in\s+)?(?:each|every|per)\s+(?:single\s+)?(?:month|quarter|week|day)\b/i;
/** A channel named right after the number: "$6.4M from Events", "$1.37M on Events", "75% if Partners stops". */
const PREP_AFTER = /^\s*(?:(?:[a-z]+\s+)?(?:from|on|in|for|through|via|of|by)|if|when|unless|without|once)\s+(?:the\s+)?$/i;
/** A win rate given as a share of leads: "Paid search wins 22% of its leads". The plan's win rate is of opportunities. */
const OF_LEADS = /^\s*of\s+(?:its\s+|their\s+|the\s+|your\s+|all\s+)?(?:[\w-]+\s+){0,2}leads\b/i;
/** A count said after a money figure: "6.4M leads". */
const COUNT_AFTER = /^\s*(?:[a-z]+\s+){0,2}(?:leads?|deals?|opportunities|opps|customers?|clients?|wins|reps|people|users|accounts?|runs|units|visitors|calls|meetings|orders|items|downloads|sign-?ups|logos|emails|clicks|demos)\b/i;
/** A thing counted right after a number of days: "90 calls to close", "95 leads". */
const NOT_DAYS_AFTER = /^\s*(?:[a-z]+\s+)?(?:leads?|deals?|opportunities|opps|customers?|clients?|wins|reps|people|users|accounts?|runs|units|visitors|calls|meetings|touches|emails|demos|steps|stages|hours|minutes)\b/i;
/** A whole-plan result split per person or per deal: "$6.4M a rep", "323 deals per rep". */
const PER_HEAD = /^\s*(?:deals?\s+|won\s+)?(?:a|per|each)\s+(?:sales\s+)?(?:rep|head|person|seller|deal|customer)\b/i;
/** A period other than a month after a monthly input: "320 leads a year". */
const NOT_MONTHLY = /^\s*(?:[a-z]+\s+){0,2}(?:(?:a|an|per|each|every)\s+(?:single\s+)?(?:year|quarter|week|day|fortnight|hour)|annually|yearly|quarterly|weekly|daily|hourly|in\s+total|(?:across|over|for|in)\s+(?:the\s+|a\s+)?(?:whole\s+|full\s+|entire\s+)?(?:year|quarter|period))\b/i;
/** A limit said after the number: "95 days at the very most", "75% at best". */
const LIMIT_AFTER = /^\s*(?:at\s+(?:the\s+)?(?:very\s+)?(?:most|least|best|worst)|or\s+(?:more|less|fewer|so|above|below|over|under)|max(?:imum)?|min(?:imum)?|tops|at\s+a\s+push)\b/i;
/** The number given as a gap from the target or the plan: "$6.4M adrift of the target". */
const GAP_AFTER = /^\s*(?:adrift|short|shy|ahead|behind|over|under|above|below|on\s+top|beyond|in\s+excess)\s+(?:of\s+)?(?:the\s+|your\s+|our\s+)?(?:target|goal|plan|budget)\b/i;

/** The sentence and the clause around a position: clauses end at punctuation and at "so", "but", "which", "and". */
function around(text: string, at: number, len: number): { clause: string; before: string; after: string } {
  // A sentence ends at a full stop, question or exclamation mark before a space or the end, so "$7.2M" is one number.
  const stops = [...text.matchAll(/[.?!](?=\s|$)/g)].map((m) => m.index!);
  const sStart = Math.max(-1, ...stops.filter((i) => i < at)) + 1;
  const sEnd = stops.find((i) => i >= at + len) ?? text.length;
  const sentence = text.slice(sStart, sEnd);
  const rel = at - sStart;
  const head = sentence.slice(0, rel);
  const tail = sentence.slice(rel + len);
  const cut = /,(?!\d)|[;:()]|\b(?:so|(?<!anything )but|which|and|while|though|although|because)\b/gi;
  const heads = [...head.matchAll(cut)];
  const from = heads.length ? heads[heads.length - 1]!.index! + heads[heads.length - 1]![0].length : 0;
  const stop = cut.exec(tail);
  const to = stop ? stop.index : tail.length;
  return { clause: head.slice(from) + sentence.slice(rel, rel + len) + tail.slice(0, to), before: head.slice(from), after: tail.slice(0, to) };
}

const unitOfCheck = (c: Exclude<Check, { type: 'none' } | { type: 'driver' }>): Fact['unit'] =>
  c.type === 'scenario' ? 'pct' : c.type === 'result' ? (isShare(c.metric) ? 'pct' : c.metric === 'wins' ? 'count' : 'money') : unitOf(c.input as Lever);

/**
 * The quote in a line that is the checked number, and where it sits. Digits come before words and "one in
 * four" phrases, the closest match wins, and the far side of "one in four" never counts, so the mark lands on
 * the number itself.
 */
function quoteOf(text: string, c: Check, ctx?: BoardContext): { q: Quoted; at: number } | null {
  if (c.type === 'none' || c.type === 'driver') return null;
  const own: Fact = { value: c.value, unit: unitOfCheck(c), label: 'the checked number' };
  const all = quotedNumbers(text);
  let hits = all.filter((q) => matchFact({ ...q, either: false }, [own])).map((q) => ({ q, at: q.at }));
  // "25%, so three years in four you miss": a phrase never carries the tick when the digits beside it give the other side.
  if (own.unit === 'pct' && !hits.some((h) => /\d/.test(h.q.raw)) && otherSide(all, c.value)) hits = [];
  if (!hits.length) return null;
  // Two figures that both pass, or one figure twice: digits first, then the exact value, then the copy whose words say
  // where it comes from ("in the plan", "in your file"), then the one said of the checked channel (the channel named
  // last before it), then the one said of what was checked, then the closest value.
  const words = (h: { at: number; q: Quoted }) => around(text, h.at, h.q.raw.length).clause;
  const exact = (h: { q: Quoted }) => (Math.abs(Math.abs(h.q.value) - c.value) <= h.q.halfStep + 1e-9 ? 0 : 1);
  const source = (h: { at: number; q: Quoted }) => {
    if (c.type !== 'input' && c.type !== 'history') return 0;
    const t = words(h);
    const file = /\b(?:file|history|CRM|closed|won|lost)\b/i.test(t);
    const planned = /\bplan(?:s|ned)?\b/i.test(t);
    return c.type === 'history' ? (file ? 0 : planned ? 2 : 1) : planned ? 0 : file ? 2 : 1;
  };
  const named = (h: { at: number }) => {
    if (!ctx || !('channel' in c)) return 0;
    let last = '';
    let lastAt = -1;
    for (const ch of ctx.plan.channels.filter((x) => x.on && x.name.trim())) {
      const i = text.slice(0, h.at).toLowerCase().lastIndexOf(ch.name.trim().toLowerCase());
      if (i > lastAt) [last, lastAt] = [ch.id, i];
    }
    return last === c.channel ? 0 : 1;
  };
  const subject = (h: { at: number; q: Quoted }) => {
    if (!ctx) return 0;
    const need = c.type === 'result' ? SUBJECT[c.metric] : c.type === 'scenario' ? scenarioWords(c.scenario, ctx) : INPUT_SUBJECT[c.input] ?? [];
    const t = topics(words(h), ctx.plan);
    return -need.filter((k) => t.has(k)).length;
  };
  const rank = (h: { q: Quoted; at: number }) => [/\d/.test(h.q.raw) ? 0 : 1, exact(h), source(h), named(h), subject(h), Math.abs(h.q.value - c.value)];
  return hits.sort((a, b) => {
    const [ra, rb] = [rank(a), rank(b)];
    const i = ra.findIndex((x, k) => x !== rb[k]);
    return i < 0 ? a.at - b.at : ra[i]! - rb[i]!;
  })[0]!;
}

/** A share in digits that is the other side of the checked one: 25% when 75% was checked. */
const otherSide = (qs: Quoted[], v: number) => qs.find((q) => q.unit === 'pct' && /\d/.test(q.raw) && Math.abs(q.value - (100 - v)) <= 1 && Math.abs(q.value - v) > 1);

/** Where the checked number sits in a line, so the page can mark the number and not the sentence. */
export function checkedAt(text: string, c: Check, ctx?: BoardContext): { start: number; end: number } | null {
  const hit = quoteOf(text, c, ctx);
  return hit ? { start: hit.at, end: hit.at + hit.q.raw.length } : null;
}

/**
 * Why the checked number in a line is quoted as a different kind of figure, or null. These read only the words
 * touching the number (a bound, a change, a period, a gap) and whether a number for the whole plan is pinned on
 * one channel. They never read what the rest of the sentence says.
 */
function asQuoted(text: string, c: Check, ctx: BoardContext): string | null {
  const hit = quoteOf(text, c, ctx);
  if (!hit || c.type === 'none' || c.type === 'driver') return null;
  const { q, at } = hit;
  const head = text.slice(0, at);
  const { before, after } = around(text, at, q.raw.length);
  const sym = currencySymbol(ctx.plan.currency);
  if (q.cur && q.cur !== sym) return `The line gives ${q.raw}, and your plan is in ${sym}.`;
  if (q.unit === 'money' && !q.cur && COUNT_AFTER.test(after)) return `The line gives ${q.raw} as a count, and the check is of money.`;
  if (unitOfCheck(c) === 'days' && q.unit === 'plain' && NOT_DAYS_AFTER.test(after)) return `The line gives ${q.raw} as a count of something else, and the check is of days.`;
  if ((c.type === 'input' || c.type === 'history') && (c.input === 'dealSize' || c.input === 'daysToClose') && PERIOD_AFTER.test(after))
    return `The line gives ${q.raw} for a period, and the plan's figure is per deal.`;
  if (q.unit === 'points' && unitOfCheck(c) === 'pct') return `The line gives ${q.raw}, a change in points, and the check is of a level.`;
  if ((c.type === 'input' || c.type === 'history') && c.input === 'oppToWin' && OF_LEADS.test(after)) return `The line gives ${q.raw} as a share of leads, and the win rate is the share of opportunities won.`;
  // "Do not read 75% as safe" denies a reading of the number, not the number.
  const denied = /^\s*as\b/i.test(after) ? null : DENIED_BEFORE.exec(head);
  if (denied) return `The line denies the number ("${denied[0].trim()} ${q.raw}"), so the check cannot vouch for it.`;
  const bound = BOUND_BEFORE.exec(head);
  if (bound) return `The line gives a bound ("${bound[0].trim()} ${q.raw}"), not the number that was checked.`;
  if ((CHANGE_BEFORE.test(head) && !(/\bby\s*$/i.test(head) && OF_RUNS.test(after))) || CHANGE_AFTER.test(after)) return `The line gives ${q.raw} as a change or a share of something else, and the check is of a level.`;
  const gap = GAP_AFTER.exec(after);
  if (gap) return `The line gives ${q.raw} as a gap ("${gap[0].trim()}"), and the check is of a level.`;
  const percentile = c.type === 'result' && (c.metric === 'p10' || c.metric === 'p50' || c.metric === 'p90');
  const limit = LIMIT_AFTER.exec(after);
  if (limit && !(percentile && /^\s*or\s/i.test(limit[0]))) return `The line gives ${q.raw} as a limit ("${limit[0].trim()}"), not the number that was checked.`;
  if (c.type === 'input' && c.input === 'leads') {
    if (NOT_MONTHLY.test(after)) return `The plan's ${q.raw} is per month, and the line gives it for a different period.`;
  } else if (RATE_AFTER.test(after) || ((c.type === 'scenario' || (c.type === 'result' && c.metric !== 'overCapacity')) && (RATE_BEFORE.test(before) || rateLater(after)))) {
    return `The line gives ${q.raw} per month or per quarter, which is not how the plan measures it.`;
  }
  if (c.type === 'result' && (PER_HEAD.test(after) || PER_HEAD_BEFORE.test(before))) return `The line splits ${q.raw} per person or per deal, and it is a number for the whole plan.`;
  // A number for the whole plan pinned on one channel: "$6.4M from Events", "You spend $1.37M on Events",
  // "Events alone has a 75% chance". Only a channel touching the number counts, not one named elsewhere in the clause.
  if (c.type === 'result' && pinned(before, after, ctx)) return `The line ties ${q.raw}, a number for the whole plan, to one channel.`;
  return null;
}

/** A period later in the clause, with no other number between it and the checked one. */
function rateLater(after: string): boolean {
  const m = RATE_LATER.exec(after);
  return !!m && !quotedNumbers(after.slice(0, m.index)).length;
}

/**
 * A channel as the subject of the number ("Events alone has a 75% chance", "Outbound gives you a 75% chance"), or
 * named right after it behind "from", "on" and the like. "The plan leans on Events yet wins 323 deals" is not.
 */
function pinned(before: string, after: string, ctx: BoardContext): boolean {
  for (const c of ctx.plan.channels.filter((x) => x.on && x.name.trim())) {
    const name = c.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const subject = new RegExp(
      String.raw`\b${name}(?:['’]s)?\s+(?:alone\s+|on\s+its\s+own\s+|by\s+itself\s+|only\s+)?` +
        String.raw`(?:(?!(?:yet|and|but|so|still|then|while|though|also)\b)[a-z]+\s+){0,2}(?:you\s+)?(?:a\s+|an\s+)?$`,
      'i',
    );
    if (subject.test(before)) return true;
    const i = after.toLowerCase().indexOf(c.name.trim().toLowerCase());
    if (i >= 0 && PREP_AFTER.test(after.slice(0, i))) return true;
  }
  return false;
}

/** The checked number as the plan gives it, nearest the quote when the plan gives a low, likely and high. */
function planValue(c: Check, ctx: BoardContext, q: Quoted): number | null {
  const ch = 'channel' in c ? ctx.plan.channels.find((x) => x.id === c.channel) : undefined;
  switch (c.type) {
    case 'input': {
      if (!ch) return null;
      const r = ch[c.input];
      return [r.low, r.likely, r.high].map((v) => shown(c.input, v)).sort((a, b) => Math.abs(a - q.value) - Math.abs(b - q.value))[0]!;
    }
    case 'history': {
      const h = ch && ctx.history[ch.id];
      const v = h && (c.input === 'oppToWin' ? h.winRate : c.input === 'dealSize' ? h.deal?.likely : h.days?.likely);
      return v === null || v === undefined || !h ? null : shown(c.input, v);
    }
    case 'scenario': {
      const s = ctx.scenarios.find((x) => x.scenario.id === c.scenario);
      return s ? s.result.pHit * 100 : null;
    }
    case 'result':
      return isShare(c.metric) ? ctx.base[c.metric] * 100 : ctx.base[c.metric];
    default:
      return null;
  }
}

/**
 * A quote that is near the plan's number but not it: "74%" when the plan says 75%, "$6.45M" for $6.4M. The quote
 * must round to the plan's number at the precision it was written in, with a little room for rounding twice.
 */
function nearMiss(text: string, c: Check, ctx: BoardContext, say: Say): string | null {
  const hit = quoteOf(text, c, ctx);
  if (!hit || hit.q.either || hit.q.rough || hit.q.unit === 'times') return null;
  const { q } = hit;
  const actual = planValue(c, ctx, q);
  if (actual === null) return null;
  const unit = unitOfCheck(c as Exclude<Check, { type: 'none' } | { type: 'driver' }>);
  // The page shows money to three figures ("$8.15M"), so a quote may round that shown figure once more.
  const room = unit === 'money' ? q.halfStep + 0.0025 * Math.abs(actual) : q.halfStep + 1e-9;
  if (Math.abs(Math.abs(q.value) - actual) <= room) return null;
  const plain = unit === 'money' ? say.money(actual) : unit === 'pct' ? `${Math.round(actual)}%` : unit === 'days' ? `${Math.round(actual)} days` : String(Math.round(actual));
  return `The line gives ${q.raw}, close to the plan's ${plain} but not it, so the check cannot vouch for it.`;
}

const SUBJECT: Record<Metric, string[]> = {
  pHit: ['chance', 'target'],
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
  const need = c.type === 'result' ? SUBJECT[c.metric] : c.type === 'scenario' ? ['chance', ...scenarioWords(c.scenario, ctx)] : 'input' in c ? INPUT_SUBJECT[c.input] ?? [] : [];
  if (need.length && !need.some((k) => t.has(k))) return 'The check passed, but the line talks about something else.';
  if (c.type === 'driver' || c.type === 'none') return null;
  if (!quoteOf(text, c, ctx)) {
    const other = unitOfCheck(c) === 'pct' ? otherSide(quotedNumbers(text), c.value) : undefined;
    if (other) return `The line gives ${other.raw}, the other side of the ${c.value}% that was checked.`;
    return 'The check passed, but the line does not quote the number it checked.';
  }
  return null;
}

/** A what-if line may name the what-if instead of the chance: "A 20% budget cut takes you to 62%". */
function scenarioWords(id: string, ctx: BoardContext): string[] {
  const s = ctx.scenarios.find((x) => x.scenario.id === id);
  if (!s) return [];
  const skip = new Set(['chance', 'target', 'bookings', 'period', 'change', 'gap', 'history']);
  return [...topics(s.scenario.label, ctx.plan)].filter((k) => !skip.has(k) && !k.startsWith('ch:'));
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
