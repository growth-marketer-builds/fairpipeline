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

/** Words of a loss or a negative sum. A line with one never greys on a figure that merely equals a plan number. */
const LOSS_WORDS = /\b(?:loss|losses|los(?:e|es|ing)|lost|negative|minus|red\s+ink|in\s+the\s+red|underwater|debt|deficit|owe[sd]?|shortfall|wipes?\s+out)\b|[-−\u2013]\s*[$£€]?\d|\([$£€]\d/i;

const SAME_UNIT = (q: Quoted, f: Fact) => f.unit === q.unit || (q.unit === 'plain' && f.unit === 'count');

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
  // The target is the visitor's own number, so it binds without the word "target": "the $7.2M".
  // A what-if binds on its own label too: "Lose your best channel for a quarter and you are at 58%".
  const line = checkLine(text, allowed, (f) => f.label === 'your target' || about(text, f.label, ctx.plan) || namesWhatIf(text, f.label, ctx));
  if (!line.ok) {
    // A line that names a channel but no measure ("Outbound's plan says 16%") cannot be tied to a fact, and says so.
    const t = [...topics(text, ctx.plan)];
    const said = t.filter((k) => !k.startsWith('ch:') && !['period', 'change', 'gap', 'history'].includes(k));
    if (!said.length && t.some((k) => k.startsWith('ch:')))
      return { ...o, status: 'dropped', why: `Quotes ${line.unknown.join(', ')} without saying what it measures, so it cannot be tied to a number in your plan.` };
    // Every figure is one of the plan's numbers, but the words do not say which: grey, not gone. "Our low end is $6.4M
    // and our high end is $10.2M" quotes the P90 without naming it, and nothing in the line is outside the plan.
    const unknown = quotedNumbers(text).filter((q) => line.unknown.includes(q.raw));
    // Only a figure written as the plan's own number, to the precision it was written in, counts: "$8.25M" is not $8.22M.
    // A loss or a sign is another figure, and drops: "a $6.4M loss", "-$6.4M".
    const exact = (q: Quoted) => allowed.some((f) => SAME_UNIT(q, f) && Math.abs(q.value - f.value) <= q.halfStep + 1e-9);
    // A figure whose own clause names a plan number with another value is that number, wrong: "the chance is 70%".
    // "Nine runs in ten beat $6.4M" gives the share that defines the P10 beside the P10 itself: not another chance.
    const definesPercentile = (q: Quoted) => /\bin\s+(?:ten|10)$/i.test(q.raw) && unknown.some((u) => u.unit === 'money' && exact(u));
    const wrongFor = (q: Quoted) => {
      if (definesPercentile(q)) return false;
      const { clause } = around(text, q.at, q.raw.length);
      const named = allowed.filter((f) => SAME_UNIT(q, f) && about(clause, f.label, ctx.plan));
      return named.length > 0 && !named.some((f) => Math.abs(q.value - f.value) <= q.halfStep + 1e-9);
    };
    // And the line must be about the plan: it ties another number to the plan, or names something the plan measures.
    // "Competitors grow 75% a year" is about nothing in the plan, and drops however its number happens to fall.
    // Two or more of the plan's own figures in one line tie it to the plan too: "Nine runs in ten beat $6.4M".
    const ofPlan = line.matched.length > 0 || said.length > 0 || (unknown.length > 1 && unknown.every(exact));
    if (ofPlan && unknown.length && unknown.every(exact) && !unknown.some(wrongFor) && !LOSS_WORDS.test(text))
      return { ...o, status: 'opinion', why: `Quotes ${line.unknown.join(', ')}, the same as ${line.unknown.length > 1 ? 'numbers' : 'a number'} in your plan, but the line does not tie ${line.unknown.length > 1 ? 'them' : 'it'} to ${line.unknown.length > 1 ? 'those numbers' : 'that number'}, so it is not checked.` };
    return { ...o, status: 'dropped', why: `Quotes ${line.unknown.join(', ')}, which it could not tie to a number in your plan.` };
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
    String.raw`|upwards? of|in excess of|shy of|(?:capped|tops?\s+out|peaks?|maxe?s?\s+out|limited|ceiling)\s+(?:at|of)` +
    String.raw`|an?\s+(?:minimum|maximum|floor|ceiling|cap)\s+of|as\s+(?:much|many|high|low|little|few)\s+as|no\s+(?:more|less|fewer)\s+than)(?:\s+an?)?\s*$` +
    String.raw`|[<>≤≥]=?\s*$`,
  'i',
);
/** A denial said right before the number: "is not 75%", "nowhere near 75%". */
const DENIED_BEFORE = new RegExp(
  String.raw`\b(?:not|never|nowhere\s+near|nothing\s+like|anything\s+but|hardly|barely|scarcely|far\s+from|no\s+longer|cannot` +
    String.raw`|(?:is|are|was|were|does|do|did|will|would|could|should|can|ca|wo|has|have|had)n['’]t)(?:,\s*(?:I\s+repeat\s+not|repeat\s+not|again)\s*,)?,?\s+` +
    String.raw`(?:quite\s+|even\s+|exactly\s+|really\s+|actually\s+)?` +
    String.raw`(?:(?:be|been|reach(?:es|ed)?|hit|hits|get|gets|got|top|tops|make|makes|made|equal|equals|at|near|close\s+to|come\s+(?:in\s+)?at|go\s+(?:to|above|over)` +
    String.raw`|won|win|wins|closed|close|closes|booked|book|books|brought|brings?|landed|lands?|took|takes?|had|has|have|seen|shown)\s+)?$`,
  'i',
);
/** A change said right before the number: "falls by 75%", "down 22%". */
const CHANGE_BEFORE = new RegExp(
  String.raw`\b(?:(?<!\b(?:stands?|stood|goes|go|went|abides?)\s)by|down|(?<!\b(?:ends?|ended|winds?|wound|comes?|came|turns?|turned|shows?|showed|adds?|added|makes?|made|sums?|summed|totals?)\s)up` +
    String.raw`|(?<!\b(?:budgets?|prices?|costs?|spend)\s)cut|raised|lowered|another|(?:an?\s+)?(?:extra|additional|further|added)` +
    String.raw`|falls?|fell|drops?|dropped|dips?|slips?|sheds?|rises?|rose|climbs?|jumps?|grows?|grew|grown|shrinks?|gained|increased|decreased|declined|plunged|plunges` +
    String.raw`|improves?|halves)\s+(?:about\s+|around\s+|roughly\s+|some\s+|another\s+)?$|\+\s*$` +
    String.raw`|\b(?:erodes?|eroded|cuts?|swings?|swung|shaves?|shaved|knocks?|knocked|lowers?|reduces?|reduced|raises?|lifts?|lifted|boosts?|boosted|moves?|moved|shifts?|shifted|dents?|dented|hurts?|trims?|trimmed|slashes|slashed)\s+(?:the\s+|your\s+|its\s+|our\s+)?(?:chance|odds|P10|P50|P90|result|figure|number)\s+(?:by\s+)?(?:about\s+|around\s+|roughly\s+)?$`,
  'i',
);
/** "Cleared by 75% of the runs" is a share of the runs, not a change by 75%. */
const OF_RUNS = /^\s*of\s+(?:the\s+|all\s+|its\s+)?(?:[\d,]+\s+)?(?:[\w-]+\s+)?(?:runs?|simulations?|trials?|years?|outcomes?|time)\b/i;
/** A whole-plan result said of one seller right before the number: "Each rep has a 75% chance", "Reps each win 323". */
const PER_HEAD_BEFORE = new RegExp(
  String.raw`\b(?:(?:each|every|any\s+one|the\s+average|a\s+typical|the\s+typical)\s+(?:single\s+)?(?:sales\s+)?(?:rep|seller|salesperson|sales\s*person|account\s+executive|AE|channel)|reps\s+each|channels\s+each)\s+(?:[a-z]+\s+){0,2}(?:a\s+|an\s+)?$` +
    // "The average deal is $8.22M": one deal or customer said to carry the whole plan's figure.
    String.raw`|\b(?:each|every|any\s+one|the\s+average|an\s+average|a\s+typical|the\s+typical)\s+(?:single\s+)?(?:deal|customer|invoice|contract)\s+(?:is\s+worth|is|was|comes\s+to|pays|brings(?:\s+in)?|worth)\s+(?:about\s+|around\s+)?$` +
    // "A rep's average result is $8.22M".
    String.raw`|\b(?:a|each|every|one|any|the\s+average|a\s+typical)\s+(?:single\s+)?(?:sales\s+)?(?:rep|seller|salesperson|AE|account\s+executive)['’]s\s+(?:[a-z]+\s+){0,3}(?:a\s+|an\s+)?$`,
  'i',
);
/** The checked figure's own noun said with a period, right before it: "Your monthly spend is $1.37M", "Every month there is a 75% chance". */
const PERIOD_SUBJECT_BEFORE = new RegExp(
  String.raw`\b(?:monthly|quarterly|weekly|daily)\s+(?:spend|bookings|revenue|chance|odds|wins|result|total)\s+(?:is|are|was|of|comes?\s+to|totals?)\s+(?:about\s+|around\s+)?(?:a\s+|an\s+)?$` +
    String.raw`|\b(?:every|each|per)\s+(?:single\s+)?(?:month|quarter|week)\s+(?:there\s+is|you\s+have|the\s+plan\s+has|it\s+has)\s+(?:a\s+|an\s+)?$`,
  'i',
);
/** A change or a share of something else said right after the number: "22% lower", "57% of what it was". */
const CHANGE_AFTER = new RegExp(
  String.raw`^\s*(?:lower|higher|fewer|more(?!\s+or\s+less)|less|smaller|bigger|longer|shorter|quicker|faster|slower|better|worse` +
    String.raw`|early|late|sooner|later|ahead|additional|extra|beyond\b|on\s+top\s+of\b|down\b|hit\s+(?:to|on)\b|(?:knock|dent|haircut|swing|blow|setback)\b` +
    String.raw`|(?:budget\s+)?(?:cut|rise|increase|reduction|hike|discount|drop|decline|fall|plunge|dip|slide|slump|jump|gain|decrease)\b` +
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
const PERIOD_AFTER = /^\s*(?:[a-z]+\s+)?(?:per\s+annum|(?:a|an|per|each|every)\s+(?:year|month|quarter|week)|over\s+(?:a|the)\s+(?:whole\s+|full\s+)?(?:year|month|quarter)|annually|yearly|monthly|quarterly)\b/i;
/** Part of the period right after the number: "323 deals in Q1", "$1.37M in January", "320 leads by March". */
const PART_AFTER = new RegExp(
  String.raw`^\s*(?:(?:new\s+|won\s+)?(?:deals?|wins?|leads?|customers?)\s+)?(?:in|by|for|during|over|within)\s+(?:its\s+|the\s+|your\s+)?` +
    String.raw`(?:(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Q[1-4]|H[12])\b` +
    String.raw`|(?:first|opening|second|third|fourth|last|final|closing)\s+(?:month|quarter|week|half)\b)`,
  'i',
);
/** A channel named right after the number: "$6.4M from Events", "323 wins come from Events", "75% if Partners stops". */
const PREP_AFTER = /^\s*(?:(?:[a-z]+\s+){0,4}(?:from|on|in|for|through|via|of|by|to)|if|when|unless|without|once)\s+(?:the\s+)?$/i;
/** A whole-plan result split per person, deal or channel: "$6.4M a rep", "323 deals per channel", "for each of the 11 reps". */
const PER_HEAD = new RegExp(
  String.raw`^\s*(?:deals?\s+|won\s+)?(?:(?:a|per|each)\s+(?:single\s+)?|for\s+each\s+(?:of\s+(?:the|your|our)\s+(?:\d+\s+)?)?)` +
    String.raw`(?:sales\s+)?(?:reps?|heads?|persons?|people|sellers?|salesperson|sales\s*person|account\s+executives?|AEs?|deals?|customers?|channels?)\b`,
  'i',
);
/** A period other than a month after a monthly input: "320 leads a year". */
const NOT_MONTHLY = /^\s*(?:[a-z]+\s+){0,2}(?:(?:a|an|per|each|every)\s+(?:single\s+)?(?:year|quarter|week|day|fortnight|hour)|annually|yearly|quarterly|weekly|daily|hourly|in\s+total|all\s+year|(?:across|over|for|in)\s+(?:the\s+|a\s+)?(?:whole\s+|full\s+|entire\s+)?(?:year|quarter|period))\b/i;
/** A limit said after the number: "95 days at the very most", "75% at best". */
const LIMIT_AFTER = new RegExp(
  String.raw`^\s*(?:\+|,?\s*(?:at\s+(?:the\s+)?(?:very\s+)?(?:most|least|worst|best(?!\s+(?:guess|estimate)))|or\s+(?:more|less|fewer|above|below|over|under|higher|lower|better|worse|greater)` +
    String.raw`|max(?:imum)?|min(?:imum)?|tops|at\s+a\s+push|in\s+(?:the\s+)?(?:best|worst)\s+case|(?:best|worst)\s+case` +
    String.raw`|and\s+(?:rising|climbing|growing|up|upwards?|higher|falling|dropping|sinking|down|downwards?|lower|counting)|as\s+(?:a\s+|the\s+|an\s+absolute\s+|a\s+bare\s+)?(?:minimum|maximum|floor|ceiling|cap|lower\s+bound|upper\s+bound))\b)`,
  'i',
);
/** The number given as a gap from the target or the plan: "$6.4M adrift of the target". */
const GAP_AFTER = new RegExp(
  String.raw`^\s*(?:(?:adrift|short|shy|ahead|behind|over|under|above|below|on\s+top|beyond|in\s+excess|away)\s+(?:of\s+|from\s+)?(?:the\s+|your\s+|our\s+)?(?:target|goal|plan|budget)\b(?!['’]|\s+(?:year|as\s+(?:written|it\s+stands|planned)))` +
    String.raw`|(?:short|shy|adrift)\b|(?:hole|gap|shortfall|deficit)\b)`,
  'i',
);
/** The number given as a gap before it: "a shortfall of $6.4M", "the deficit is $6.4M". */
const GAP_BEFORE = /\b(?:shortfall|deficit|gap|hole)\s+(?:of|is|was|comes\s+to|stands\s+at|would\s+be|will\s+be)?\s*(?:about\s+|around\s+|roughly\s+)?$/i;
/** A label for a period right before the number: "Wins per month: 323", "Monthly spend: $1.37M". */
const PERIOD_LABEL = /(?:\b(?:per|each|every)\s+(?:month|quarter|week|day)|\b(?:monthly|quarterly|weekly|daily)\b[^:.]{0,30})\s*[:=]\s*$/i;
/** Part of the period said with "this" or "next": "323 deals this quarter", "$1.37M this month". */
const PART_THIS = /^\s*(?:(?:new\s+|won\s+)?(?:deals?|wins?|customers?|in\s+(?:bookings|revenue|spend))\s+)?(?:this|next|last|that|one|a\s+single)\s+(?:month|quarter|week|half)\b/i;
/** A rate of another kind named before a win rate: "Paid search's lead-to-win rate is 22%". */
const OTHER_RATE_BEFORE = /\blead[- ]to[- ](?:win|close|customer|sale|deal|revenue)\b/i;
/** A lead rate said as leads that become won deals: "turns 13% of its leads into won deals". */
const LEADS_INTO_WINS = /^\s*of\s+(?:its\s+|their\s+|the\s+|your\s+|all\s+)?(?:[\w-]+\s+)?leads?\s+(?:into|to|that\s+(?:become|turn\s+into))\s+(?:won\s+|closed\s+|paying\s+|signed\s+)?(?:deals|wins|customers|clients|sales|revenue|contracts)\b/i;
/** A bigger figure right after the number: "323 billion", "$18,000 billion", "6.4 thousand". */
const SCALE_AFTER = /^\s*(?:billion|million|thousand|trillion|hundred|dozen|bn|mn)\b/i;
/** What may follow money with no currency sign: "6.4M in new customer bookings", "6.4M." Not "6.4M impressions". */
const MONEY_PLAIN_AFTER = new RegExp(
  String.raw`^\s*(?:$|[.,;:!?)\]]|(?:in|of)\s+(?:new\s+customer\s+|new\s+|net\s+|total\s+|annual\s+|first-year\s+)?(?:bookings|revenue|sales|ARR|business)\b` +
    String.raw`|(?:bookings|revenue|sales|ARR)\b|in\s+(?:the|a|your|our|its|this|that)\b` +
    String.raw`|(?:is|are|was|were|and|or|but|so|which|from|for|if|when|at|against|across|over|with|by|than|a|an|per|this|that|the|to|on|as|it|after|before|between|vs|versus)\b)`,
  'i',
);
/** What may follow the number of won deals: "323 deals", "323 new logos", "323 in the year". Not "323 leads". */
const WINS_AFTER = new RegExp(
  String.raw`^\s*(?:$|[.,;:!?)\]]|(?:(?:net\s+)?(?:new|won|closed|closed-won|signed|expected)\s+)?(?:deals?|wins?|customers?|clients?|logos?|contracts?|accounts?|sales|closed-won)\b` +
    String.raw`|(?:won|in|over|across|for|by|from|with|and|or|but|so|which|is|are|was|a|an|this|that|the|to|at|if|when|than|against|on|of\s+(?:the|its|them|those))\b)`,
  'i',
);
/** Currency codes, so "$6.4M AUD" names a currency and "$6.4M NOT the $7.2M" does not. */
const CODES = new Set(
  'USD EUR GBP JPY CHF CAD AUD NZD HKD SGD SEK NOK DKK ISK PLN CZK HUF RON BGN ZAR INR CNY RMB BRL MXN KRW TRY RUB UAH AED SAR QAR KWD BHD OMR ILS THB MYR IDR PHP VND NGN KES EGP MAD ARS CLP COP PEN TWD PKR BDT LKR'.split(' '),
);
const CURRENCY_WORDS_AFTER =
  /^\s*(?:sterling|rand|yuan|renminbi|pesos?|reais|reals?|krona|kronor|krone|kroner|rupiah|ringgit|baht|dirhams?|riyals?|rials?|shekels?|lira|liras|zloty|zlotys|forint|dong|naira|shillings?|roubles?|rubles?|dinars?|rupees|yen|francs?|euros?|pounds?)\b/i;
/**
 * A currency other than the plan's, touching the figure: a sign ("₩6.4M"), letters before a "$" ("HK$6.4M"), a code
 * ("SEK 6.4M", "$6.4M AUD") or a currency's name ("6.4M sterling"). The plan's own sign, or none, is all that passes.
 */
function otherCurrency(text: string, at: number, len: number, sym: string, code: string): string | null {
  const head = text.slice(0, at);
  const tail = text.slice(at + len);
  const sign = /([\u00A2-\u00A5\u20A0-\u20CF])\s?$/.exec(head);
  if (sign && sign[1] !== sym) return sign[1]!;
  if (/[A-Za-z]$/.test(head) && /^[$£€¥]/.test(text.slice(at))) return /[A-Za-z]+$/.exec(head)![0] + text[at];
  if (/\bRs\.?\s?$/i.test(head)) return 'Rs';
  // "Fr. 6.4M", "kr 6.4M", "Rp 6.4M", "zł6.4M": a currency written as letters before the figure.
  const letters = /(?:^|[\s(])(S?Fr|kr|Rp|RM|R|zł|Kč|Ft|lei|Dhs?|Ksh|Tk|Rs|Rp)\.?\s?$/i.exec(head);
  if (letters && !/^[$£€]/.test(text.slice(at))) return letters[1]!;
  const before = /\b([A-Z]{3})\s?$/.exec(head);
  if (before && before[1] !== code && CODES.has(before[1]!)) return before[1]!;
  const after = /^\s*([A-Z]{3})\b/.exec(tail);
  if (after && after[1] !== code && CODES.has(after[1]!)) return after[1]!;
  const word = CURRENCY_WORDS_AFTER.exec(tail);
  if (word) return word[0].trim();
  // A currency named after a comma ("$6.4M, in euros", "$6.4M, Canadian") or in the next sentence ("That is in
  // Australian dollars."). Only a name that is not the plan's own counts.
  const sentenceEnd = /[.?!](?=\s|$)/.exec(tail);
  const sameSentence = sentenceEnd ? tail.slice(0, sentenceEnd.index) : tail;
  const nextSentence = sentenceEnd ? tail.slice(sentenceEnd.index + 1).split(/[.?!](?=\s|$)/)[0]! : '';
  const named =
    /^\s*,\s*(?:(?:all\s+)?in\s+)?([A-Za-z]+(?:\s+[A-Za-z]+)?)/.exec(sameSentence) ??
    /^\s*(?:that|this|it|these|those|all|the\s+figures?|the\s+numbers?|figures?|numbers?)\s+(?:is|are|was|were|['’]s)\s+(?:all\s+)?(?:in\s+)?([A-Za-z]+(?:\s+[A-Za-z]+)?)/i.exec(nextSentence);
  const name = named ? CURRENCY_NAMES.find(([re]) => re.test(named[1]!)) : undefined;
  if (name && name[1] !== code) return named![1]!.trim();
  // A currency set earlier in the same sentence: "In pounds, the typical year is 8.2M". Only a name that is not
  // the plan's own counts, so "In dollars, the typical year is $8.2M" keeps its tick.
  const stops = [...head.matchAll(/[.?!](?=\s|$)/g)];
  const lead = head.slice(stops.length ? stops[stops.length - 1]!.index! + 1 : 0);
  for (const m of lead.matchAll(/\b(?:in|into|measured\s+in|priced\s+in|counted\s+in)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)/gi)) {
    const earlier = CURRENCY_NAMES.find(([re]) => re.test(m[1]!));
    if (earlier && earlier[1] !== code) return m[1]!.trim();
  }
  return null;
}
/** Currency names and the code each stands for: "in euros", "Canadian", "Australian dollars". */
const CURRENCY_NAMES: [RegExp, string][] = [
  [/^(?:euros?|EUR)\b/i, 'EUR'],
  [/^(?:pounds?|sterling|GBP)\b/i, 'GBP'],
  [/^(?:US|American|USD)(?:\s+dollars?)?\b/i, 'USD'],
  [/^(?:Canadian|Australian|Aussie|Kiwi|New\s+Zealand|Hong\s+Kong|Singapore|Singaporean|Mexican|Taiwanese|Chilean|Colombian|Argentine|Argentinian)\b/i, 'other'],
  [/^(?:yen|yuan|renminbi|rupees?|francs?|kronor|krona|krone|kroner|pesos?|reais|rand|won|zloty|lira|shekels?|dirhams?|riyals?|ringgit|baht|dong|naira)\b/i, 'other'],
];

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

/** The words around a figure for ranking copies: its sentence, cut at "and", "but", "so", "which" and ";" only. */
function span(text: string, at: number, len: number): string {
  const { sentence, start } = sentenceAt(text, at);
  const rel = at - start;
  const cut = /;|\b(?:so|but|which|and|while|though|although|because)\b/gi;
  const heads = [...sentence.slice(0, rel).matchAll(cut)];
  const from = heads.length ? heads[heads.length - 1]!.index! + heads[heads.length - 1]![0].length : 0;
  const tail = sentence.slice(rel + len);
  const stop = cut.exec(tail);
  return sentence.slice(from, rel + len + (stop ? stop.index : tail.length));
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
  // For ranking, the words on both sides of a bracket or a colon count: "the middle run ($8.2M)", "File: Paid search wins 22%".
  const words = (h: { at: number; q: Quoted }) => around(text, h.at, h.q.raw.length).clause;
  const wide = (h: { at: number; q: Quoted }) => span(text, h.at, h.q.raw.length);
  const exact = (h: { q: Quoted }) => (Math.abs(Math.abs(h.q.value) - c.value) <= h.q.halfStep + 1e-9 ? 0 : 1);
  const source = (h: { at: number; q: Quoted }) => {
    if (c.type !== 'input' && c.type !== 'history') return 0;
    const t = wide(h);
    const file = /\b(?:file|history|CRM|closed|won|lost)\b/i.test(t);
    const planned = /\bplan(?:s|ned)?\b/i.test(t);
    return c.type === 'history' ? (file ? 0 : planned ? 2 : 1) : planned ? 0 : file ? 2 : 1;
  };
  // The channel named nearest the figure, on either side, in its sentence: "Content's win rate is 25%, the same 25%
  // that is Partners' low end" gives the second 25% to Partners.
  const namedBefore = (h: { at: number; q: Quoted }) => {
    if (!ctx || !('channel' in c)) return 0;
    // A channel named right after the figure owns it: "35 is the low end for Events".
    const on = ctx.plan.channels.filter((x) => x.on && x.name.trim());
    const own = new RegExp(String.raw`^\s*(?:[\w%'’-]+\s+){0,6}?(?:for|in|from|at|of)\s+(?:the\s+)?(${on.map((x) => esc(x.name.trim())).join('|')})\b`, 'i').exec(around(text, h.at, h.q.raw.length).after);
    if (own) return on.find((x) => x.name.trim().toLowerCase() === own[1]!.toLowerCase())?.id === c.channel ? 0 : 1;
    let last = '';
    let lastAt = -1;
    for (const ch of ctx.plan.channels.filter((x) => x.on && x.name.trim())) {
      const i = text.slice(0, h.at).toLowerCase().lastIndexOf(ch.name.trim().toLowerCase());
      if (i > lastAt) [last, lastAt] = [ch.id, i];
    }
    return last === c.channel ? 0 : 1;
  };
  const named = (h: { at: number; q: Quoted }) => {
    if (!ctx || !('channel' in c)) return 0;
    const { sentence, start } = sentenceAt(text, h.at);
    let best = '';
    let dist = Infinity;
    for (const ch of ctx.plan.channels.filter((x) => x.on && x.name.trim())) {
      for (const m of sentence.matchAll(new RegExp(`\\b${esc(ch.name.trim())}\\b`, 'gi'))) {
        const i = start + m.index!;
        const d = i < h.at ? h.at - (i + m[0].length) : i - (h.at + h.q.raw.length);
        if (d < dist) [best, dist] = [ch.id, d];
      }
    }
    return best === c.channel || !best ? 0 : 1;
  };
  // A what-if's result is the figure said after it: "75% before, 75% after", "add two reps and it is still 75%".
  const later = (h: { at: number; q: Quoted }) => {
    if (c.type !== 'scenario') return 0;
    const near = text.slice(Math.max(0, h.at - 25), h.at + h.q.raw.length + 12);
    return /\b(?:after|still|then|becomes?|with\s+(?:it|them|the\s+\w+))\b/i.test(near.slice(near.indexOf(h.q.raw))) || /\b(?:and|then)\s+(?:it\s+)?(?:is|stays|sits)\s+(?:still\s+)?$/i.test(text.slice(0, h.at)) ? 0 : 1;
  };
  const subjectIn = (pick: (h: { at: number; q: Quoted }) => string) => (h: { at: number; q: Quoted }) => {
    if (!ctx) return 0;
    const need = c.type === 'result' ? SUBJECT[c.metric] : c.type === 'scenario' ? scenarioWords(c.scenario, ctx) : INPUT_SUBJECT[c.input] ?? [];
    const t = topics(pick(h), ctx.plan);
    return -need.filter((k) => t.has(k)).length;
  };
  const subject = subjectIn(words);
  const subjectWide = subjectIn(wide);
  // The plan's own chance is the copy said "today" or "now", not the one beside a what-if: "Hiring two reps leaves
  // the chance at 75%, the same 75% you have today."
  const asItStands = (h: { at: number; q: Quoted }) => {
    if (c.type !== 'result' || c.metric !== 'pHit') return 0;
    const t = words(h);
    if (/\b(?:today|now|currently|as\s+it\s+stands|as\s+planned)\b/i.test(t)) return 0;
    return /\b(?:if|after|hir(?:e|es|ed|ing)|cut(?:s|ting)?|leaves?|drops?|rais(?:e|es|ed|ing)|los(?:e|es|ing)|adds?|adding|with(?:out)?)\b/i.test(t) ? 2 : 1;
  };
  const rank = (h: { q: Quoted; at: number }) => [/\d/.test(h.q.raw) ? 0 : 1, exact(h), namedBefore(h), source(h), asItStands(h), named(h), subject(h), subjectWide(h), later(h), Math.abs(h.q.value - c.value)];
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
  // The words up to the end of the sentence, for marks a clause break would hide: "75%, tops".
  const rest = text.slice(at + q.raw.length).split(/[.?!](?=\s|$)/)[0]!;
  const unit = unitOfCheck(c);
  const sym = currencySymbol(ctx.plan.currency);
  if (q.cur && q.cur !== sym) return `The line gives ${q.raw}, and your plan is in ${sym}.`;
  if (unit === 'money') {
    const other = otherCurrency(text, at, q.raw.length, sym, ctx.plan.currency);
    if (other) return `The line gives ${q.raw} in ${other}, and your plan is in ${sym}.`;
  }
  const scale = SCALE_AFTER.exec(rest);
  if (scale) return `The line gives ${q.raw} ${scale[0].trim()}, not the number that was checked.`;
  if (q.unit === 'money' && !q.cur && !MONEY_PLAIN_AFTER.test(after)) return `The line gives ${q.raw} as a count of something, and the check is of money.`;
  // Days are marked only when the line says days or weeks: "95 hrs", "95 working days" and "90 follow-ups" are not.
  if (unit === 'days' && q.unit !== 'days' && !DAYS_BARE_AFTER.test(after)) return `The line gives ${q.raw} without saying days, and the check is of days.`;
  if (c.type === 'result' && c.metric === 'wins' && !WINS_AFTER.test(after)) {
    const what = /^\s*([a-z-]+)/i.exec(after)?.[1] ?? 'something else';
    return `The line gives ${q.raw} ${what}, and the check is of won deals.`;
  }
  if ((c.type === 'input' || c.type === 'history') && (c.input === 'dealSize' || c.input === 'daysToClose') && PERIOD_AFTER.test(after))
    return `The line gives ${q.raw} for a period, and the plan's figure is per deal.`;
  if ((c.type === 'input' || c.type === 'history') && c.input === 'dealSize' && PER_UNIT_AFTER.test(after)) return `The line gives ${q.raw} per seat or per user, and the plan's figure is per deal.`;
  if (q.unit === 'points' && unit === 'pct') return `The line gives ${q.raw}, a change in points, and the check is of a level.`;
  if ((c.type === 'input' || c.type === 'history') && c.input === 'oppToWin' && OTHER_RATE_BEFORE.test(before))
    return `The line calls ${q.raw} a lead-to-win rate, and the win rate is the share of opportunities won.`;
  if ((c.type === 'input' || c.type === 'history') && c.input === 'leadToOpp' && LEADS_INTO_WINS.test(after))
    return `The line gives ${q.raw} as leads that become won deals, and the check is of leads that become opportunities.`;
  if ((c.type === 'input' || c.type === 'history') && c.input === 'oppToWin') {
    const of = OF_WHAT.exec(after);
    // "22% of its open opportunities", "22% of sales-qualified opportunities": the noun may come after a word or two.
    const ofWords = of ? after.slice(after.toLowerCase().indexOf(of[1]!.toLowerCase())).split(/\s+/).slice(0, 3) : [];
    if (of && !ofWords.some((w) => /^(?:opportunit\w*|opps?|deals?|pipeline|pitches|proposals|time)[.,;:!?)]*$/i.test(w))) {
      if (/^leads?$/i.test(of[1]!)) return `The line gives ${q.raw} as a share of leads, and the win rate is the share of opportunities won.`;
      return `The line gives ${q.raw} as a share of ${of[1]}, and the win rate is the share of opportunities won.`;
    }
  }
  // "Do not read 75% as safe" denies a reading of the number, not the number.
  const denied = /^\s*as\b/i.test(after) ? null : DENIED_BEFORE.exec(head);
  if (denied) return `The line denies the number ("${denied[0].trim()} ${q.raw}"), so the check cannot vouch for it.`;
  const bound = BOUND_BEFORE.exec(head);
  // A percentile is a bound by definition: "the worst tenth of runs come in under $6.4M", "half the runs finish above $8.2M".
  const definition =
    c.type === 'result' &&
    !!bound &&
    ((c.metric === 'p10' && /\b(?:under|below|less\s+than|lower\s+than|short\s+of)\s*$/i.test(bound[0]) && /\b(?:worst|bottom|lowest)\s+(?:tenth|10%)|\bone\s+(?:year|run|time)\s+in\s+ten\b/i.test(head)) ||
      (c.metric === 'p90' && /\b(?:over|above|more\s+than|higher\s+than|beyond)\s*$/i.test(bound[0]) && /\b(?:best|top|highest)\s+(?:tenth|10%)|\bone\s+(?:year|run|time)\s+in\s+ten\b/i.test(head)) ||
      (c.metric === 'p50' && /\b(?:under|below|over|above|less\s+than|more\s+than)\s*$/i.test(bound[0]) && /\bhalf\b/i.test(head)));
  if (bound && !definition) return `The line gives a bound ("${bound[0].trim()} ${q.raw}"), not the number that was checked.`;
  // "By 75% I mean the chance" opens a definition, not a change.
  if ((CHANGE_BEFORE.test(head) && !OF_RUNS.test(after) && !/^\s*by\s*$/i.test(head)) || CHANGE_AFTER.test(after)) return `The line gives ${q.raw} as a change or a share of something else, and the check is of a level.`;
  const gapBefore = GAP_BEFORE.exec(head);
  if (gapBefore) return `The line gives ${q.raw} as a gap ("${gapBefore[0].trim()} ${q.raw}"), and the check is of a level.`;
  const gap = GAP_AFTER.exec(after);
  if (gap) return `The line gives ${q.raw} as a gap ("${gap[0].trim()}"), and the check is of a level.`;
  const percentile = c.type === 'result' && (c.metric === 'p10' || c.metric === 'p50' || c.metric === 'p90');
  const limit = LIMIT_AFTER.exec(rest);
  if (limit && !(percentile && /^\s*or\s/i.test(limit[0]))) return `The line gives ${q.raw} as a limit ("${limit[0].replace(/^[\s,]+/, '').trim()}"), not the number that was checked.`;
  const part = PART_AFTER.exec(after);
  if (part && !(c.type === 'result' && c.metric === 'overCapacity')) return `The line gives ${q.raw} for part of the period ("${part[0].trim()}"), and the plan's figure is for the whole period.`;
  const partThis = c.type === 'result' || c.type === 'scenario' ? PART_THIS.exec(rest) : null;
  if (partThis && !(c.type === 'result' && c.metric === 'overCapacity')) return `The line gives ${q.raw} for part of the period ("${partThis[0].trim()}"), and the plan's figure is for the whole period.`;
  if (c.type === 'input' && c.input === 'leads') {
    if (!MONTHLY_AFTER.test(after) && (NOT_MONTHLY.test(after) || PER_OTHER.test(after))) return `The plan's ${q.raw} is per month, and the line gives it for a different period.`;
  } else if (RATE_AFTER.test(after) && !(c.type === 'result' && c.metric === 'overCapacity')) {
    return `The line gives ${q.raw} per month or per quarter, which is not how the plan measures it.`;
  }
  if ((c.type === 'scenario' || (c.type === 'result' && c.metric !== 'overCapacity')) && (PERIOD_SUBJECT_BEFORE.test(before) || PERIOD_LABEL.test(head)))
    return `The line gives ${q.raw} per month or per quarter, which is not how the plan measures it.`;
  if (c.type === 'result' && (PER_HEAD.test(after) || PER_HEAD_BEFORE.test(before))) return `The line splits ${q.raw} per person, deal or channel, and it is a number for the whole plan.`;
  const other = otherFigure(text, c, q, at, before, after, rest, ctx);
  if (other) return other;
  // A number for the whole plan pinned on one channel: "$6.4M from Events", "You spend $1.37M on Events",
  // "Events' P10 is $6.4M". Only a channel touching the number counts, and not when the sentence names several.
  if ((c.type === 'result' || c.type === 'scenario') && pinned(text, at, before, after, ctx)) return `The line ties ${q.raw}, a number for the whole plan, to one channel.`;
  return unread(text, c, q, at, before, ctx.plan.months, ctx.plan.channels.filter((x) => x.on && x.name.trim()).map((x) => x.name.trim())) ?? clauseWords(text, c, q, at, ctx);
}

// The frame around the checked figure, read by allow lists. The words touching the number must be ones the check
// knows for that kind of figure, or the line keeps no tick. A new way of saying a number then loses the tick and says
// why, instead of keeping it unread.

/** Words that may sit right before a checked figure: "is", "at", "the", "brings", "takes". */
const LEAD_WORDS = new Set(
  (
    'a an the your our its their this that these those my his her us you it them me ' +
    'is are was were be been being am s at of to in on for with from as about around roughly approximately approx circa some just exactly precisely still now today then also again only-not ' +
    'and or between vs versus against into ' +
    'sits sit sat stands stand stood lands land landed comes come came reaches reach reached hits hit gives give gave giving puts put putting shows show showed shown ' +
    'makes make made books book booked booking brings bring brought bringing wins win won winning closes close closed closing signs sign signed spends spend spent spending ' +
    'totals total totalled totaled has have had having gets get got keeps keep kept holds hold held returns return returned says say said reads read predicts predict predicted ' +
    'expects expect expected projects project projected forecasts forecast implies imply implied means mean meant equals equal takes take took taking needs need needed ' +
    'costs cost worth pays pay paid produces produce produced delivers deliver delivered generates generate generated yields yield yielded calls call called assumes assume assumed ' +
    'uses use used plans plan planned sees see saw seen earns earn earned nets net netted clears cleared passes pass passed ends end ended finishes finish finished ' +
    'becomes become became stays stay stayed remains remain remained run runs ran turns turn turned converts convert converted sends send sent sells sell sold rates rated ' +
    'estimates estimate estimated places place placed sets set quotes quoted cites cited lists listed reports reported settles settle settled averages average averaged averaging ' +
    'out up works work worked amounts amount amounted scores scored marks marked counts count counted ' +
    'succeeds succeed investing invested invest by same current only nearly almost beats beat beating covers covered ' +
    'through buys buy bought funds fund funded leaves leave left met meets meet even cut moves moved'
  ).split(' '),
);
/** Labels that may sit right before a figure: "P10 $6.4M", "Average: $8.2M". */
const LEAD_LABEL = /\b(?:(?:plan|model|team|year)['’]s|P10|P20|P50|P80|P90|median|average|mean|midpoint|spend|wins|chance|odds|commit|stretch|target|number|plan|file|history|likely|low|high)\s*$/i;
/** Measure nouns that may sit right before a figure: "become opportunities 7% of the time", "over capacity 21% of the time". */
const LEAD_NOUNS = new Set('opportunities opps leads deals wins customers capacity reps overloaded swamped stretched'.split(' '));
/** A year said of a figure for the whole period, when the period is a year: "323 deals a year", "spend is $1.37M all year". */
const WHOLE_YEAR = /^\s*(?:all\s+year|(?:over|for|across|in)\s+(?:the\s+|a\s+)?(?:whole\s+|full\s+)?year|(?:over|in|across|for)\s+(?:the\s+)?(?:next\s+)?(?:twelve|12)\s+months|a\s+year|per\s+(?:year|annum)(?:\s+of\s+the\s+plan)?|annually|\/\s*(?:year|yr))\b/i;
/** The end of what the number says: the sentence or clause ends, or a new clause starts. */
const FRAME_END = String.raw`(?:$|[.,;:!?)\]]|\s+(?:and|but|so(?!\s+far\b)|which|while|though|although|because|whereas|yet|or|then)\b)`;
/** What may follow any checked figure (after its own noun, if it has one): a frame for the whole plan, a condition, a source. */
const FRAME_CONT = new RegExp(
  String.raw`^(?:` +
    FRAME_END +
    String.raw`|\s+(?:in|across|over|for|during|through|throughout)\s+(?:the|this|a|your|our|its|that)\s+(?:(?:whole|full|entire|current|same|base|planning|modelled|modeled)\s+)?(?:plan(?:\s+year)?|model|simulations?|year|period|runs?|base\s+case|forecast|file|history|CRM|data|export|scenario|what-if|sheet|numbers?|case|outcomes?)\b` +
    String.raw`|\s+(?:in|for|during|over)\s+(?:a|the)\s+(?:typical|middle|median|average|normal|base)\s+(?:year|case|run|outcome|scenario|one)\b` +
    String.raw`|\s+(?:if|when|unless|once|with|without|given|assuming|under|until|whereas)\b(?!\s+(?:measured|counted|taken|split|given|read)\s+(?:per|by|each|a|monthly|quarterly)\b)(?!\s+(?:every|each)\s+(?:single\s+)?(?:rep|seller|channel)\b)` +
    String.raw`|\s+after\b(?!\s+(?:tax|taxes|costs?|fees|expenses|discounts?|commissions?|refunds|churn|spend)\b)` +
    String.raw`|\s+(?:as\s+(?:planned|written|it\s+stands|things\s+stand|modell?ed|forecast|shown|of\s+today|the\s+(?:plan|model)\s+stands)|on\s+(?:paper|average|balance|the\s+(?:current\s+)?(?:plan|model|numbers))|today|now|still|overall|in\s+total|all\s+told|at\s+present|right\s+now|so\s+far(?!\s+(?:this|in|for)\b)|for\s+now|on\s+current\s+numbers)\b` +
    String.raw`|\s+at\s+(?:likely|low|high|best\s+guess|the\s+(?:likely|low|high|middle)(?:\s+end)?|its\s+(?:likely|low|high))\b` +
    String.raw`|\s+(?:against|vs\.?|versus|compared)\b` +
    String.raw`|\s+(?:is|are|was|were|would|will|could|should|might|may|must|have\s+to|need\s+to|come|close|land|arrive|happen|sits|lands|looks|means|mean|gives|leaves|seems|does|did|has|had|holds|stays|remains|matches|comes|feels|reads|says|shows|suggests|sounds|needs|isn['’]t|wasn['’]t|doesn['’]t|won['’]t)\b` +
    String.raw`|\s+(?:that|who|where|we|you|it|they|I|this|these|those|here|there)\b` +
    String.raw`|\s+(?:from|to|per|in)\s+(?:the\s+|your\s+)?(?:plan|file|history|model|simulation|runs?|CRM|data)\b` +
    String.raw`|\s+(?:according|said|says)\b` +
    // A range: "$6.4-10.2M", "from $25,000 to $42,000".
    String.raw`|\s*(?:-|\u2013|to)\s*[$£€]?\d` +
    // The number as the subject of a verb: "$6.4M gets worse", "$8.2M beats the target", "$1.37M works out at".
    String.raw`|\s+(?:gets|goes|falls|drops|rises|moves|shrinks|grows|improves|worsens|beats|misses|clears|covers|passes|trails|puts|keeps|pays|buys|funds|returns|works|not)\b` +
    String.raw`|\s+(?:enough|safe|good|fine|okay|ok|comfortable|acceptable|reassuring|worrying|risky|realistic|solid|decent|thin|tight)\b` +
    String.raw`|\s+(?:in\s+round\s+(?:numbers|terms)|or\s+so|give\s+or\s+take|at\s+(?:best\s+(?:guess|estimate)|a\s+best\s+guess))\b` +
    String.raw`|\s+to\s+(?:get|hit|make|reach|clears?|land|close|book|win|buy|bring|fund|run)\b` +
    String.raw`|\s+for\s+(?:the\s+|your\s+|its\s+|our\s+)?(?:(?:sales\s+)?team|reps|[\d,]+\s+(?:sales\s+)?reps)\b(?!\s+(?:alone|only|on\s+(?:its|their)\s+own|by\s+(?:itself|themselves)|each|apiece))` +
    String.raw`|\s+(?:between\s+them|in\s+all|together|combined|altogether)\b|\s+worth\s+(?:about\s+|around\s+)?[$£€]?\d` +
    String.raw`|\s+at\s+(?:these|those|the\s+planned|your|its|the\s+plan['’]s)\b` +
    String.raw`|\s+the\s+(?:likely|low|high|middle|plan(?:ned)?)\s+(?:figure|value|case|end|number|estimate)\b` +
    String.raw`|\s+on\s+(?:a\s+|the\s+|your\s+|its\s+|this\s+)?(?:(?:monthly|planned|current|total)\s+)?(?:spend|budget|ranges?|plan|numbers|inputs|assumptions)\b` +
    String.raw`|\s+(?:more\s+or\s+less|as\s+well|too(?!\s+(?:few|many|much|little|high|low|small|big|large))|also|either\s+way|all\s+in|all\s+told|in\s+all|in\s+the\s+middle|(?:most\s+)?likely|typical(?:ly)?)\b` +
    String.raw`|\s+as\b(?!\s+(?:an?\s+)?(?:monthly|quarterly|weekly|daily|per)\b)|\s*(?:->|→|=>)` +
    String.raw`|\s+at\s+(?:worst|best|the\s+(?:low|high)(?:\s+end)?)\b` +
    String.raw`|\s+even\s+(?:if|when|with|though)\b` +
    String.raw`|\s+(?:from\s+|between\s+)?(?:the\s+)?P\d0\s*(?:to|and|-|\u2013)\s*(?:the\s+)?P\d0\b` +
    String.raw`|\s+(?:across|over|from|on|in|out\s+of)\s+(?:all\s+)?(?:its\s+|the\s+|your\s+|their\s+)?(?:last\s+)?[\d,]+\s+(?:closed\s+|won\s+|past\s+|recent\s+|historical\s+|simulated\s+)?(?:deals|opportunities|opps|runs|months|years|trials|simulations|leads)\b` +
    String.raw`|\s+of\s+the\s+plan\b|\s+behind\s+(?:this|the|your)\s+plan\b` +
    String.raw`|\s+before\s+(?:any|the)\s+(?:what-ifs?|changes?|cuts?)\b` +
    String.raw`|\s+to\s+(?:produce|deliver|generate|cover|sign|pay|justify|earn)\b` +
    String.raw`|\s+from\s+(?:the\s+|your\s+|its\s+|all\s+)?(?:[\w-]+\s+)?(?:reps|channels|sellers|leads|team|pipeline)\b` +
    String.raw`)`,
  'i',
);
/** A figure's own noun, by the kind of figure checked. After one of these, anything may follow. */
const HEAD_ANY: Record<string, RegExp> = {
  chance: new RegExp(
    String.raw`^\s+(?:(?:chance|odds|probability|likelihood|shot|confidence|likely|hit\s+rate|success\s+rate|bet|proposition|wager|call)\b` +
      String.raw`|(?:hit|hits|make|makes|reach|reaches|clears?|beat|beats|land|lands|succeed|succeeds|get\s+there)\b|of\s+(?:them|those|these)\b|(?:the\s+)?runs?\b` +
      String.raw`|of\s+(?:the\s+|all\s+|those\s+|its\s+|your\s+|our\s+|these\s+)?(?:[\d,]+\s+)?(?:simulated\s+|simulation\s+|model\s+|random\s+|possible\s+|plan\s+|modell?ed\s+)?(?:runs?|simulations?|trials?|years?|outcomes?|draws|futures|cases|scenarios|tries|worlds|the\s+time)\b` +
      String.raw`|(?:to|that)\s+(?:hit|make|reach|clears?|beat|get|land|meet|pass|cross|end|finish|close)\b|in\s+(?:that|this|the)\s+(?:case|scenario|what-if)\b` +
      String.raw`|of\s+the\s+time\b|(?:runs?|times|years|simulations|trials|scenarios)\b)`,
    'i',
  ),
  capacity: /^\s+(?:of\s+(?:the\s+|all\s+)?(?:[\d,]+\s+)?(?:simulated\s+)?(?:months?|periods?|runs?|the\s+time)\b|chance\b)/i,
  rate: /^\s+(?:(?:win|close|conversion|hit|lead-to-opportunity|lead\s+to\s+opportunity)(?:\s+rate)?\b|conversion\b|opportunit\w*\b|opps?\b|deals?\b|of\s+(?:them|those|these)\b|of\s+(?:its\s+|their\s+|the\s+|your\s+|all\s+|those\s+)?(?:[\w-]+\s+){0,2}?(?:opportunit\w*|opps?|deals?|pipeline|pitches|proposals|leads?|enquiries|the\s+time)\b)/i,
  days: /^\s*(?:(?:sales\s+)?cycle\b|for\s+(?:(?:a|an|each|every|the\s+(?:average|typical))\s+)?(?:[\w-]+\s+)?deals?\b|to\s+(?:close|sign|win|land|convert|book)\b|(?:from|between)\s+(?:the\s+)?(?:first|opportunity|opp|lead|demo|meeting|creation|open|qualified|start)\b)/i,
};
/** Spend said across the channels: "$1.37M across all channels". What follows is read as after any other noun. */
const SPEND_ACROSS = /^\s+(?:across|on|over)\s+(?:all\s+)?(?:(?:the|its|your|our)\s+)?(?:\w+\s+)?channels\b/i;
/** A figure's own noun after which only the frame words may follow: "$6.4M in new bookings", "323 deals". */
const HEAD: Record<string, RegExp> = {
  money: /^\s+(?:dollars?|pounds|euros?|bucks|(?:(?:in|of|worth\s+of)\s+)?(?:(?:new\s+(?:customer\s+)?|net\s+new\s+|total\s+|annual\s+|first-year\s+|won\s+|closed\s+)?(?:bookings|revenue|sales|ARR|business|value|ACV|contract\s+value)|P10|P20|P50|P80|P90|figure|number|result|outcome|mark|total|median|average|mean|commit|stretch))\b/i,
  spendMoney: /^\s+(?:dollars?|pounds|euros?|bucks|(?:(?:in|of|worth\s+of)\s+)?(?:(?:total\s+|annual\s+|marketing\s+|channel\s+|programme\s+|program\s+)?(?:spend|spending|budget|investment|outlay)|figure|number|total))\b/i,
  deal: /^\s+(?:(?:a|per|each|for\s+(?:a|each|every|one))\s+(?:deal|win|sale|customer|contract|logo|account)|deals?|each|apiece|a\s+pop|on\s+average|average|per\s+deal|deal\s+size|ACV)\b/i,
  wins: /^\s+(?:(?:net\s+)?(?:new|won|closed|closed-won|signed|expected|total)\s+)?(?:deals?|wins?|customers?|clients?|logos?|contracts?|accounts?|sales|closed-won)\b/i,
  leads: /^\s+(?:(?:(?:new|inbound|raw|fresh|marketing)\s+)?(?:leads?|enquiries|inquiries|sign-?ups)(?:\s+(?:a|per|each|every)\s+(?:single\s+)?month\b|\s+monthly\b)?|(?:a|per|each|every)\s+(?:single\s+)?month\b|monthly\b)/i,
  pct: /^\s+(?:per\s?cent|percent)\b/i,
  limit: /^\s+or\s+(?:more|less|better|worse|above|below|higher|lower)\b/i,
};
/** A bad year is the P10 and a good year the P90: "$6.4M in a bad year". No other figure is said of either. */
const BAD_YEAR = /^\s+(?:in|for|during|over)\s+(?:a|the)\s+(?:bad|poor|weak|worst|tough|downside|bleak|lean|slow|soft|flat|low)\s+(?:year|case|run|outcome|scenario|one)\b/i;
const GOOD_YEAR = /^\s+(?:in|for|during|over)\s+(?:a|the)\s+(?:good|strong|best|great|upside|high)\s+(?:year|case|run|outcome|scenario|one)\b/i;
/** After a chance, a rate, a share of months or a cycle and its noun: a bound, a period or a split is another figure. */
const ANY_DENY = /^\s*,?\s*(?:at\s+(?:the\s+)?(?:very\s+)?(?:least|most)|or\s+(?:more|less|fewer|better|worse|above|below)|(?:a|per|each|every)\s+(?:single\s+)?(?:month|quarter|week|day|year|rep|seller|person|head|channel)s?|for\s+(?:each|every|one|a\s+single)\s+(?!deal)|apiece|monthly|quarterly|weekly|yearly|annually)\b/i;
/** Verbs of spending or losing money. A bookings figure, a deal size or a chance said with one is another kind of figure. */
const SPEND_VERBS = new Set('costs cost spends spend spent spending invests invest invested investing burns burn burned burnt funds fund funded buys buy bought pays pay paid'.split(' '));
/** Verb and particle pairs that spend or lose: "takes out $6.4M", "burns through $6.4M", "you are out $6.4M". */
const SPEND_PHRASAL = /\b(?:(?:takes?|took|taking|pays?|paid|paying|shells?|shelled|forks?|forked|writes?|wrote|written|gives?|gave|hands?|handed)\s+(?:out|off|away|over|back)|(?:burns?|burned|burnt|runs?|ran|eats?|ate|goes|went|chews?|chewed)\s+through|(?:wipes?|wiped|wiping|writes?|wrote)\s+(?:out|off)|(?:is|are|was|were|be|been)\s+out)$/i;
/** Verbs of money coming in. Spend said with one is bookings, not spend: "Spend brings in $1.37M". */
const BOOK_VERBS = new Set('books book booked booking brings bring brought bringing earns earn earned returns return returned generates generate generated yields yield yielded produces produce produced delivers deliver delivered nets net netted worth wins win won winning sells sell sold'.split(' '));
const BOOK_PHRASAL = /\b(?:(?:brings?|brought|bringing|pulls?|pulled|takes?|took|rakes?|raked)\s+in|(?:comes?|came|pays?|paid)\s+back)$/i;

/** What may stand in a bracket right after the figure: "(P10)", "(plan)", "(75% of runs)". Not "(CAD)" or "(negative)". */
const BRACKET_OK = /^\s*\((?:the\s+)?(?:P\d0\s*(?:to|-|\u2013)\s*P\d0|\w+\s+in\s+\w+|P10|P20|P50|P80|P90|median|average|mean|middle(?:\s+run)?|plan(?:ned)?|file|history|likely|low|high|base(?:\s+case)?|(?:bad|good|poor|weak|typical|middle)\s+year|commit|stretch|target|today|now|before|after|[^)]*\d+%[^)]*|[^)]*\b(?:runs?|chance|plan|file)\b[^)]*)\)/i;

/** The kind of frame a check is read in. */
function frameKind(c: Exclude<Check, { type: 'none' } | { type: 'driver' }>): { any: RegExp[]; head: RegExp[] } {
  if (c.type === 'scenario' || (c.type === 'result' && c.metric === 'pHit')) return { any: [HEAD_ANY.chance!], head: [HEAD.pct!] };
  if (c.type === 'result' && c.metric === 'overCapacity') return { any: [HEAD_ANY.capacity!], head: [HEAD.pct!] };
  if (c.type === 'result' && c.metric === 'wins') return { any: [], head: [HEAD.wins!] };
  if (c.type === 'result' && c.metric === 'spend') return { any: [], head: [SPEND_ACROSS, HEAD.spendMoney!] };
  if (c.type === 'result') return { any: [], head: [HEAD.money!, HEAD.limit!] };
  if (c.input === 'oppToWin' || c.input === 'leadToOpp') return { any: [HEAD_ANY.rate!], head: [HEAD.pct!] };
  if (c.input === 'daysToClose') return { any: [HEAD_ANY.days!], head: [] };
  if (c.input === 'leads') return { any: [], head: [HEAD.leads!] };
  if (c.input === 'dealSize') return { any: [], head: [HEAD.deal!, HEAD.money!] };
  return { any: [], head: [HEAD.money!] };
}

/**
 * Why the words touching the checked figure are not ones the check knows, or null. Before it: a known word, a label,
 * a colon or bracket, or nothing. After it: the figure's own noun, then the end of the clause or a frame word.
 */
function unread(text: string, c: Exclude<Check, { type: 'none' } | { type: 'driver' }>, q: Quoted, at: number, before: string, months: number, names: string[]): string | null {
  const no = `The check could not read how ${q.raw} is used here, so it does not vouch for it.`;
  // Before: the plan's sign or none, after a space, a bracket, a colon or the line start: not "kr6.4M" or "R6.4M".
  const start = /^[$£€¥₹]/.test(q.raw) ? at : at - (/[$£€¥₹]\s?$/.exec(text.slice(0, at))?.[0].length ?? 0);
  // A range: "$6.4M-$10.2M", or the same with a spaced dash.
  const range = /\d(?:\.\d+)?\s*[kKmMbB%]?\s*(?:-|\u2013|to)\s*$/;
  if (start > 0 && !/[\s(:=~"'“‘[/]/.test(text[start - 1]!) && !range.test(text.slice(0, start))) return no;
  const lead = before.replace(/[$£€¥₹]\s?$/, '').trimEnd();
  const chan = names.map(esc).join('|');
  // "Paid search's 22% win rate", "The plan gives Events 95 days".
  const byChannel = !!chan && new RegExp(String.raw`\b(?:${chan})(?:['’]s?)?$`, 'i').test(lead);
  // "Do not read 75% as safe", "I would never call 75% a safe chance": a reading of the number is denied, not the number.
  if (/(?:\bnot|\bnever|n['’]t)\s+(?:[\w'’-]+\s+)?(?:read|take|treat|mistake|call|see|count|view|regard|describe|label|hear)(?:\s+(?:a|an|the))?\s*["“‘']?$/i.test(lead)) return null;
  // The verb before the figure, past a pronoun: "A bad year costs you $6.4M", "you spend $6.4M".
  const verb = kindOfVerb(c, lead.replace(/\s+(?:you|us|them|me|it)$/i, ''));
  if (verb) return verb.replace('$', q.raw);
  if (lead && !/[:(=~"“‘']$/.test(lead) && !LEAD_LABEL.test(lead) && !byChannel && !range.test(lead)) {
    const w = /([A-Za-z'’-]+)$/.exec(lead)?.[1]?.toLowerCase().replace(/[’']/g, '');
    const wins = c.type === 'result' && c.metric === 'wins' && /^(?:adds?|added|lands?|landed)$/.test(w ?? '');
    if (!w || (!LEAD_WORDS.has(w) && !LEAD_NOUNS.has(w) && !wins)) return no;
    // A negation in the last few words: "does not have a 75% chance", "doesn't come close to 75%".
    if (/(?:\bnot|\bnever|\bno|n['’]t)\b(?:\s+[\w'’-]+){0,3}\s*$/i.test(lead)) return no;
    // A share of the figure: "only 10% of $6.4M", "a quarter of $6.4M".
    if (/(?:(?<![A-Za-z\d.])\d+(?:\.\d+)?\s*%|\b(?:half|third|thirds|quarter|quarters|fifth|tenth|fraction|share|part|portion|percent|percentage))\s+of(?:\s+the)?$/i.test(lead)) return no;
    // A bound or a start: "starts at 75%", "begins at 75%".
    if (/\b(?:starts?|begins?|opens?|bottoms?\s+out|floors?)\s+at\s*$/i.test(lead)) return no;
  }
  // After: the figure's own noun and then frame words, or a bracket the check knows.
  let tail = text.slice(at + q.raw.length).split(/[.?!](?=\s|$)/)[0]!;
  const bracket = BRACKET_OK.exec(tail);
  if (bracket) tail = tail.slice(bracket[0].length);
  else if (/^\s*\(/.test(tail)) return no;
  // A quote in words carries its own noun: "one month in five the team is swamped".
  if (/\s(?:in|out\s+of)\s/i.test(q.raw)) return null;
  const { any, head } = frameKind(c);
  const anyHead = any.map((re) => re.exec(tail)).find(Boolean);
  if (anyHead) return ANY_DENY.test(tail.slice(anyHead[0].length)) ? no : null;
  const h = head.map((re) => re.exec(tail)).find(Boolean);
  let restOf = h ? tail.slice(h[0].length) : tail;
  const b2 = BRACKET_OK.exec(restOf);
  if (b2) restOf = restOf.slice(b2[0].length);
  // A figure for the whole period may be said "a year" when the period is a year.
  const year = c.type === 'result' && c.metric !== 'pHit' && c.metric !== 'overCapacity' && months === 12 ? WHOLE_YEAR.exec(restOf) : null;
  if (year) restOf = restOf.slice(year[0].length);
  // Spend across the channels, then the rest: "$1.37M of spend across all channels".
  const across = (c.type === 'result' && c.metric === 'spend') ? SPEND_ACROSS.exec(restOf) : null;
  if (across) restOf = restOf.slice(across[0].length);
  // "$6.4M at P10" names the figure checked; "$6.4M at P90" does not, and is read as any other word.
  const atLabel = /^\s+(?:at|for|as)\s+(?:the\s+|its\s+|your\s+)?(P10|P50|P90)\b/i.exec(restOf);
  if (c.type === 'result' && atLabel && atLabel[1]!.toLowerCase() === c.metric) return null;
  // "$6.4M in a bad year" is the P10, "$10.2M in a good year" the P90.
  if (c.type === 'result' && ((c.metric === 'p10' && BAD_YEAR.test(restOf)) || (c.metric === 'p90' && GOOD_YEAR.test(restOf)))) return null;
  // A channel named after the figure: "320 leads a month from Paid search", "$1.37M on Paid search, Events and the rest".
  if (chan && new RegExp(String.raw`^\s+(?:from|in|on|for|through|via|across|over|at)\s+(?:the\s+)?(?:${chan})\b`, 'i').test(restOf)) return null;
  return FRAME_CONT.test(restOf) ? null : no;
}

/** Words of missing the target. A chance said with one is the chance of missing, not of hitting. */
const MISS = /\b(?:miss(?:es|ed|ing)?|fail(?:s|ed|ing|ure)?|falls?\s+short|fell\s+short|falling\s+short|(?:los(?:e|es|ing)|lost)(?=\s*(?:$|[.,;:!?)]|(?:the\s+(?:target|year|bet|plan|number)|out|money|runs?|years?|in|on)\b))|short\s+of\s+the\s+target|(?<!(?:budgets?|prices?|pricing|spend|costs?|deals?|\d%?)\s)cut(?!\s+(?:to|by|from)\b)|(?:do|does|did|will|would|can|could)(?:\s+not|n['’]t)\s+(?:hit|make|reach|cle[a]r|beat|get\s+to)|not\s+(?:hit|make|reach|cle[a]r|beat))\b/i;
/** Words of hitting the target, when not denied. */
const HIT = /\b(?<!(?:not|n['’]t)\s)(?:hit(?:s|ting)?|mak(?:e|es|ing)|reach(?:es|ing)?|cle[a]r(?:s|ing)?|beat(?:s|ing)?|succeed\w*)\b/i;
/** A whole-plan figure said of each channel or rep anywhere in its clause: "what each channel brings", "to hit per rep". */
const PER_HEAD_CLAUSE = /\bper\s+(?:single\s+)?(?:sales\s+)?(?:rep|seller|salesperson|head|person|channel)\b|\b(?:what|that)\s+(?:each|every)\s+(?:single\s+)?(?:sales\s+)?(?:rep|seller|channel)\b/i;
/** Deals or runs that are lost or churn, right after the figure: "323 deals that churn", "22% of opportunities it lost before". */
const LOSS_AFTER = /^\s*(?:[\w-]+\s+){0,4}?(?:that|which|who|it|they|you|we)\s+(?:(?:had|have|has|then|later)\s+)?(?:churn\w*|cancel\w*|lapse\w*|lost|los(?:e|es)|miss\w*|walk\w*\s+away|f[ae]ll\s+through|slip\w*|stall\w*)\b/i;
/** A change said before a result as it stands: "The chance falls to 75%". A what-if's result may move; the plan's does not. */
const OTHER_OWNER = /\b(?:(?:our|their|a|the|one|another|each)\s+)?(?:(?:main|biggest|closest|nearest|largest)\s+)?(?:rivals?|competitors?|competition|peers?|peer\s+group|industry|sector|market|benchmark|category)(?:['’]s?)?(?=[\s,]+(?:\w+\s+){0,3}(?:is|are|was|were|sits?|runs?|comes?|of|at|averages?|hits?|gets?|wins?|closes?|books?|=)\b)/i;

const OTHER_OWNER_AFTER = /^\s*of\s+((?:(?:our|their|the|all|most)\s+)?(?:rivals?|competitors?|peers?|other\s+(?:companies|firms|teams|businesses)))\b/i;

const MOVES_TO = /\b(?:falls?|fell|drops?|dropped|slips?|slipped|sinks?|sank|cut|(?:is|was)\s+cut|rises?|rose|climbs?|climbed|jumps?|jumped|grows?|grew|goes\s+(?:up|down)|went\s+(?:up|down))\s+to\s+(?:about\s+|around\s+)?$/i;
/** Something other than the plan's target named in the clause: "the stretch target", "the target is $6.4M". */
const OTHER_TARGET = /\b(?:stretch|internal|board|investor|revised|new|next\s+year['’]s)\s+(?:target|goal|number)\b/i;
const CALLED_TARGET = /\b(?:target|goal|quota|budget|spend|spending|costs?|price|profit|loss(?:es)?)\s+(?:is|was|of|at|=|sits\s+at|stands\s+at|comes\s+to|would\s+be|will\s+be)\s+(?:about\s+|around\s+|roughly\s+)?$/i;
const CALLED_BOOKINGS = /\b(?:bookings|revenue|sales|ARR|P10|P50|P90|median|result|bad\s+year|good\s+year|middle\s+run)\s+(?:is|was|of|at|=|comes\s+to|would\s+be|will\s+be)\s+(?:about\s+|around\s+|roughly\s+)?$/i;
/** A cycle said of something other than closing a deal: "95 days to pay", "reps ramp in 95 days". */
const DAYS_OTHER = /\b(?:ramp\w*|onboard\w*|hir(?:e|es|ed|ing)|train(?:s|ed|ing)?|pays?\s+back|paid\s+back|payback|break(?:s)?\s+even|first\s+(?:meeting|call|demo|reply|touch)|get\s+paid|to\s+pay|invoice\w*|renew\w*)\b/i;

/**
 * Why the checked figure is said of another figure in its own clause, or null: a chance of missing, a share of
 * months under capacity, a cycle that is not to close, deals that churn, a target that is not the plan's.
 */
function otherFigure(text: string, c: Exclude<Check, { type: 'none' } | { type: 'driver' }>, q: Quoted, at: number, before: string, after: string, rest: string, ctx: BoardContext): string | null {
  const chance = c.type === 'scenario' || (c.type === 'result' && c.metric === 'pHit');
  const { sentence } = sentenceAt(text, at);
  // A figure said of someone else: "Our rival's win rate is 58%", "62% of competitors", "Total spend at Acme, our
  // rival, is $1.37M". A capitalised name after "at", "for" or "of" that is not a channel or the plan's own is
  // another company. This runs first, so a rival's cut or loss is never read as missing the target.
  const owner = (w: string) => `The line gives ${q.raw} for ${(/^[A-Z][a-z]/.test(w.trim()) && !/^(?:Our|Their|A|The|One|Another|Each|Rivals?|Competitors?|Peers?)\b/.test(w.trim()) ? w.trim() : w.trim().toLowerCase()).replace(/['’]s?$/, '').replace(/^(?:our|their|a|the|one|another|each)\s+/, 'the ')}, and the check is of your plan.`;
  const other = OTHER_OWNER.exec(before) ?? OTHER_OWNER_AFTER.exec(after);
  if (other) return owner(other[1] ?? other[0]);
  const head = text.slice(sentenceAt(text, at).start, at);
  // "A competitor lifted prices and lost 75%", "Total spend at our rival came to $1.37M": the sentence is about a rival.
  const rival =
    /^\W*((?:(?:our|their|a|the|one|another)\s+)?(?:(?:main|biggest|closest|nearest|largest)\s+)?(?:rivals?|competitors?|peers?))\b/i.exec(head) ??
    /\b(?:at|for|of|from|by)\s+((?:our|their|a|the|one)\s+(?:(?:main|biggest|closest)\s+)?(?:rivals?|competitors?|peers?))\b/i.exec(head) ??
    // "Brightwell, a competitor, has a 75% chance": a name with "a rival" beside it.
    /^\W*([A-Z][\w-]*(?:\s+[A-Z][\w-]*)*)\s*,\s*(?:our|their|a|the|one)\s+(?:(?:main|biggest|closest)\s+)?(?:rival|competitor|peer)s?\b/.exec(head);
  if (rival) return owner(rival[1]!);
  const ours = new Set([...ctx.plan.channels.flatMap((x) => toks(x.name).map((y) => y.w)), ...toks(ctx.plan.name).map((y) => y.w)]);
  for (const m of head.matchAll(/\b(?:at|for|of|from|by)\s+([A-Z][\w-]+)/g)) {
    const w = m[1]!.toLowerCase();
    if (!ours.has(w) && !ours.has(w.replace(/s$/, '')) && !PERIOD_WORD.test(w) && !LABEL.test(w) && !/^(?:us|usd|gbp|eur|crm|arr|acv|cac|ceo|cfo|cro|q[1-4]|h[12]|fy\d*|the|our|your|this|it|i)$/.test(w))
      return `The line gives ${q.raw} for ${m[1]}, and the check is of your plan.`;
  }
  if (chance) {
    // A what-if's own words ("lose your best channel") are its label, not a miss.
    const label = c.type === 'scenario' ? labelWords(ctx.scenarios.find((x) => x.scenario.id === c.scenario)?.scenario.label ?? '') : [];
    const isLabel = (m: RegExpExecArray) => label.some((w) => m[0].toLowerCase().startsWith(w.slice(0, 4)));
    // "We do not miss the target in 75% of runs" denies the miss: the check cannot say what it means, and says so.
    const denied = (s: string, m: RegExpExecArray) => /(?:\bnot|\bnever|n['’]t)\s+(?:\w+\s+)?$/i.test(s.slice(0, m.index));
    const unsure = `The check could not read how ${q.raw} is used here, so it does not vouch for it.`;
    const a = MISS.exec(after);
    if (a && !isLabel(a) && !HIT.test(after.slice(0, a.index))) return denied(after, a) ? unsure : `The line ties ${q.raw} to missing the target, and the check is of the chance of hitting it.`;
    const b = MISS.exec(before);
    if (b && !isLabel(b) && !HIT.test(before.slice(b.index + b[0].length))) return denied(before, b) ? unsure : `The line ties ${q.raw} to missing the target, and the check is of the chance of hitting it.`;
    if (OTHER_TARGET.test(sentence)) return `The line gives ${q.raw} for another target ("${OTHER_TARGET.exec(sentence)![0]}"), and the check is of your target.`;
  }
  if (c.type === 'result') {
    if (c.metric === 'pHit' && MOVES_TO.test(before)) return `The line says the figure moves to ${q.raw}, and the check is of the plan as it stands.`;
    const names = ctx.plan.channels.filter((x) => x.on && x.name.trim()).map((x) => esc(x.name.trim()));
    const without = names.length ? new RegExp(String.raw`\b(?:without|minus|excluding|leaving\s+out|dropping)\s+(?:the\s+)?(?:${names.join('|')})\b`, 'i').exec(sentence) : null;
    if (without) return `The line gives ${q.raw} for the plan ${without[0]}, and the check is of the whole plan.`;
    if (c.metric !== 'overCapacity' && PER_HEAD_CLAUSE.test(before + ' ' + after)) return `The line splits ${q.raw} per person, deal or channel, and it is a number for the whole plan.`;
    if (c.metric !== 'pHit' && c.metric !== 'overCapacity' && c.metric !== 'wins' && c.metric !== 'spend' && CALLED_TARGET.test(before)) return `The line calls ${q.raw} the ${CALLED_TARGET.exec(before)![0].trim().split(/\s+/)[0]!.toLowerCase()}, and the check is of bookings.`;
    if (c.metric === 'spend' && CALLED_BOOKINGS.test(before)) return `The line calls ${q.raw} ${CALLED_BOOKINGS.exec(before)![0].trim().split(/\s+(?:is|was|of|at|=|comes|would|will)\b/)[0]}, and the check is of spend.`;
    // "The bad year is $6.4M, monthly."
    if (c.metric !== 'overCapacity' && /(?<!\b(?:than|not|instead\s+of)\s)\b(?:in|for)\s+(?:each|every)\s+(?:single\s+)?(?:of\s+the\s+(?:\w+\s+)?)?(?:months?|quarters?|weeks?)\b/i.test(after)) return `The line gives ${q.raw} per month or per quarter, which is not how the plan measures it.`;
    if (c.metric !== 'overCapacity' && /^\s*,\s*(?:monthly|quarterly|weekly|daily|(?:a|per|each|every)\s+(?:month|quarter|week|day))\s*(?:[.;!?]|$)/i.test(rest)) return `The line gives ${q.raw} per month or per quarter, which is not how the plan measures it.`;
    if (c.metric === 'overCapacity') {
      if (/\b(?:under|below|within|inside|short\s+of)\s+capacity\b/i.test(before + after)) return `The line gives ${q.raw} for months under capacity, and the check is of months over capacity.`;
      if (/\bever\b/i.test(before + after)) return `The line gives ${q.raw} as the chance the team is ever over capacity, and the check is of the share of months over capacity.`;
    }
  }
  if (c.type === 'scenario' && PER_HEAD_CLAUSE.test(before + ' ' + after)) return `The line splits ${q.raw} per person or channel, and the what-if's chance is for the whole plan.`;
  if (c.type === 'scenario' && /\beach\s+(?:has|have|gets?|sees?)\s+(?:a\s+|an\s+)?$/i.test(before)) return `The line splits ${q.raw} per person or channel, and the what-if's chance is for the whole plan.`;
  if (LOSS_AFTER.test(after) && !(chance && /^\s*(?:chance|odds)\b/i.test(after) && !MISS.test(after))) return `The line gives ${q.raw} for deals or opportunities that are lost, and the check is not of those.`;
  if ((c.type === 'input' || c.type === 'history') && c.input === 'daysToClose' && DAYS_OTHER.test(before + ' ' + after)) return `The line gives ${q.raw} for something other than closing a deal, and the check is of the sales cycle.`;
  if ((c.type === 'input' || c.type === 'history') && c.input === 'oppToWin' && /^\s*of\s+the\s+time\s+(?:it|they|we|you|that|when|if|once)\b/i.test(after)) return `The line gives ${q.raw} as a share of something other than opportunities, and the win rate is the share of opportunities won.`;
  return null;
}

// The words of the number's own clause, read by allow lists. Round 13 read only the word touching the number, so
// "Our burn in a bad year is $6.4M" kept the tick: "is" is a known word. Here every word of the clause before the
// number must belong to the checked figure's kind (a bad year, spend, a win rate) or be a plain word any figure may
// sit among, and so must the words after it up to a condition or an aside. A chance must be a chance of hitting the
// target. A phrase in front that sets the scene ("With 11 reps", "If Events underdelivers") and the cause of a
// chance ("Monthly leads give a 75% chance") are not the figure's subject, and are not read.

/** One word of a clause and where it starts. Numbers are "0"; "n't" is "not"; "year's" is "year". */
type Tok = { w: string; at: number };
function toks(s: string): Tok[] {
  const out: Tok[] = [];
  for (const m of s.matchAll(/(?<![A-Za-z])[$£€¥₹]?\d[\d,]*(?:\.\d+)?(?:\s*(?:%|[kKmMbB]{1,2}\b|bn\b)|st\b|nd\b|rd\b|th\b)?|[A-Za-z][A-Za-z0-9’'-]*/g)) {
    if (/^[$£€¥₹\d]/.test(m[0])) {
      out.push({ w: '0', at: m.index! });
      continue;
    }
    const w = m[0].toLowerCase().replace(/’/g, "'").replace(/'(?:s|re|d|ll|ve|m)?$/, '');
    if (/n't$/.test(w)) {
      out.push({ w: w.slice(0, -3), at: m.index! }, { w: 'not', at: m.index! });
      continue;
    }
    for (const p of w.split('-')) if (p) out.push({ w: p, at: m.index! });
  }
  return out;
}
const words = (s: string) => new Set(s.trim().split(/\s+/));
/** Words any figure may sit among: articles, pronouns, plain verbs, numbers in words, the plan and its period. */
const PLAIN = words(
  'a an the this that these those it its our your their my we you they i us me them here there what how 0 ' +
    'is are was were be been being am will would could should can may might must do does did has have had having get gets got ' +
    'at of to in on for from as about around roughly approximately nearly almost just exactly precisely still now today currently current also only and by over across through during within up than more most much little very quite so ' +
    'same whole full entire overall right honestly really actually basically together all with ' +
    'one two three four five six seven eight nine ten eleven twelve twenty hundred thousand half dollars ' +
    'plan plans planned model modelled modeled simulation simulations simulated runs run year years period months target goal number figure result results outcome outcomes forecast estimate case range board channel channels headline ' +
    'leaves leave see sees saw shows show showed says say said read reads gives give gave puts put putting sets set expects expect expected predicts predict projects estimates assumes assume looks look looking ' +
    'lands land sits sit sat stands stand comes come came ends end works work makes make means mean meant keeps keep holds hold depends relies rests counts counting relying banking need needs needed want wants ' +
    'stays stay stayed remains remain unchanged steady own bank rounds know knows call happens happen finish finishes spread round numbers terms like become becomes adds add added sums sum total totals moves written ' +
    'hit hits hitting reach reaches reaching make makes making beat beats meet meets succeed success',
);
/** Words a figure of each kind is said with. */
const KIND_WORDS: Record<string, Set<string>> = {
  chance: words('scenario scenarios chance chances odds probability likelihood likely shot confidence percent cent time times trials trial success simulated possible bet wager proposition futures worlds draws ran above past beyond'),
  capacity: words('capacity over overloaded swamped stretched maxed flat past exceeded exceeds breaks limit team sales reps opportunities opps work can handle bites runs out months time share more than there go goes'),
  money: words('bookings revenue sales arr business new customer total book books booked booking brings bring delivers deliver produces produce generates generate lands against p10 p20 p50 p80 p90 percentile room headroom'),
  p10: words('bad worst downside pessimistic low poor weak tough lean bottom end lowest tenth badly things go goes went wrong miss misses missing floor cash around live survive'),
  p50: words('median middle mid central typical base likely half time midpoint'),
  p90: words('good strong best great upside optimistic high top tops tenth well'),
  mean: words('average mean expected value'),
  wins: words('wins win won winning deals deal customers logos clients contracts accounts closed close closes signed sign signing signs new net average reps team sales expect against between takes take requires brings bring spend spends worth sizes size leads'),
  spend: words('spend spends spent spending budget budgets costs cost marketing programme program investment invest invests invested investing outlay asking ask total takes split behind returns times bookings burn burns burning buys buy won deals wins chance odds combined channel channels'),
  input: words('moving move moved setting set lowering raising changing plan planned pencilled penciled expected assumes assumed file history crm shows historically actually low high end quickest good won down real actual last highest lowest against likely value figure guess middle median typical agrees agree matches both expects monthly average channel'),
  oppToWin: words('win wins won winning rate opportunities opportunity opps deals closes closed close closing opens open gets time turns converts into customers pipeline sales qualified leads become'),
  leadToOpp: words('leads lead converts convert converted conversion turns turn into opportunities opportunity opps rate time becoming'),
  leads: words('leads lead month monthly per brings bringing bring delivers generates produces sends send each every grow grows expects expected assumes assumed average'),
  dealSize: words('every lead leads turns into deal deals size average averaged averages value contract contracts worth each acv per brings brought apiece win wins sale sales customer customers pays pay ticket small big large assumes assumed expects expected'),
  daysToClose: words('sign signs signed signing days day close closes closing closed cycle sales takes take took taking needs need to from lead long longest shortest deal deals average signature ran run runs'),
};
/** Words said of how good a figure is, which may follow it: "75% is decent", "323 is a lot". */
const JUDGE = words('proof evidence checking testing hopeful ambitious aggressive generous conservative cautious punchy enough safe good fine okay ok comfortable acceptable decent solid bankable reassuring worrying risky realistic thin tight well too either yes lot lots worry concern problem issue warning comfort worse better');
/** Words that end what is said after the number: a condition, an aside, a relative clause, "or", "not". */
const AFTER_STOP = words('if when whenever unless assuming given once should provided or then because according with after before even that which who rather not instead');
/** Words that start a new subject before the number: "Spend stays the same even when bookings are only $6.4M". */
const BEFORE_RESET = words('when if unless once whereas even than between that which who yet since against');
/** Words that open a phrase in front of the subject, and the words a subject starts with. */
const FRONT = words('with without on for by after across over in at from under given assuming all overall honestly frankly so if when unless once even');
const DET = words('the a an our your its their this that these those my');
const NUMBER_WORD = /^(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/;
/** Verbs whose subject is a cause of the chance or the deals, not the figure: "Monthly leads give a 75% chance". */
const CAUSE = words('give gives gave giving feeds feed fed leaves leave left buys buy bought yields yield produce produces matter matters');
/** A period shorter than the plan's, or one month of it. */
const PERIOD_WORD = /^(?:months?|monthly|quarters?|quarterly|weeks?|weekly|days?|daily|q[1-4]|h[12]|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)$/;
/** Labels a figure may be named by, right before "of": "Budget your costs against the P10 of $6.4M". */
const LABEL = /^(?:p10|p20|p50|p80|p90|median|mean|average)$/;
const CHANCE_NOUNS = words('chance chances odds probability likelihood shot');
const HIT_VERB = /^(?:hit|hits|hitting|met|reach|reaches|reaching|reached|make|makes|making|made|cle[a]r|cle[a]rs|cle[a]ring|cle[a]red|beat|beats|beating|meet|meets|meeting|land|lands|landing|succeed|succeeds|succeeding|pass|passes|passing|achieve|achieves|achieving)$/;
const HIT_SUBJECT = words('we you they i it the a an our your this its their plan team company business model simulation sales us bookings revenue');
const HIT_ADVERB = words('will would can could actually still ever really comfortably eventually finally successfully ultimately just');
const HIT_DET = words('the its our your this that their plan full whole');
const HIT_OBJECT = words('target goal number mark it');
/** Words that may follow a chance phrase before the number: "the chance of hitting the target is 75%". */
const COPULA = words('unchanged steady becomes stays stay remains then reads 0 points sit sat stand come out land lands hold holds end ends winds cut from rounds falls fall fell drops drop dropped goes go moves slips sinks rises climbs jumps down up is are was were at sits stands comes in to about around roughly just only still now today of remains stays looks like puts put right exactly nearly almost close currently here');

/** The end of "hitting the target" from t[i], or -1 when the words do not say a hit. After "of", "target" alone will do. */
function hitClause(t: Tok[], i: number, afterOf: boolean): number {
  let j = i;
  if (afterOf && t[j] && /^(?:target|goal|success|succeeding)$/.test(t[j]!.w)) return j + 1;
  while (t[j] && HIT_SUBJECT.has(t[j]!.w)) j++;
  while (t[j] && HIT_ADVERB.has(t[j]!.w)) j++;
  if (!t[j]) return -1;
  if (/^(?:get|gets|getting|got)$/.test(t[j]!.w) && t[j + 1]?.w === 'there') return j + 2;
  if (/^(?:get|gets|getting|got)$/.test(t[j]!.w) && t[j + 1]?.w === 'to') j += 2;
  else if (HIT_VERB.test(t[j]!.w)) j++;
  else return -1;
  // "landing at or above $7.2M", "finishing over the target".
  while (t[j] && /^(?:at|or|above|over|beyond|past)$/.test(t[j]!.w)) j++;
  while (t[j] && HIT_DET.has(t[j]!.w)) j++;
  if (t[j]?.w === '0') j++;
  if (t[j] && HIT_OBJECT.has(t[j]!.w)) j++;
  return j;
}

/** Why the chance's own words are not a chance of hitting the target, or null. */
function chanceWords(B: Tok[], A: Tok[], after: string, raw: string, sentence: string, no: string, whatIf: boolean): string | null {
  const clause = [...B, ...A].map((x) => x.w).join(' ');
  // "landing below the target", "end the year under $7.2M", "out of reach": a miss in other words. After "75% chance
  // of success", what the chance means is read no further: "means one year in four ends below target".
  const own = A[0] && CHANCE_NOUNS.has(A[0].w) ? raw.split(/\b(?:means?|meaning|depends|rests|relies|leans|hinges)\b/i)[0]! : raw;
  if (/\b(?:below|under|beneath)\s+(?:the\s+|our\s+|your\s+|its\s+|this\s+)?(?:[$£€]?\d|target|goal|number)|\b(?:short|shy)\s+of\b|\bout\s+of\s+reach\b/i.test(own)) return no;
  // "The target beats us", "the target escapes us": the target is the one that wins.
  if (/\b(?:target|goal|number)\s+(?:beats|escapes|eludes|evades|gets\s+away)\b|\b(?:hits|beats|catches)\s+(?:us|we|you)\b/.test(clause)) return no;
  // After the number: "75% chance of hitting the target", "75% chance we hit it", "75% of runs hit the target".
  if (A[0] && CHANCE_NOUNS.has(A[0].w)) {
    const next = A[1];
    const prep = !!next && /^(?:of|to|that|for)$/.test(next.w);
    if (prep || (next && HIT_SUBJECT.has(next.w) && next.w !== 'a' && next.w !== 'an')) {
      const k = hitClause(A, prep ? 2 : 1, prep && (next!.w === 'of' || next!.w === 'for'));
      if (k < 0) return no;
      const left = A[k] ? after.slice(A[k]!.at) : '';
      // What follows may be the frame, or what the chance does: "depends on Events", "leans hardest on Events leads".
      if (left.trim() && !FRAME_CONT.test(' ' + left.replace(/^\s+/, '')) && !/^\s*(?:depends|rests|relies|leans|hinges|turns)\b/i.test(left)) return no;
    }
  } else if (A[0]?.w === 'of') {
    // "75% of runs": the clause must say a hit, and not deny it.
    // The hit may be said earlier in the sentence: "Most of the 4,000 runs hit the target: 75% of them."
    const said = toks(sentence).some((x) => HIT_VERB.test(x.w) || x.w === 'success') || /\b(?:get|gets|getting|got)\s+there\b|\bworks\b/i.test(sentence);
    const above = /\b(?:end|ends|finish|finishes|land|lands|come\s+in|comes\s+in|close|closes)\s+(?:at\s+or\s+)?(?:above|past|over|beyond)\b/i.test(sentence);
    if (!said && !above) return no;
    if (/\bnot\b/.test(clause)) return no;
  }
  // Before the number: "The chance of hitting the target is 75%".
  let n = -1;
  B.forEach((x, i) => CHANCE_NOUNS.has(x.w) && (n = i));
  if (n >= 0 && B[n + 1]) {
    const nx = B[n + 1]!;
    let k = n + 1;
    let parsed = true;
    if (/^(?:of|to|that|for)$/.test(nx.w)) k = B[n + 2] ? hitClause(B, n + 2, nx.w === 'of' || nx.w === 'for') : n + 2;
    else if (HIT_SUBJECT.has(nx.w) && nx.w !== 'a' && nx.w !== 'an') k = hitClause(B, n + 1, false);
    else parsed = false;
    if (k < 0) return no;
    // A what-if's chance may move: "the chance recovers to 57%". The plan's own chance, and a chance of something, may not.
    if ((parsed || !whatIf) && B.slice(k).some((x) => !COPULA.has(x.w))) return no;
  }
  return null;
}

/** Whether t[i] belongs to a rate of another number: "$114K a month", "11 a month per rep", "35 leads a month". */
function rateOfOther(t: Tok[], i: number): boolean {
  let j = i;
  while (j > 0 && /^(?:a|an|per|each|every|month|months|week|quarter|rep|seller|head|deal)$/.test(t[j]!.w) && t[j - 1]!.w !== '0') j--;
  return t[j - 1]?.w === '0' || (j !== i && t[j]?.w === '0');
}

/**
 * Why a word in the number's own clause is not one the check knows for this kind of figure, or null. Before the
 * number every word must be known; after it, the words up to a condition or an aside. A what-if's own words come
 * before its chance, so only the chance's words are read for a what-if.
 */
function clauseWords(text: string, c: Exclude<Check, { type: 'none' } | { type: 'driver' }>, q: Quoted, at: number, ctx: BoardContext): string | null {
  const no = `The check could not read how ${q.raw} is used here, so it does not vouch for it.`;
  const { before, after } = around(text, at, q.raw.length);
  // Phrases that say nothing about the kind: "works out at", "at best guess", "per the model", "under the plan as
  // written", "against the $7.2M target", "on a monthly spend of $114K".
  const tidy = (s: string) =>
    s
      .replace(/\b(works?|comes?|turns?|worked|came|turned|averages?)\s+out\b/gi, '$1')
      .replace(/\bmore\s+likely\s+than\s+not\b/gi, 'likely')
      .replace(/\bthe\s+(?:best|worst|highest|lowest|biggest|smallest|longest|shortest|largest)\s+(?:of|in|among|across)\s+(?:your\s+|the\s+|all\s+)?(?:channels|plan)\b/gi, '')
      .replace(/^\s*(?:nobody|no\s+one|everyone|I|we|you|they|the\s+board)\s+(?:believes?|thinks?|doubts?|feels?|knows?)\s+(?:that\s+)?/i, '')
      .replace(/\bnext\s+to\b/gi, 'than')
      .replace(/\b(tops?)\s+out\b/gi, '$1')
      .replace(/\bat\s+(?:a\s+)?best\s+(?:guess|estimate)\b/gi, '')
      .replace(/\bper\s+(?:year|annum)\b/gi, 'a year')
      .replace(/\bunder\s+(?=(?:the|your|this)\s+plan\b)/gi, 'in ')
      .replace(/\bper\s+(?=(?:the|your|our|its)\s+(?:model|plan|file|simulation|history|CRM|runs?)\b)/gi, 'by ')
      .replace(/\b(?:below|under|above|over|past|beyond|short\s+of|ahead\s+of|behind|against)\s+(?:the\s+|an?\s+|our\s+|your\s+|this\s+year['’]s\s+)?(?:[$£€]?[\d.,]+\s*[kKmMbB]?\s*)?(?:target|goal)\b/gi, '')
      .replace(/\bagainst\s+(?:this\s+year['’]s\s+|the\s+|our\s+|your\s+)?[$£€]?[\d.,]+\s*[kKmMbB]?(?=\s*(?:$|[.,;:!?]))/gi, '')
      .replace(/\bon\s+(?:a\s+)?(?:monthly\s+)?(?:spend|budget)\s+of\s+[$£€]?[\d.,]+\s*[kKmMbB]?(?:\s+(?:a|per)\s+month)?/gi, '');
  // A number inside quote marks is read in its quote, and a denied reading ("I would not describe 75% as safe") was read before.
  const quoted = /["“‘]\s*$/.test(before);
  const readingDenied = /(?:\bnot|\bnever|n['’]t|\bnobody|\bno\s+one)\s+(?:[\w'’-]+\s+)?(?:read|take|treat|mistake|call|see|count|view|regard|describe|label|hear)(?:\s+(?:a|an|the))?\s*["“‘']?$/i.test(before.replace(/\s+(?:a|an|the)\s*$/i, ''));
  if (readingDenied) return null;
  let B = quoted ? [] : toks(tidy(before));
  // "If Events underdelivers the P10 ...": a reset word at the start opens a scene; anywhere else it starts the subject.
  const reset = B.map((x) => BEFORE_RESET.has(x.w)).lastIndexOf(true);
  if (reset > 0 || (reset === 0 && !FRONT.has(B[0]!.w))) B = B.slice(reset + 1);
  // A phrase in front sets the scene ("With 11 reps", "On these ranges", "In total"): the subject starts at the next
  // "the" or "a". A period or a split in front is never scene: "Each quarter the plan wins 323 deals".
  if (B[0] && FRONT.has(B[0].w)) {
    const k = B.findIndex((x, i) => i > 0 && !DET.has(x.w));
    // "a" in a rate ("$114K a month", "11 a month") is not where the subject starts.
    const s = k < 0 ? -1 : B.findIndex((x, i) => i > k && DET.has(x.w) && !(/^an?$/.test(x.w) && (B[i - 1]!.w === '0' || PERIOD_WORD.test(B[i + 1]?.w ?? ''))));
    if (s > 0) {
      const scene = B.slice(0, s);
      // "Across four quarters" is the whole year; "Each quarter" and "In January" are not.
      const whole = (i: number) =>
        (/s$/.test(scene[i]!.w) && (scene[i - 1]?.w === '0' || NUMBER_WORD.test(scene[i - 1]?.w ?? ''))) || (/^(?:a|per)$/.test(scene[i - 1]?.w ?? '') && scene.slice(0, i).some((y) => y.w === '0'));
      if (c.type !== 'scenario' && scene.some((x, i) => (/^(?:each|every|per)$/.test(x.w) || PERIOD_WORD.test(x.w)) && !rateOfOther(scene, i) && !whole(i))) return no;
      B = B.slice(s);
    } else B = B.slice(1);
  }
  // "Budget your costs against the P10 of $6.4M": the figure is named right before it.
  const last = B.length - 1;
  if (last > 0 && B[last]!.w === 'of' && LABEL.test(B[last - 1]!.w)) {
    let d = last - 1;
    while (d > 0 && !DET.has(B[d - 1]!.w)) d--;
    B = B.slice(Math.max(0, d - 1));
  }
  const afterText = tidy(after);
  const Aall = toks(afterText);
  let end = Aall.findIndex((x, i) => AFTER_STOP.has(x.w) || (x.w === 'to' && !!Aall[i + 1] && (HIT_VERB.test(Aall[i + 1]!.w) || /^(?:get|keep|hold|book|win|buy|fund|bring|produce|deliver|generate)$/.test(Aall[i + 1]!.w))));
  if (end < 0) end = Aall.length;
  const A = Aall.slice(0, end);
  const chance = c.type === 'scenario' || (c.type === 'result' && c.metric === 'pHit');
  if (chance) {
    const why = chanceWords(B, Aall, afterText, before + q.raw + after, sentenceAt(text, at).sentence, no, c.type === 'scenario');
    if (why) return why;
  }
  if (c.type === 'scenario') return B.some((x) => /^(?:each|every|per)$/.test(x.w)) ? no : null;
  // "Monthly leads give a 75% chance", "$1.37M of spend buys 323 won deals": only the words after the verb are read.
  if (chance || (c.type === 'result' && c.metric === 'wins')) {
    let v = -1;
    B.forEach((x, i) => CAUSE.has(x.w) && (v = i));
    if (v >= 0) B = B.slice(v + 1);
  }
  // "Partner deal size" names the Partners channel: a name's singular is the name too.
  const names = ctx.plan.channels.filter((x) => x.on && x.name.trim()).flatMap((x) => toks(x.name).flatMap((y) => (/[a-z]s$/.test(y.w) ? [y.w, y.w.slice(0, -1)] : [y.w])));
  const kinds: Set<string>[] = [PLAIN, new Set([ctx.plan.currency.toLowerCase(), ...names])];
  // After a number for the whole plan, a channel is named only beside the rest: "on Paid search, Events and the other three channels".
  const restOfSentence = text.slice(at + q.raw.length).split(/[.?!](?=\s|$)/)[0]!;
  const several = ctx.plan.channels.filter((x) => x.on && x.name.trim() && new RegExp(String.raw`\b${esc(x.name.trim())}\b`, 'i').test(restOfSentence)).length >= 3;
  const nameAfter = c.type !== 'result' || several || /\b(?:channels|together|all|between\s+them)\b/i.test(restOfSentence) ? new Set<string>() : new Set(names);
  if (c.type === 'result') {
    if (c.metric === 'pHit') kinds.push(KIND_WORDS.chance!);
    else if (c.metric === 'overCapacity') kinds.push(KIND_WORDS.capacity!);
    else if (c.metric === 'wins') kinds.push(KIND_WORDS.wins!);
    else if (c.metric === 'spend') kinds.push(KIND_WORDS.spend!);
    else kinds.push(KIND_WORDS.money!, KIND_WORDS[c.metric]!);
  } else {
    kinds.push(KIND_WORDS.input!, KIND_WORDS[c.input] ?? new Set());
  }
  const known = (w: string) => HIT_VERB.test(w) || kinds.some((k) => k.has(w));
  // "Paid search at best turns 16% of leads into opportunities": a plan input at the end of its range.
  const range = c.type === 'input' ? (ctx.plan.channels.find((x) => x.id === c.channel)?.[c.input as keyof (typeof ctx.plan.channels)[number]] as { low: number; high: number } | undefined) : undefined;
  const scale = c.type === 'input' && (c.input === 'oppToWin' || c.input === 'leadToOpp') ? 100 : 1;
  const atEnd = !!range && typeof range.low === 'number' && (Math.abs(range.low * scale - c.value) < 1e-6 || Math.abs(range.high * scale - c.value) < 1e-6);
  const rangeEnd = atEnd ? words('best worst slowest quickest most least') : new Set<string>();
  // "Content deals are the smallest at $15,000" ranks a channel's own figure; "the smallest Paid search deal is" names another figure.
  const ranks = (i: number) => c.type === 'input' && /^(?:smallest|biggest|largest|highest|lowest|longest|shortest)$/.test(B[i]!.w) && B.slice(i + 1, i + 6).some((x) => x.w === 'at');
  // A percentile said by its definition: "the worst tenth of runs come in under $6.4M", "half the runs finish above $8.2M".
  const share = B.some((x) => /^(?:tenth|half|ten)$/.test(x.w)) ? words('under below above over beyond fall falls') : new Set<string>();
  // "Twelve monthly budgets come to $1.37M": months that add up to the period.
  const monthly = c.type === 'result' && c.metric === 'spend' && B.some((x) => x.w === 'budgets') ? words('monthly') : new Set<string>();
  if (B.some((x, i) => !known(x.w) && !rangeEnd.has(x.w) && !share.has(x.w) && !monthly.has(x.w) && !ranks(i) && !rateOfOther(B, i))) return no;
  // After a chance noun, the chance's own words were read above: "75% chance of success means one year in four ends below target".
  if (chance && A[0] && CHANCE_NOUNS.has(A[0].w)) return null;
  // "$800K under the target": a gap given by another number. "the target is hit in every one of the 4,000 runs".
  const gap = (i: number) => A[i - 1]?.w === '0' && /^(?:under|below|above|over|short|ahead|behind)$/.test(A[i]!.w);
  const every = chance ? words('every each') : new Set<string>();
  if (A.some((x, i) => nameAfter.has(x.w) || (!known(x.w) && !JUDGE.has(x.w) && !gap(i) && !rangeEnd.has(x.w) && !every.has(x.w) && !rateOfOther(A, i)))) return no;
  return null;
}

/**
 * Why the verb right before the figure makes it another kind of figure, or null. "$" stands for the figure.
 * "The bad year costs $6.4M" spends the P10, "Spend brings in $1.37M" earns the spend, "loses 73% of the time" loses.
 */
function kindOfVerb(c: Exclude<Check, { type: 'none' } | { type: 'driver' }>, lead: string): string | null {
  const w = /([A-Za-z'’-]+)$/.exec(lead)?.[1]?.toLowerCase() ?? '';
  const spendKind = c.type === 'result' && c.metric === 'spend';
  if (spendKind) return BOOK_VERBS.has(w) || BOOK_PHRASAL.test(lead) ? 'The line gives $ as money coming in, and the check is of spend.' : null;
  const what = c.type === 'scenario' || (c.type === 'result' && c.metric === 'pHit') ? 'the chance of hitting the target' : c.type === 'result' && c.metric === 'wins' ? null : c.type === 'result' && c.metric !== 'overCapacity' ? 'bookings' : (c.type === 'input' || c.type === 'history') && c.input === 'dealSize' ? 'deal size' : null;
  if (!what) return null;
  // A buyer pays the deal size: "each customer pays $18,000". A channel that pays it is spending.
  if (what === 'deal size' && /^(?:pays?|paid|paying)$/.test(w) && /\b(?:customers?|clients?|buyers?|accounts?|they|deals?|logos?)\s+(?:\w+\s+)?(?:pays?|paid|paying)$/i.test(lead)) return null;
  if (SPEND_VERBS.has(w) || SPEND_PHRASAL.test(lead)) return `The line gives $ as money or runs spent or lost, and the check is of ${what}.`;
  return null;
}

/** A period after a lead count that keeps it monthly: "320 leads a month", "320 leads monthly for the whole year". */
const MONTHLY_AFTER = /^\s*(?:[a-z]+\s+){0,2}(?:(?:a|per|each|every)\s+(?:single\s+)?month\b|monthly\b)/i;
/** What may follow a number of days said without "days": "Content closes in 60.", "Events in 95 and Partners in 80". */
const DAYS_BARE_AFTER = /^\s*(?:$|[.,;:!?)\]]|(?:and|or|but|so|which|most|at|in|on|as|for|with|when|if|while|is|was|the)\b)/i;
/** A lead count given per something other than a month: "320 leads per campaign". */
const PER_OTHER = /^\s*(?:(?:new|inbound|qualified)\s+)?(?:leads?\s+)?(?:a|an|per|each|every)\s+(?!(?:single\s+)?month\b)[a-z]+\b/i;
/** What a win rate is said to be a share of: "22% of its opportunities", "22% of the people who click". */
const OF_WHAT = /^\s*of\s+(?:(?:its|their|the|your|our|all|those|these)\s+)?(?:(?:planned|closed|qualified|sales|new|own|total)\s+)?([a-z-]+)/i;
/** A price per seat or user after a deal size: "$18,000 per seat". */
const PER_UNIT_AFTER = /^\s*(?:a|per|each|every)\s+(?:seat|user|licen[cs]e|head|unit)\b/i;

/**
 * A channel as the subject of the number ("Events alone has a 75% chance", "Events' P10 is $6.4M"), or named right
 * after it behind "from", "on" and the like. "The plan leans on Events yet wins 323 deals" is not, and a sentence
 * that names several channels ("Paid search, Events and Partners together give a 75% chance") is about the plan.
 */
function pinned(text: string, at: number, before: string, after: string, ctx: BoardContext): boolean {
  const on = ctx.plan.channels.filter((x) => x.on && x.name.trim());
  const { sentence } = sentenceAt(text, at);
  const named = on.filter((c) => new RegExp(`\\b${esc(c.name.trim())}\\b`, 'i').test(sentence));
  if (named.length > 1) return false;
  for (const c of on) {
    const name = esc(c.name.trim());
    const subject = new RegExp(
      String.raw`\b${name}(?:['’]s?)?\s+(?:alone\s+|on\s+its\s+own\s+|by\s+itself\s+|only\s+)?` +
        String.raw`(?:(?!(?:yet|and|but|so|still|then|while|though|also|than)\b)(?!to\b)[\w-]+\s+|(?:comes?|came|adds?\s+up|amounts?)\s+to\s+){0,5}(?:you\s+)?(?:a\s+|an\s+|the\s+)?$`,
      'i',
    );
    // "If Events underdelivers, the P10 of $6.4M gets worse" names the channel in a condition, not as the subject.
    if (subject.test(before) && !new RegExp(String.raw`\b(?:if|when|unless|once|should)\s+(?:[\w'’-]+\s+){0,2}${name}\b`, 'i').test(before)) return true;
    const i = after.toLowerCase().indexOf(c.name.trim().toLowerCase());
    // "Your 75% chance leans hardest on Events leads" says what the number depends on, not whose it is.
    if (i >= 0 && PREP_AFTER.test(after.slice(0, i)) && !/\b(?:leans?|leaning|depends?|depending|relies|rely|relying|hinges?|rests?|rides?|turns?|sensitive)\b/i.test(after.slice(0, i))) return true;
    // "For Events, the P10 is $6.4M", "The Events-only P10", "323 wins, all of them through Outbound", "323 wins are Outbound's".
    const { sentence: s, start } = sentenceAt(text, at);
    const head = s.slice(0, at - start);
    const tail = s.slice(at - start).replace(/^\S+/, '');
    if (new RegExp(String.raw`^\s*(?:for|in|within|inside|on|at)\s+(?:the\s+)?${name}(?:\s+channel)?\s*,`, 'i').test(s)) return true;
    if (new RegExp(String.raw`\b${name}[- ](?:only|alone)\b`, 'i').test(head)) return true;
    // "323 deals with Partners." names one channel as where the figure comes from; "with Events bringing 90 leads" is a condition.
    if (new RegExp(String.raw`^\s*(?:[\w-]+\s+){0,2}with\s+(?:the\s+)?${name}(?:\s+channel)?\s*(?:[.,;:!?]|$)`, 'i').test(tail)) return true;
    // "Events alone hits the target", "if you only count Events": one channel stands for the plan.
    if (new RegExp(String.raw`\b${name}\s+(?:alone|only|on\s+its\s+own|by\s+itself)\b|\b(?:only|just)\s+(?:count(?:ing)?\s+)?${name}\b|\bcount(?:ing)?\s+(?:only\s+|just\s+)?${name}\b`, 'i').test(s)) return true;
    if (new RegExp(String.raw`^\s*(?:[\w-]+\s*){0,2}(?:,\s*)?(?:all\s+(?:of\s+(?:them|it)\s+)?(?:from|through|via|in|on)\s+${name}\b|(?:is|are|was|were)\s+(?:all\s+)?${name}['’]s?(?=[\s.,;]|$))`, 'i').test(tail)) return true;
  }
  return false;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The sentence around a position, and where it starts. */
function sentenceAt(text: string, at: number): { sentence: string; start: number } {
  const stops = [...text.matchAll(/[.?!](?=\s|$)/g)].map((m) => m.index!);
  const start = Math.max(-1, ...stops.filter((i) => i < at)) + 1;
  const end = stops.find((i) => i >= at) ?? text.length;
  return { sentence: text.slice(start, end), start };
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
 * must round to the plan's number, or to the figure the page shows, at the precision it was written in.
 */
function nearMiss(text: string, c: Check, ctx: BoardContext, say: Say): string | null {
  const hit = quoteOf(text, c, ctx);
  if (!hit || hit.q.either || hit.q.rough || hit.q.unit === 'times') return null;
  const { q } = hit;
  const actual = planValue(c, ctx, q);
  if (actual === null) return null;
  const unit = unitOfCheck(c as Exclude<Check, { type: 'none' } | { type: 'driver' }>);
  // The page shows money to three figures ("$8.15M") and other numbers whole, so a quote may round the figure the page
  // shows, at the precision the quote was written in. Nothing else counts as the plan's number.
  const plain = unit === 'money' ? say.money(actual) : unit === 'pct' ? `${Math.round(actual)}%` : unit === 'days' ? `${Math.round(actual)} days` : String(Math.round(actual));
  const shownValue = unit === 'money' ? (quotedNumbers(plain)[0]?.value ?? actual) : Math.round(actual);
  const v = Math.abs(q.value);
  // The shown figure counts only for a quote written as finely as the page writes it: "$8.15M" may stand for the
  // shown $8.15M, but "$8.1M" is read against the plan's $8,153,975 and misses.
  const shownStep = unit === 'money' ? (quotedNumbers(plain)[0]?.halfStep ?? 0) : 0.5;
  if (Math.abs(v - actual) <= q.halfStep + 1e-9 || (q.halfStep <= shownStep + 1e-9 && Math.abs(v - shownValue) <= q.halfStep + 1e-9)) return null;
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
  const byLabel = c.type === 'scenario' && namedByLabel(text, ctx.scenarios.find((x) => x.scenario.id === c.scenario)?.scenario.label ?? '');
  if (need.length && !need.some((k) => t.has(k)) && !byLabel) return `The line does not name what was checked (${checkedName(c, ctx)}).`;
  if (c.type === 'driver' || c.type === 'none') return null;
  if (!quoteOf(text, c, ctx)) {
    const other = unitOfCheck(c) === 'pct' ? otherSide(quotedNumbers(text), c.value) : undefined;
    if (other) return `The line gives ${other.raw}, the other side of the ${c.value}% that was checked.`;
    return 'The check passed, but the line does not quote the number it checked.';
  }
  return null;
}

const INPUT_NAME = { leads: 'leads a month', leadToOpp: 'the lead to opportunity rate', oppToWin: 'the win rate', dealSize: 'deal size', daysToClose: 'days to close' };
/** What a check is of, in the page's words: "the bad year (P10)". */
function checkedName(c: Check, ctx: BoardContext): string {
  const ch = 'channel' in c ? ctx.plan.channels.find((x) => x.id === c.channel)?.name.trim() : undefined;
  const of = ch ? ` in ${ch}` : '';
  if (c.type === 'result')
    return {
      pHit: 'the chance of hitting the target',
      p10: 'the bad year (P10)',
      p50: 'the middle run (P50)',
      p90: 'the good year (P90)',
      mean: 'the average result',
      wins: 'won deals',
      spend: 'spend',
      overCapacity: 'months over capacity',
    }[c.metric];
  if (c.type === 'scenario') return `the chance after "${ctx.scenarios.find((x) => x.scenario.id === c.scenario)?.scenario.label ?? c.scenario}"`;
  if (c.type === 'input' || c.type === 'history' || c.type === 'driver')
    return ((INPUT_NAME as Record<string, string>)[c.input] ?? c.input) + of;
  return 'the number';
}

const STOP = new Set(['the', 'and', 'for', 'with', 'your', 'our', 'its', 'from', 'into', 'more', 'less', 'than', 'that', 'this', 'then', 'what', 'when']);
/** The words of a what-if's label a line can name it by: "best", "channel", "dries", "quarter". */
const labelWords = (label: string) => label.toLowerCase().match(/[a-z]{4,}/g)?.filter((w) => !STOP.has(w)) ?? [];
/** True when a line names a what-if by two or more words of its own label. */
function namedByLabel(text: string, label: string): boolean {
  const said = new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const stem = (w: string) => w.replace(/(?:ies|es|s|ed|ing)$/, '');
  const stems = new Set([...said].map(stem));
  return labelWords(label).filter((w) => said.has(w) || stems.has(stem(w))).length >= 2;
}
/** A fact from a what-if ("chance after ...") that the line names by its label. */
function namesWhatIf(text: string, label: string, ctx: BoardContext): boolean {
  const m = /^(?:chance|P50|P10) after "(.+)"$/.exec(label);
  return !!m && ctx.scenarios.some((s) => s.scenario.label === m[1] && namedByLabel(text, s.scenario.label));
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
