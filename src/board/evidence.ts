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
    String.raw`|opposite|instead of|rather than|hardly|barely|scarcely|anything but|costs? (?:you|us)` +
    String.raw`|nobody|no one|no-one)\b`,
  'i',
);
/** Words that change the claim when they come right before the number: "more than 75%" is not "75%". */
const TURN_NEXT = new RegExp(
  String.raw`\b(?:more than|less than|fewer than|over|under|above|below|at least|at most|nearly|almost|up to` +
    String.raw`|beyond|exceeds?|tops?|(?:far |well |much )?` +
    String.raw`(?:greater|higher|lower|bigger|smaller|better|worse) than|north of|south of|upwards of` +
    String.raw`|in excess of|shy of|well over|well under|a mere|a measly)\s*(?:the\s+|a\s+|an\s+)?$`,
  'i',
);
/** A number written as a change rather than a level: "falls by 75%", "down 22%". */
const CHANGE_BEFORE = /\b(?:by|down|up|cut|raised|lowered)\s+(?:about\s+|around\s+|roughly\s+|some\s+)?$/i;
/** After the number: "22% lower", "75% too high", "75% of what you told the board", "75% against". */
const CHANGE_AFTER =
  /^\s*(?:lower|higher|fewer|more|less|smaller|bigger|longer|shorter|quicker|faster|slower|better|worse|too\s+(?:high|low|much|little|many|few)|against\b(?!\s+(?:a|an|the|your|our)\s+(?:[$£€]?[\d.,]+\s*(?:[MKmk]|bn|million|thousand)?\s+)?(?:target|goal|plan|budget)\b)|of\s+(?!(?:the\s+|its\s+|your\s+|our\s+)?(?:runs?|simulations?|trials?|years?|outcomes?|deals?|opportunities|opps|months|its\s+deals)\b))/i;
