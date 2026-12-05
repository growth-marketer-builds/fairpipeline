// The number check. Every number an AI line quotes must be a number in the plan, its results or the
// visitor's own history. A line quoting any other number is dropped. The same check runs on the fixed
// challenges, so those are held to the same rule.

export type Unit = 'money' | 'pct' | 'points' | 'days' | 'months' | 'count';

export interface Fact {
  value: number;
  unit: Unit;
  /** Where the number comes from, for the "checked" note. */
  label: string;
}

export interface Quoted {
  raw: string;
  value: number;
  /** "times" is a multiple such as "2x" or "three times": a ratio, or a rise of (n - 1) x 100%. */
  unit: Unit | 'plain' | 'times';
  /** Half the step of the last digit written: "$6.7M" was rounded to the nearest $100K, so 50,000. */
  halfStep: number;
  /** A share said as "one in four", which also stands for its other side (75%). */
  either?: boolean;
  /** Said as a rough figure: "about $1M". Money said this way may sit a little further from the fact. */
  rough?: boolean;
  /** Where the quote starts in the line, so the page marks this quote and not an earlier copy of its digits. */
  at: number;
  /** The currency written with it: "$", "£" or "€". */
  cur?: string;
}

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const WORD_RE = Object.keys(WORDS).join('|');
/** Shares and multiples said in words: "half of", "a third", "double", "twice". Read as a percent. */
const SHARE_WORDS: [RegExp, number][] = [
  [/\b(?:by\s+)?half\b(?=\s+(?:of|the(?!\s+time\b)|as|more|less|fewer|again)\b)|\bby\s+half\b|\bhalve[sd]?\b/gi, 50],
  [/\btwo[- ]thirds\b/gi, 67],
  [/\b(?:a|one)[- ]third\b/gi, 33],
  [/\bthree[- ]quarters\b/gi, 75],
  [/\b(?:a|one)[- ]quarter\b(?=\s+(?:of|more|less|fewer|as)\b)|\bby\s+a\s+quarter\b/gi, 25],
  [/\b(?:a|one)[- ]fifth\b/gi, 20],
  [/\btwo[- ]fifths\b/gi, 40],
  [/\b(?:a|one)[- ]tenth\b/gi, 10],
  [/\b(?:double[sd]?|doubling|twice)\b/gi, 100],
  [/\b(?:triple[sd]?|tripling)\b/gi, 200],
  [/\b(?:quadruple[sd]?|quadrupling)\b/gi, 300],
];

const CUR: Record<string, string> = {
  $: '$', '£': '£', '€': '€', '¥': '¥', '₹': '₹', USD: '$', 'US$': '$', GBP: '£', EUR: '€', JPY: '¥', INR: '₹', CHF: 'CHF',
  CAD: 'C$', 'C$': 'C$', AUD: 'A$', 'A$': 'A$', DOLLARS: '$', DOLLAR: '$', BUCKS: '$', EUROS: '€', EURO: '€', POUNDS: '£',
  QUID: '£', YEN: '¥', RUPEES: '₹', FRANCS: 'CHF',
};

/** Labels that contain digits but are names, not quoted numbers: "P10", "Q3", "the 10th percentile". */
const NAMES = /\b(?:P10|P20|P50|P80|P90|Q[1-4]|H[12]|FY\s?\d{2,4}|\d+(?:st|nd|rd|th))\b/gi;

function halfStepOf(digits: string, mult: number): number {
  const [int = '', dec = ''] = digits.split('.');
  if (dec) return (0.5 * mult) / 10 ** dec.length;
  const trailing = int.match(/0*$/)![0].length;
  return 0.5 * mult * 10 ** Math.min(trailing, Math.max(0, int.length - 1));
}