const RATE_AFTER = /^\s*(?:(?:in\s+)?(?:a|per|each|every)\s+(?:single\s+)?(?:month|quarter|week|day)|monthly|quarterly|weekly)\b/i;
/** A result said of every month or quarter, anywhere in its clause: "a 75% chance of hitting the target in every single quarter". */
const RATE_ANY = /\b(?:in\s+)?(?:each|every)\s+(?:single\s+)?(?:month|quarter|week|day)\b|\bper\s+(?:month|quarter|week|day)\b|\b(?:monthly|quarterly|weekly)\b/i;
/** A period other than a month after a monthly input: "320 leads a year". */
const NOT_MONTHLY = /^\s*(?:[a-z]+\s+){0,2}(?:(?:a|per|each|every)\s+(?:single\s+)?(?:year|quarter|week|day)|annually|yearly|quarterly|weekly|daily|in\s+total|over\s+the\s+(?:year|period))\b/i;
/** A limit said after the number: "95 days at the very most", "22% or more". */
const LIMIT_AFTER = /^\s*(?:at\s+(?:the\s+)?(?:very\s+)?(?:most|least|best|worst)|or\s+(?:more|less|fewer|so|above|below|over|under)|max(?:imum)?|min(?:imum)?|tops|at\s+a\s+push)\b/i;
/** The number given as a gap from the target or the plan: "$6.4M adrift of the target", "$6.4M on top of the target". */
const GAP_AFTER = /^\s*(?:adrift|short|shy|ahead|behind|over|under|above|below|on\s+top|beyond|in\s+excess)\s+(?:of\s+)?(?:the\s+|your\s+|our\s+)?(?:target|goal|plan)\b/i;
/** A condition that makes the number about a different plan from the one checked. */
const CONDITION = new RegExp(
  String.raw`\b(?:without|after|if|even if|even with|with (?:\w+\s+){0,2}(?:more|fewer|less|extra|another|no)` +
    String.raw`|with\s+(?:half|double|twice|a\s+third|a\s+quarter)|once|unless|assuming|provided|should|when|whenever` +
    String.raw`|last (?:year|quarter|month)|next (?:year|quarter|month)|alone|by itself|on its own` +
    String.raw`|in the first (?:quarter|month|half|few months)|before (?:January|February|March|April|May|June|July|August|September|October|November|December|the end)` +
    String.raw`|against\s+a\s+(?:\w+\s+){0,2}(?:target|goal)|dr(?:y|ies)\s+up|switched off|turned off` +
    String.raw`|in a (?:bad|good|weak|strong) year|in a (?:downturn|recession)|stretch|P80|P20)\b`,
  'i',
);
/** A rank against other channels or plans. */
const RANK = new RegExp(
  String.raw`\b(?:lowest|highest|best|worst|biggest|smallest|largest|fastest|slowest|quickest|strongest|shortest|longest` +
    String.raw`|weakest|cheapest|priciest|every other|any other|all (?:the )?other)\b` +
    String.raw`|\b(?:quicker|faster|slower|better|worse|higher|lower|bigger|smaller|more|less|longer|shorter) than ` +
    String.raw`(?:every|any|all|the rest)\b`,
  'i',
);
/** First or last place: "the longest", "more than any other". Read as the top or the bottom of the channels. */
const RANK_TOP = /\b(?:highest|biggest|largest|longest|slowest|most|strongest|priciest)\b|\b(?:more|higher|bigger|longer|slower) than (?:every|any|all|the rest)\b/i;
const RANK_BOTTOM = /\b(?:lowest|smallest|shortest|fastest|quickest|least|weakest|cheapest|fewest)\b|\b(?:less|lower|smaller|shorter|quicker|faster|fewer) than (?:every|any|all|the rest)\b/i;
/** The low or high end of the plan's own range. */
const LOW_END = /\b(?:low(?:er)?\s+end|bottom\s+(?:end|of)|floor|minimum|at\s+(?:the\s+)?(?:very\s+)?least)\b/i;
const HIGH_END = /\b(?:high(?:er)?\s+end|top\s+(?:end|of)|tops?\s+out|peaks?\s+at|maxes?\s+out|caps?\s+out|ceiling|maximum|at\s+(?:the\s+)?(?:very\s+)?most)\b/i;
const UP = /\b(?:rises?|rising|rose|raises?|raising|raised|pushes up|ups|climbs?|climbing|improves?|improving|improvement|grows?|growing|goes up|up to|jumps?|increases?|lifts?|lift|recovers?|rebounds?|helps?|boosts?|gains?|a gain|better|transforms?|is free|costs? nothing|for free|no downside)\b/i;
const DOWN = /\b(?:falls?|falling|fell|drops?|dropping|dropped|slips?|slipping|sinks?|sank|decreases?|shrinks?|goes down|down to|worsens?|slides?|trims?|knocks?|lowers?|reduces?|hurts?|worse|drags?|dents?|costs? (?:you|us|the plan))\b/i;
const SAME_WORDS = /\b(?:unchanged|stays?(?: at)?|holds?(?: at)?|no change|flat|the same|steady|barely (?:moves|changes|shifts)|hardly (?:moves|changes|shifts)|exactly what|little change|makes no difference)\b/i;
const GOAL = String.raw`(?:the\s+|your\s+|our\s+|its\s+)?(?:target|goal|number\s+(?:you|we)\s+need|what\s+(?:you|we)\s+need|plan)\b`;
const ABOVE_TARGET = new RegExp(
  String.raw`\b(?:above|over|ahead of|beats?|clears?|exceeds?|more than|higher than|past|hits?|meets?|makes?|reaches?|on top of|enough to (?:hit|reach|make|meet|beat))\s+` + GOAL +
    String.raw`|\b(?:target|goal)\s+(?:met|hit|reached|made|cleared|beaten)\b`,
  'i',
);
const BELOW_TARGET = new RegExp(
  String.raw`\b(?:below|under|short of|miss(?:es)?|less than|lower than|behind|adrift of|shy of|not enough (?:for|to hit))\s+` + GOAL +
    String.raw`|\bleaves?\s+(?:you\s+|us\s+)?short\b|\bfalls?\s+short\b|\bcomes?\s+(?:up\s+|in\s+)?short\b`,
  'i',
);
/** A result said to be about the target: "roughly the target", "on target". */
const AT_TARGET = /\b(?:roughly|about|around|close to|near|nearly|almost|just about|right at|bang on|level with|in line with)\s+(?:the\s+|your\s+|our\s+)?(?:target|goal)\b|\bon\s+target\b|\bat\s+(?:the\s+)?target\b/i;
/** A result said to equal another: "the same as the middle result". */
const SAME_AS = /\b(?:the\s+same\s+as|same\s+as|equal\s+to|level\s+with|matches|no\s+different\s+from|as\s+much\s+as)\b/i;
const ABOVE_PLAN = /\b(?:ahead of|above|higher than|better than|beats?|more than|over|kinder than)\s+(?:the\s+|your\s+|our\s+)?plan\b|\b(?:plan|\d+%\s+in\s+the\s+plan)\b[^.,;]{0,30}\b(?:cautious|conservative|too\s+low|pessimistic|modest)\b/i;
const BELOW_PLAN = /\b(?:behind|below|lower than|worse than|under|less than|short of|harsher than)\s+(?:the\s+|your\s+|our\s+)?plan\b|\b(?:plan|\d+%\s+in\s+the\s+plan)\b[^.,;]{0,30}\b(?:optimistic|generous|too\s+high|ambitious|bold)\b/i;
const SAME_PLAN = /\b(?:same as|in line with|matches|equal to|level with|backs|supports|confirms|bears out)\s+(?:the\s+|your\s+|our\s+)?(?:\d+%\s+in\s+the\s+)?plan\b|\b(?:backs|supports|confirms|bears out)\s+the\s+\d+%|\bexactly\s+(?:what|as)\s+(?:you|the\s+plan)\s+(?:planned|assumed|expected|said)|\bas\s+(?:you\s+)?planned\b/i;
const PLANNED = String.raw`(?:the\s+|your\s+)?(?:plan|planned|assumed|expected|forecast|you\s+(?:planned|assumed|expected|forecast))\b`;
const QUICKER_PLAN = new RegExp(String.raw`\b(?:quicker|faster|sooner|shorter)\s+than\s+` + PLANNED, 'i');
const SLOWER_PLAN = new RegExp(String.raw`\b(?:slower|longer|later)\s+than\s+` + PLANNED, 'i');
/** A comparison the check has no fact for: "worse than a coin toss", "a better plan than today". */
const COMPARE = /\b(?:better|worse|kinder|harsher)\s+than\s+(?!(?:the\s+|your\s+|our\s+)?(?:plan|target|goal|today)\b)|\bcoin\s+toss\b|\bcoin\s+flip\b/i;
/** Revenue called something else: the plan counts new bookings. */
const NOT_BOOKINGS = /\b(?:profit|profits|margin|EBITDA|net\s+income|cash\s+in\s+the\s+bank|earnings)\b/i;
/** A chance called a certainty. */
const CERTAIN = /\b(?:certain|certainty|guaranteed|a\s+sure\s+thing|in\s+the\s+bag|locked\s+in|definitely|no\s+doubt|bound\s+to|nailed\s+on|(?:looks?|is|feels?)\s+safe|as\s+good\s+as\s+(?:done|certain|won|banked)|bank\s+on|count\s+on|a\s+done\s+deal|home\s+and\s+dry|no\s+risk|risk[- ]free)\b/i;
/** "Most years", "your most likely outcome": the usual case, which P10 and P90 are not. */
const USUAL = /\b(?:most\s+likely|likeliest|typical(?:ly)?|usual(?:ly)?|normal(?:ly)?|expected|expect\s+(?:that|this|it)|most\s+years|every\s+year|the\s+norm)\b/i;
const BAD_YEAR = /\b(?:bad|weak|poor|worst)\s+(?:year|case)\b|\bdownside\b/i;
const ORDER_WRONG = /\b(?:good|strong|best)\s+(?:year|case)\b[^.,;]{0,40}\b(?:less|lower|smaller|fewer|worse)\b|\b(?:bad|weak|worst)\s+(?:year|case)\b[^.,;]{0,40}\b(?:more|higher|bigger|better)\b/i;
const SLACK = /\b(?:slack|spare\s+capacity|room\s+to\s+spare|never|not\s+once|no\s+month|in\s+every\s+month|every\s+single\s+month)\b/i;
const LEAST = /\b(?:least|hardly|barely|scarcely|doesn(?:'|’)?t\s+matter|don(?:'|’)?t\s+matter|irrelevant|minor|negligible|no\s+(?:real\s+)?(?:effect|impact|difference))\b/i;
const OF_LEADS = /\bof\s+(?:its\s+|their\s+|the\s+|all\s+)?leads\b/i;
const EVERY_LEAD = /\b(?:every|each|all)\s+(?:[\w-]+\s+){0,2}leads?\b/i;
const IN_FILE = /\b(?:in|from)\s+your\s+(?:file|CRM|history|data|export)\b|\byour\s+file\s+shows\b/i;