/** Finds every number in a line and what it seems to measure. */
export function quotedNumbers(text: string): Quoted[] {
  // Every replacement keeps the length, so a position in `s` is the same position in the line.
  const blank = (m: string) => ' '.repeat(m.length);
  let s = text.replace(NAMES, blank).replace(/[−]/g, '-');
  const out: Quoted[] = [];
  // "One in four", "three runs in four", "1 in 10": a share, read as a percent. Its other side counts too, since
  // "one run in four misses" says the same as "three in four hit".
  s = s.replace(new RegExp(`\\b(${WORD_RE}|\\d+)[\\s-]+(?:(?:[a-z]+\\s+)?(?:runs?|times?|deals?|plans?|years?|months?|quarters?|weeks?|cases?|buyers?|trials?|leads?|opportunities|opps)\\s+)?(?:in|out\\s+of)[\\s-]+(${WORD_RE}|\\d+)\\b(?!\\s*(?:%|per\\s?cent|percent|points?|days?|weeks?|months?|years?|quarters?|k\\b|m\\b|million|thousand|hundred|[-.,]\\d))`, 'gi'), (m: string, a: string, b: string, at: number) => {
    const n = WORDS[a.toLowerCase()] ?? Number(a);
    const d = WORDS[b.toLowerCase()] ?? Number(b);
    if (!(n > 0 && d > n && d <= 100)) return m;
    out.push({ raw: m.trim(), value: (100 * n) / d, unit: 'pct', halfStep: 0.5, either: true, at });
    return blank(m);
  });

  // A currency before the figure ("$", "¥", "C$", "CHF") or written after it ("euros", "GBP", "Swiss francs").
  const re = new RegExp(
    String.raw`((?:\bUS|\b[CA])?[$£€¥₹]|\b(?:USD|GBP|EUR|JPY|INR|CHF|CAD|AUD)\s?)?(-?\d(?:[\d,]*\d)?(?:\.\d+)?)\s*` +
      String.raw`(%|\s?per\s?cent\b|\s?(?:points?|pts|percentage points)\b|\s?(?:million|mm|mn|m|bn|k|thousand)\b` +
      String.raw`|\s?days?\b|\s?(?:months?|weeks?)\b|\s?(?:x|times)\b)?` +
      String.raw`(\s*(?:(?:US|Swiss|Canadian|Australian|Hong\s+Kong|Singapore|New\s+Zealand)\s+)?(?:dollars?|bucks|euros?|pounds|quid|yen|rupees|francs|USD|GBP|EUR|JPY|INR|CHF|CAD|AUD)\b)?`,
    'gi',
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const digits = m[2]!.replace(/,/g, '').replace(/^-/, '');
    if (!digits || digits === '-') continue;
    // A minus sign counts only when it is not a dash between two figures: "-75%" is negative, "60-75%" and
    // "$6.4M - $10.2M" are ranges. "Minus 75%", "negative 75%" and money in brackets, "($6.4M)", are negative too.
    const at = m.index;
    const minusAt = at + m[0].indexOf(m[2]!);
    const end = at + m[0].trimEnd().length;
    const afterFigure = (i: number) => /(?:\d|%|\d\s?(?:[mk]|mm|bn|million|thousand|days?|points?))\s*$/i.test(s.slice(0, i));
    const negative = m[2]!.startsWith('-') && (!!m[1] || !afterFigure(minusAt));
    const signBefore = !!m[1] && /-\s*$/.test(s.slice(0, at)) && !afterFigure(s.slice(0, at).lastIndexOf('-'));
    const signWord = /\b(?:minus|negative)\s+$/i.test(s.slice(0, at));
    const brackets = (!!m[1] || !!m[4]) && /\(\s*$/.test(s.slice(0, at)) && /^\s*\)/.test(s.slice(end));
    const tail = (m[3] ?? '').trim().toLowerCase();
    let value = Number(digits);
    let mult = 1;
    let unit: Quoted['unit'] = m[1] || m[4] ? 'money' : 'plain';
    if (/^(million|mm|mn|m)$/.test(tail)) [mult, unit] = [1e6, 'money'];
    else if (tail === 'bn') [mult, unit] = [1e9, 'money'];
    else if (/^(k|thousand)$/.test(tail)) [mult, unit] = [1e3, 'money'];
    else if (tail === '%' || /^per\s?cent$/.test(tail)) unit = 'pct';
    else if (/point|pts/.test(tail)) unit = 'points';
    else if (/^days?$/.test(tail)) unit = 'days';
    else if (/^months?$/.test(tail)) unit = 'months';
    else if (/^weeks?$/.test(tail)) [mult, unit] = [7, 'days'];
    else if (/^(x|times)$/.test(tail)) unit = 'times';
    // A year on its own is a date, not a figure.
    if (unit === 'plain' && /^(19|20)\d{2}$/.test(digits)) continue;
    value *= mult * (negative || signBefore || signWord || brackets ? -1 : 1);
    const rough = unit === 'money' && /\b(?:about|around|roughly|approximately|some|close\s+to)\s+$/i.test(s.slice(0, m.index));
    const word = m[4]?.trim().toUpperCase().replace(/\s+/g, ' ');
    const cur = m[1]
      ? CUR[m[1].trim().toUpperCase()]
      : word
        ? /^(?:US |DOLLAR|BUCKS)/.test(word)
          ? '$'
          : /^(?:CANADIAN|AUSTRALIAN|HONG KONG|SINGAPORE|NEW ZEALAND) /.test(word)
            ? `${word.split(' ')[0]} $`
            : CUR[word.replace(/^SWISS /, '')]
        : undefined;
    out.push({ raw: text.slice(at, at + m[0].trimEnd().length), value, unit, halfStep: halfStepOf(digits, mult), at, ...(cur ? { cur } : {}), ...(rough ? { rough } : {}) });
  }
  // Numbers in words: "two reps", "sixty-five percent", "ninety days".
  let rest = s;
  for (const [re, v] of SHARE_WORDS) {
    rest = rest.replace(re, (m: string, at: number) => {
      out.push({ raw: m.trim(), value: v, unit: 'pct', halfStep: 0.5, at });
      return blank(m);
    });
  }
  // "A dozen" and "dozens" are counts of twelve.
  rest = rest.replace(/\b(?:a|one)\s+dozen\b|\bdozens?\b/gi, (m: string, at: number) => {
    out.push({ raw: m.trim(), value: 12, unit: 'plain', halfStep: 0.5, at });
    return blank(m);
  });
  const wordRe = new RegExp(
    `\\b(${WORD_RE})(?:[- ](${WORD_RE}))?\\b(\\s+(?:per\\s?cent|percent|days?|months?|weeks?|points?|percentage points|million|billion|thousand|times))?`,
    'gi',
  );
  for (const w of rest.matchAll(wordRe)) {
    const a = WORDS[w[1]!.toLowerCase()]!;
    const b = w[2] ? WORDS[w[2].toLowerCase()]! : 0;
    const value = a === 100 ? 100 : b === 100 ? a * 100 : a + b;
    const tail = (w[3] ?? '').trim().toLowerCase();
    const mult = tail === 'million' ? 1e6 : tail === 'billion' ? 1e9 : tail === 'thousand' ? 1e3 : 1;
    const unit: Quoted['unit'] =
      mult > 1 ? 'money'
      : tail === 'times' ? 'times'
      : /cent/.test(tail) ? 'pct'
      : tail.startsWith('day') || tail.startsWith('week') ? 'days'
      : tail.startsWith('month') ? 'months'
      : tail.startsWith('point') ? 'points'
      : 'plain';
    const sign = /\b(?:minus|negative)\s+$/i.test(rest.slice(0, w.index!)) ? -1 : 1;
    out.push({ raw: w[0], value: sign * (tail.startsWith('week') ? value * 7 : value) * mult, unit, halfStep: 0.5 * mult, at: w.index! });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Counts this small are fine without a source: "one channel", "two reps", "three questions". */
const FREE_COUNTS = new Set([1, 2, 3]);

function close(q: Quoted, f: Fact): boolean {
  // A negative figure is a change or a gap, never a level: "-75%" is not the 75% chance.
  if (q.value < 0 && !(f.unit === 'points' || /\b(?:gap|change)\b/.test(f.label))) return false;
  const a = Math.abs(f.value);
  const d = Math.abs(Math.abs(q.value) - a);
  switch (f.unit) {
    case 'money':
      // Within 1%, or rounded as written, capped at 2.5% (so "$7M" cannot stand for $7.2M).
      // Said as "about $1M", up to 6%, so a $0.95M gap can be "about $1M" but $7.2M is never "about $8M".
      return d <= Math.max(0.01 * a, Math.min(q.halfStep, (q.rough ? 0.06 : 0.025) * a)) + 1e-9;
    case 'pct':
    case 'points':
      // Shares are shown as whole percents, so within one point.
      return d <= Math.max(1, q.halfStep) + 1e-9;
    default:
      return d <= Math.max(0.5, 0.01 * a, Math.min(q.halfStep, 0.05 * a)) + 1e-9;
  }
}

const SAME: Record<Quoted['unit'], Unit[]> = {
  money: ['money'],
  pct: ['pct', 'points'],
  points: ['points', 'pct'],
  days: ['days'],
  months: ['months', 'count'],
  count: ['count'],
  plain: ['count', 'days', 'months'],
  times: ['count'],
};

/** Which fact, if any, a quoted number matches. With `fits`, only a fact the line is about counts. */
export function matchFact(q: Quoted, facts: Fact[], fits?: (f: Fact) => boolean): Fact | null {
  for (const f of facts) if (SAME[q.unit].includes(f.unit) && close(q, f) && (!fits || fits(f))) return f;
  if (q.either) return matchFact({ ...q, value: 100 - q.value, either: false }, facts, fits);
  // "2x the leads" is also a rise of 100%.
  if (q.unit === 'times') return matchFact({ ...q, unit: 'pct', value: (q.value - 1) * 100 }, facts, fits);
  return null;
}

export interface LineCheck {
  ok: boolean;
  /** Quoted numbers that are not in the plan. */
  unknown: string[];
  matched: { raw: string; label: string }[];
  /** How many numbers the line quotes. */
  numbers: number;
  /** Claims the check cannot reach: an unsourced "3 customers", or "hundreds", "most" and the like. */
  loose: string[];
}

/**
 * Checks every number in a line against the plan. With `fits`, a number only counts when it matches a
 * fact the line is about, so a true number cannot be borrowed for a different claim.
 */
export function checkLine(text: string, facts: Fact[], fits?: (f: Fact) => boolean): LineCheck {
  const qs = quotedNumbers(text);
  const unknown: string[] = [];
  const matched: { raw: string; label: string }[] = [];
  const loose: string[] = [];
  for (const q of qs) {
    if (q.unit === 'plain' && FREE_COUNTS.has(q.value)) {
      // "two reps" needs no source, but "3 customers" is a claim about the business. Unless it is a number
      // in the plan, the line cannot carry a badge.
      if (countsSomething(text, q) && !matchFact(q, facts, fits)) loose.push(q.raw);
      continue;
    }
    const f = matchFact(q, facts, fits);
    if (f) matched.push({ raw: q.raw, label: f.label });
    else unknown.push(q.raw);
  }
  for (const m of text.matchAll(VAGUE)) loose.push(m[0]);
  return { ok: unknown.length === 0, unknown, matched, numbers: qs.length, loose };
}

/** Business things a small count can claim about: "lost 3 customers", "two of your top accounts". */
const COUNTED = new RegExp(
  String.raw`^(?:\s+(?:of\s+)?(?:your|our|the|their|its|top|best|biggest|largest|key|new|old|lost|won|big` +
    String.raw`|main)){0,4}\s+(?:customers?|clients?|logos?|accounts?|deals?|wins?|buyers?|firms?|companies` +
    String.raw`|company|users?|partners?|contracts?|renewals?|churned)\b`,
  'i',
);

function countsSomething(text: string, q: Quoted): boolean {
  let from = 0;
  for (;;) {
    const at = text.indexOf(q.raw, from);
    if (at < 0) return false;
    if (COUNTED.test(text.slice(at + q.raw.length))) return true;
    from = at + q.raw.length;
  }
}

/** Amounts with no number to check. A line with one of these is an opinion, however its numbers check out. */
export const VAGUE = new RegExp(
  String.raw`\b(?:hundreds|thousands|millions|dozens of|scores of` +
    String.raw`|most (?:firms|companies|teams|plans|deals|founders|boards|buyers|customers|of)|the majority` +
    String.raw`|a majority|nearly all|almost all|virtually all|every (?:firm|company|team|board|founder|buyer)` +
    String.raw`|several|many|a few|a handful|plenty of|lots of|numerous|countless)\b`,
  'gi',
);