/** Words about the model or the plan's own period, which add no condition: "after 4,000 runs", "next year". */
function noise(plan: Plan): RegExp {
  const year = /^\d{4}/.exec(plan.startMonth)?.[0];
  const period = plan.months === 12 ? String.raw`|\b(?:next|this|the\s+coming)\s+year\b|\bin\s+12\s+months\b|\bover\s+the\s+year\b` : '';
  return new RegExp(
    String.raw`\b(?:after|across|over|from|in)\s+[\d,]+\s+(?:runs|simulations|trials)\b|\bonce\s+the\s+market\s+mood\s+is\s+(?:counted|included|in|added)\b` +
      String.raw`|\bwith\s+the\s+market\s+mood\b|\b(?:if|when)\s+nothing\s+(?:else\s+)?changes\b|\bas\s+(?:it|things|the\s+plan)\s+stands?\b` +
      String.raw`|\bin\s+the\s+period\b|\bover\s+the\s+period\b` + period + (year ? String.raw`|\bin\s+${year}\b` : ''),
    'gi',
  );
}
const blank = (s: string, re: RegExp) => s.replace(re, (m) => ' '.repeat(m.length));

/** How each preset what-if is named in a line, and the words that would name the opposite change. */
const WHATIF: Record<string, { says: RegExp; opposite: RegExp }> = {
  'budget-cut': { says: /\b(?:\d+%\s+)?budget\s+cuts?\b|\bcut(?:ting)?\s+the\s+budget\b|\bbudget\s+(?:is\s+)?cut\b|\bhalf\s+the\s+budget\b/i, opposite: /\b(?:budget|spend)\s+(?:rise|increase|boost)|\b(?:raising|increasing|doubling)\s+(?:the\s+)?(?:budget|spend)\b/i },
  'longer-cycle': { says: /\b\d+\s+days\s+(?:longer|shorter)\b/i, opposite: /\b\d+\s+days\s+(?:shorter|quicker|faster|sooner)\b/i },
  'smaller-deals': { says: /\bdeals?\s+\d+%\s+(?:smaller|bigger|larger)\b|\bdeal\s+size\s+(?:down|up)\s+\d+%|\b(?:smaller|bigger|larger)\s+deals\b/i, opposite: /\bdeals?\s+\d+%\s+(?:bigger|larger)\b|\bdeal\s+size\s+up\b|\b(?:bigger|larger)\s+deals\b/i },
  'price-up': { says: /\bprice\s+(?:rises?|up|increases?|hikes?)\b|\b\d+%\s+price\s+(?:rise|increase|hike)\b|\brais(?:e|ing)\s+(?:the\s+)?prices?\b/i, opposite: /\bprice\s+(?:cuts?|drops?|falls?|down)\b|\b(?:cutting|lowering)\s+(?:the\s+)?prices?\b/i },
  'two-reps': { says: /\b(?:two|2)\s+(?:more|extra|new)\s+(?:sales\s+)?reps\b|\bhir(?:e|es|ing)\s+two\b/i, opposite: /\b(?:fewer|losing|lose|cutting|cut)\s+(?:two\s+)?reps\b/i },
  'best-dries-up': { says: /\bdr(?:y|ies)\s+up\b|\bswitched\s+off\b|\bturned\s+off\b/i, opposite: /$^/ },
};
const ALL_WHATIFS = new RegExp(Object.values(WHATIF).map((w) => w.says.source).join('|'), 'gi');

/** The direction a line gives the chance: 1 up, -1 down, 0 the same, null none. */
function direction(s: string): 1 | -1 | 0 | null {
  if (SAME_WORDS.test(s)) return 0;
  if (UP.test(s)) return 1;
  if (DOWN.test(s)) return -1;
  return null;
}

/** The values of one input across the plan's channels, or the file's, for ranks and comparisons. */
function valuesOf(c: Extract<Check, { type: 'input' } | { type: 'history' }>, ctx: BoardContext): Map<string, number> {
  const out = new Map<string, number>();
  for (const ch of ctx.plan.channels.filter((x) => x.on)) {
    if (c.type === 'input') out.set(ch.id, shown(c.input, ch[c.input].likely));
    else {
      const h = ctx.history[ch.id];
      const v = h && (c.input === 'oppToWin' ? h.winRate : c.input === 'dealSize' ? h.deal?.likely : h.days?.likely);
      if (v !== null && v !== undefined) out.set(ch.id, shown(c.input, v));
    }
  }
  return out;
}

/** A comparison with another named channel: 1 when the line says this one is higher, -1 lower, null none. */
function versus(sentence: string, input: Lever): 1 | -1 | null {
  if (input === 'daysToClose') {
    if (/\b(?:sooner|quicker|faster|shorter)\s+than\b|\bless\s+time\s+than\b/i.test(sentence)) return -1;
    if (/\b(?:later|slower|longer)\s+than\b|\bmore\s+time\s+than\b/i.test(sentence)) return 1;
  }
  if (/\bbeats?\b|\b(?:higher|more|bigger|larger|better)\b|\bout(?:does|performs|sells)\b|\babove\b/i.test(sentence)) return 1;
  if (/\b(?:lower|less|fewer|smaller|worse)\b|\btrails?\b|\bbelow\b|\bbehind\b/i.test(sentence)) return -1;
  return null;
}

/** The sentence and the clause around a position: clauses end at punctuation and at "so", "but", "which", "and". */
function around(text: string, at: number, len: number): { sentence: string; clause: string; before: string; after: string } {
  // A sentence ends at a full stop, question or exclamation mark before a space or the end, so "$7.2M" is one number.
  const stops = [...text.matchAll(/[.?!](?=\s|$)/g)].map((m) => m.index!);
  const sStart = Math.max(-1, ...stops.filter((i) => i < at)) + 1;
  const sEnd = stops.find((i) => i >= at + len) ?? text.length;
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

/** Where the checked number sits in a line, so the page can mark the number and not the sentence. */
export function checkedAt(text: string, c: Check, ctx: BoardContext): { start: number; end: number } | null {
  if (c.type === 'none' || c.type === 'driver') return null;
  const unit: Fact['unit'] =
    c.type === 'scenario' ? 'pct' : c.type === 'result' ? (isShare(c.metric) ? 'pct' : c.metric === 'wins' ? 'count' : 'money') : unitOf(c.input as Lever);
  const own: Fact = { value: c.value, unit, label: 'the checked number' };
  for (const q of quotedNumbers(text)) {
    if (!matchFact(q, [own])) continue;
    const at = text.indexOf(q.raw);
    if (at >= 0) return { start: at, end: at + q.raw.length };
  }
  void ctx;
  return null;
}

/**
 * Why a line that passed its check still says something other than the checked number, or null. The check
 * reads numbers and the words around them, not meaning, so it catches common ways of turning a number
 * around and, where the plan has the facts, checks a stated direction, rank or comparison against them.
 */
function turnsAround(raw: string, c: Check, ctx: BoardContext): string | null {
  if (c.type === 'none') return null;
  // Words about the model itself or the plan's own period are read as spaces, so they add no condition.
  const text = blank(raw, noise(ctx.plan));
  if (c.type === 'driver') {
    if (LEAST.test(text)) return 'The line says this input matters little, but it is one of the three that move your odds most.';
    // "The biggest lever" is a claim about first place, not the top three.
    if (/\b(?:biggest|largest|most|top|number one|first)\b/i.test(text) && ctx.swings.findIndex((s) => s.channel === c.channel && s.input === c.input) !== 0) return 'The line calls it the biggest, but it is not first on the list of what moves your odds.';
    return null;
  }
  const value = c.value;
  const quotes = quotedNumbers(text);
  for (const q of quotes) {
    if (!(Math.abs(q.value - value) <= Math.max(1.01, q.halfStep, 0.025 * Math.abs(value)))) continue;
    const at = text.indexOf(q.raw);
    if (at < 0) continue;
    const { sentence, clause, after } = around(text, at, q.raw.length);
    const turn = TURN_CLAUSE.exec(clause);
    if (turn) return `The line turns the checked number around ("${turn[0]}"), so it would vouch for a different claim.`;
    const next = TURN_NEXT.exec(text.slice(0, at));
    if (next) return `The line says "${next[0].trim()}" the checked number, which is a different claim from the number itself.`;
    if (CHANGE_BEFORE.test(text.slice(0, at)) || CHANGE_AFTER.test(after)) return 'The line gives the checked number as a change or a share of something else, and the check is of a level.';
    const gap = GAP_AFTER.exec(after);
    if (gap) return `The line gives the checked number as a gap ("${gap[0].trim()}"), and the check is of a level.`;
    const limit = LIMIT_AFTER.exec(after);
    const ownLimit = c.type === 'result' && ((c.metric === 'p10' && /^\s*or\s+(?:less|below|under)\b/i.test(after)) || (c.metric === 'p90' && /^\s*or\s+(?:more|above|over)\b/i.test(after)));
    if (limit && !ownLimit) return `The line gives the checked number as a limit ("${limit[0].trim()}"), which is a different claim.`;
    if (c.type === 'input' ? (c.input === 'leads' && NOT_MONTHLY.test(after)) : RATE_AFTER.test(after) || ((c.type === 'scenario' || (c.type === 'result' && c.metric !== 'overCapacity')) && RATE_ANY.test(after))) return c.type === 'input' ? 'The line gives a monthly number for a different period.' : 'The line gives the checked number per month or per quarter, which is not how the plan measures it.';
    if (COMPARE.test(sentence)) return `The line compares the number with something the check does not test ("${COMPARE.exec(sentence)![0]}").`;
    // A condition anywhere in the sentence counts, unless it sits in a clause with a number of its own.
    const conditional = (): string | null => {
      const re = new RegExp(CONDITION.source, 'gi');
      for (const m of sentence.matchAll(re)) {
        // "In a bad year" is what P10 means, and "in a good year" is P90: the number's own name, not a condition.
        if (c.type === 'result' && ((c.metric === 'p10' && /\b(?:bad|weak)\s+year\b/i.test(m[0])) || (c.metric === 'p90' && /\b(?:good|strong)\s+year\b/i.test(m[0])))) continue;
        const sAt = text.indexOf(sentence);
        const own = around(text, sAt + m.index!, m[0].length);
        const others = quotedNumbers(own.clause).filter((x) => /\d/.test(x.raw) && Math.abs(x.value - value) > Math.max(1.01, x.halfStep));
        if (own.clause.includes(q.raw) || !others.length) return m[0];
      }
      return null;
    };
    if (c.type === 'scenario') {
      const s = ctx.scenarios.find((x) => x.scenario.id === c.scenario);
      const w = WHATIF[c.scenario];
      if (w && w.opposite.test(sentence) && !w.says.test(sentence.replace(w.opposite, ' '))) return 'The line describes the opposite change from the what-if that was run.';
      // "The biggest risk in the what-ifs" is checked: it must be the what-if that leaves the lowest chance.
      const rank = RANK.exec(sentence);
      if (rank) {
        const worst = Math.min(...ctx.scenarios.map((x) => x.result.pHit));
        if (!/\b(?:biggest|largest|worst)\b/i.test(rank[0]) || !s || s.result.pHit > worst) return `The line ranks the what-if ("${rank[0]}"), and it is not the worst of the ones run.`;
      }
      const diff = s ? Math.round(s.result.pHit * 100) - Math.round(ctx.base.pHit * 100) : 0;
      // The what-if's own name ("a 10% price rise", "a 20% budget cut") is not a direction.
      const says = direction(blank(sentence, ALL_WHATIFS));
      if (says !== null && Math.sign(diff) !== says) return `The line says the chance ${says > 0 ? 'rises' : says < 0 ? 'falls' : 'stays the same'}, but the what-if moves it ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'not at all'}.`;
      continue;
    }
    // A what-if named beside a plan number: "75%, and a 20% budget cut would lift it" is checked against that what-if.
    for (const s of ctx.scenarios) {
      const w = WHATIF[s.scenario.id];
      const m = w && new RegExp(w.says.source, 'i').exec(sentence);
      if (!m) continue;
      const where = around(text, text.indexOf(sentence) + m.index, m[0].length);
      const clauseOf = (x: string) => sentence.split(/[,;:]|\b(?:and|but|which|so)\b/i).find((p: string) => p.includes(x)) ?? '';
      const zone = where.clause.includes(q.raw) ? where.clause : where.clause + ' ' + sentence.slice(m.index + m[0].length);
      const says = direction(blank(zone.includes(q.raw) ? clauseOf(m[0]) || zone : zone, ALL_WHATIFS));
      const diff = Math.round(s.result.pHit * 100) - Math.round(ctx.base.pHit * 100);
      if (says !== null && Math.sign(diff) !== says) return `The line says "${s.scenario.label.toLowerCase()}" ${says > 0 ? 'lifts' : says < 0 ? 'lowers' : 'leaves'} the chance, but running it moves the chance ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'not at all'}.`;
    }
    const cond = conditional();
    if (cond) return `The line adds a condition ("${cond}"), so the number it quotes is for a different plan from the one checked.`;
    if (c.type === 'result') {
      // A number for the whole plan said of one channel: "$6.4M from Events", "You spend $1.37M on Events".
      if ([...topics(clause, ctx.plan)].some((k) => k.startsWith('ch:'))) return 'The line ties a number for the whole plan to one channel.';
      if (c.metric === 'pHit') {
        if (BELOW_TARGET.test(clause) || /\bmiss(?:es|ing)?\b/i.test(clause)) return `The line says ${q.raw} miss the target, and ${q.raw} is the chance of hitting it.`;
        if (CERTAIN.test(sentence)) return 'The line calls a chance a certainty.';
      }
      if (c.metric === 'p10' || c.metric === 'p50' || c.metric === 'p90' || c.metric === 'mean') {
        const v = ctx.base[c.metric];
        if (NOT_BOOKINGS.test(sentence)) return 'The line calls the number profit or earnings, and the plan counts new bookings.';
        if (ABOVE_TARGET.test(sentence) && v < ctx.plan.target) return 'The line says this is above the target, and it is below it.';
        if (BELOW_TARGET.test(sentence) && v >= ctx.plan.target) return 'The line says this is below the target, and it is not.';
        if (AT_TARGET.test(sentence) && Math.abs(v - ctx.plan.target) > 0.05 * ctx.plan.target) return 'The line puts this at about the target, and it is not.';
        // "The same as the middle result": checked against the result it names.
        const other = (['p10', 'p50', 'p90', 'mean'] as const).find((k) => k !== c.metric && topics(sentence.replace(/\(P\d0\)/gi, ' '), ctx.plan).has(k));
        if (other && SAME_AS.test(sentence) && Math.abs(v - ctx.base[other]) > 0.02 * Math.abs(ctx.base[other])) return 'The line says this equals another result, and it does not.';
        if ((c.metric === 'p10' || c.metric === 'p90') && USUAL.test(sentence)) return `The line calls ${c.metric.toUpperCase()} the usual outcome, and it is one year in ten.`;
        if (c.metric === 'p50' && BAD_YEAR.test(sentence)) return 'The line calls the middle result a bad year.';
        if (ORDER_WRONG.test(sentence)) return 'The line says a good year brings in less than a bad one.';
      }
      if (c.metric === 'overCapacity' && ctx.base.overCapacity > 0 && SLACK.test(sentence)) return 'The line says there is room to spare, and the team is over capacity in some months.';
      if (RANK.test(sentence)) return `The line ranks the number ("${RANK.exec(sentence)![0]}"), which the check does not test.`;
      continue;
    }
    // Inputs and history: what the number is of, ranks and comparisons with other channels, and the plan.
    if (c.input === 'oppToWin' && OF_LEADS.test(sentence)) return 'A win rate is the share of opportunities won, not of leads.';
    if (EVERY_LEAD.test(sentence) && c.input !== 'leads') return 'The line says every lead becomes a deal, which the plan does not.';
    if (c.type === 'input') {
      if (IN_FILE.test(sentence)) return 'The number is from your plan, not from your file.';
      if (ABOVE_PLAN.test(sentence) || BELOW_PLAN.test(sentence)) return 'The number is the plan’s own, so it cannot be above or below the plan.';
      const r = ctx.plan.channels.find((x) => x.id === c.channel)?.[c.input];
      if (r) {
        const hit = (['likely', 'low', 'high'] as const).filter((k) => near(unitOf(c.input), value, shown(c.input, r[k])));
        if (LOW_END.test(sentence) && !hit.includes('low')) return 'The line calls it the low end of your range, and it is not.';
        if (HIGH_END.test(sentence) && !hit.includes('high')) return 'The line calls it the top of your range, and it is not.';
      }
    }
    const values = valuesOf(c, ctx);
    const others = [...topics(sentence, ctx.plan)].filter((k) => k.startsWith('ch:') && k !== `ch:${c.channel}`).map((k) => k.slice(3));
    if (others.length && values.has(c.channel)) {
      const name = (id: string) => ctx.plan.channels.find((x) => x.id === id)?.name ?? id;
      const mine = values.get(c.channel)!;
      const rest = blank(sentence, new RegExp(`\\b${name(c.channel).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'));
      for (const o of others) {
        const theirs = values.get(o);
        if (theirs === undefined) continue;
        // "Paid search wins 22%, and Outbound wins more": a comparison in a clause that names only the other
        // channel, not after "than", is said of that channel, so it points the other way.
        const otherName = new RegExp(`\\b${name(o).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        const parts = rest.split(/[,;:]|\b(?:and|but|while|whereas)\b/i);
        let says: 1 | -1 | null = null;
        for (const p of parts) {
          const v = versus(p, c.input);
          if (v === null) continue;
          const theirsOnly = otherName.test(p) && !new RegExp(`\\bthan\\s+(?:in\\s+|at\\s+|for\\s+)?${otherName.source}`, 'i').test(p) && !/\d/.test(p.replace(otherName, ''));
          says = theirsOnly ? (v === 1 ? -1 : 1) : v;
          break;
        }
        if (says === null) continue;
        if (Math.sign(mine - theirs) !== says) return `The line compares ${name(c.channel)} with ${name(o)}, and the numbers say the opposite.`;
      }
    }
    const rank = RANK.exec(sentence);
    if (rank) {
      const all = [...values.values()];
      const top = RANK_TOP.test(sentence);
      const bottom = RANK_BOTTOM.test(sentence);
      const mine = values.get(c.channel);
      const ok = mine !== undefined && ((top && !bottom && mine >= Math.max(...all)) || (bottom && !top && mine <= Math.min(...all)));
      if (!ok) return `The line ranks the number ("${rank[0]}"), and your ${c.type === 'history' ? 'file' : 'plan'} does not bear that out.`;
    }
    if (c.type === 'history') {
      const ch = ctx.plan.channels.find((x) => x.id === c.channel);
      const h = ctx.history[c.channel];
      const actual = h && (c.input === 'oppToWin' ? h.winRate : c.input === 'dealSize' ? h.deal?.likely : h.days?.likely);
      if (ch && actual !== null && actual !== undefined) {
        const plan = shown(c.input, ch[c.input].likely);
        const file = shown(c.input, actual);
        const same = near(unitOf(c.input), file, plan);
        // For days to close, fewer is better, so "ahead of the plan" means quicker.
        const better = c.input === 'daysToClose' ? file < plan : file > plan;
        const worse = c.input === 'daysToClose' ? file > plan : file < plan;
        if (SAME_PLAN.test(sentence) && !same) return 'The line says your file matches the plan, and it does not.';
        if (ABOVE_PLAN.test(sentence) && (same || !better)) return 'The line says your file is ahead of the plan, and it is not.';
        if (BELOW_PLAN.test(sentence) && (same || !worse)) return 'The line says your file is behind the plan, and it is not.';
        if (c.input === 'daysToClose' && QUICKER_PLAN.test(sentence) && !(file < plan)) return 'The line says deals closed quicker than planned, and they took longer.';
        if (c.input === 'daysToClose' && SLOWER_PLAN.test(sentence) && !(file > plan)) return 'The line says deals closed slower than planned, and they did not.';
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
