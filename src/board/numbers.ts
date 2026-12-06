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
const NAMES = /\b(?:P10|P20|P50|P80|P90|Q[1-4]|H[12]|FY\s?\d{2,4}|\d+(?:st|nd|rd|th)|top[- ]\d{1,2})\b/gi;

/**
 * Half the step of the last digit written. Only money is rounded at a trailing zero ("$7M", "$18,000"): a share,
 * a count or a number of days is read as exact, so "100%" or "70%" is not a rounded 75%, nor "320" a rounded 323.
 */
function halfStepOf(digits: string, mult: number, money = true): number {
  const [int = '', dec = ''] = digits.split('.');
  if (dec) return (0.5 * mult) / 10 ** dec.length;
  if (!money) return 0.5 * mult;
  const trailing = int.match(/0*$/)![0].length;
  return 0.5 * mult * 10 ** Math.min(trailing, Math.max(0, int.length - 1));
}

/** A noun right before a bracket: "Spend ($1.37M)", "the bad year figure ($6.4M)". A verb or a preposition is not. */
const ASIDE_BEFORE = new RegExp(
  String.raw`(?:\b[A-Za-z][\w'’-]*|\bP\d{2})\s*$(?<!\b(?:is|are|was|were|be|been|being|at|of|to|by|from|with|for|on|in|into|than|about|around|roughly` +
    String.raw`|wins?|won|books?|booked|gives?|gave|shows?|showed|reads?|totalled|makes?|made|hits?|nets?|netted` +
    String.raw`|brings?|brought|comes?|came|stands?|sits?|lands?|landed|ends?|ended|spent|earned|loses?|lost` +
    String.raw`|takes?|took|needs?|needed|leaves?|left|puts?|reaches|reached|equals?)\s*)`,
  'i',
);

/** Finds every number in a line and what it seems to measure. */
export function quotedNumbers(text: string): Quoted[] {
  // Every replacement keeps the length, so a position in `s` is the same position in the line.
  const blank = (m: string) => ' '.repeat(m.length);
  // A minus sign, an en dash or a figure dash before a number reads as a minus, as a dash between figures reads as a range.
  let s = text.replace(NAMES, blank).replace(/[−\u2013‒]/g, '-');
  const out: Quoted[] = [];
  // "One in four", "three runs in four", "1 in 10": a share, read as a percent. Its other side counts too, since
  // "one run in four misses" says the same as "three in four hit".
  s = s.replace(new RegExp(`\\b(${WORD_RE}|\\d+)[\\s-]+(?:(?:[a-z]+\\s+)?(?:runs?|times?|deals?|plans?|years?|months?|quarters?|weeks?|cases?|buyers?|trials?|leads?|opportunities|opps)\\s+)?(?:in|out\\s+of|of\\s+every|of\\s+each)[\\s-]+(${WORD_RE}|\\d+)\\b(?!\\s*(?:%|per\\s?cent|percent|points?|days?|weeks?|months?|years?|quarters?|k\\b|m\\b|million|thousand|hundred|[-.,]\\d))`, 'gi'), (m: string, a: string, b: string, at: number) => {
    const n = WORDS[a.toLowerCase()] ?? Number(a);
    const d = WORDS[b.toLowerCase()] ?? Number(b);
    if (!(n > 0 && d > n && d <= 100)) return m;
    out.push({ raw: m.trim(), value: (100 * n) / d, unit: 'pct', halfStep: 0.5, either: true, at });
    return blank(m);
  });

  // "3/4", "1/5": a share written as a fraction, read as a percent.
  s = s.replace(/(?<![\d/.$£€])\b(\d)\s?\/\s?(\d{1,2})\b(?![\d/])/g, (m: string, a: string, b: string, at: number) => {
    const n = Number(a);
    const d = Number(b);
    if (!(n > 0 && d > n && d <= 10)) return m;
    out.push({ raw: m, value: (100 * n) / d, unit: 'pct', halfStep: 0.5, at });
    return blank(m);
  });

  // "$6.4-10.2M": a range written once with its sign and scale, so both ends are money.
  s = s.replace(/([$£€])(\d+(?:\.\d+)?)\s?-\s?(\d+(?:\.\d+)?)\s?(M|m|k|K|bn|B|b|million|thousand)\b/g, (m: string, cur: string, a: string, b: string, sc: string, at: number) => {
    const mult = /^(?:bn|b)$/i.test(sc) ? 1e9 : /^(?:k|thousand)$/i.test(sc) ? 1e3 : 1e6;
    const bAt = at + m.indexOf(b, cur.length + a.length);
    out.push({ raw: `${cur}${a}`, value: Number(a) * mult, unit: 'money', halfStep: halfStepOf(a, mult), at, cur: CUR[cur] });
    out.push({ raw: text.slice(bAt, at + m.length), value: Number(b) * mult, unit: 'money', halfStep: halfStepOf(b, mult), at: bAt, cur: CUR[cur] });
    return blank(m);
  });
  // "As a probability, hitting the target is 0.75": a share written as a decimal, read as a percent.
  if (/\bprobabilit(?:y|ies)\b/i.test(text))
    s = s.replace(/(?<![\d.$£€])\b0?\.(\d{1,2})\b(?![\d%])/g, (m: string, d: string, at: number) => {
      out.push({ raw: m, value: Number(`0.${d}`) * 100, unit: 'pct', halfStep: 0.5 * 10 ** (2 - d.length), at });
      return blank(m);
    });

  // A currency before the figure ("$", "¥", "C$", "CHF") or written after it ("euros", "GBP", "Swiss francs").
  const re = new RegExp(
    String.raw`((?:\bUS|\b[CA])?[$£€¥₹]|\b(?:USD|GBP|EUR|JPY|INR|CHF|CAD|AUD)\s?)?(-?\d(?:[\d,]*\d)?(?:\.\d+)?)\s*` +
      String.raw`(%|[\s-]?(?:per\s?cent|pct)\b|[\s-]?(?:points?|pts|percentage points)\b|\s?(?:million|mil|mm|mn|m|bn|b|k|thousand)\b` +
      String.raw`|[\s-]?(?:calendar\s+)?days?\b|[\s-]?(?:months?|weeks?)\b|\s?(?:x|times)\b)?` +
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
    const afterFigure = (i: number) => /(?:\d|%|\d\s?(?:[mkb]|mm|bn|million|thousand|days?|points?))\s*$/i.test(s.slice(0, i));
    const negative = m[2]!.startsWith('-') && (!!m[1] || !afterFigure(minusAt));
    const signBefore = /-\s*$/.test(s.slice(0, at)) && !afterFigure(s.slice(0, at).lastIndexOf('-'));
    // "Minus 75%", "a loss of $6.4M", "75% negative", "$8.2M in the red": a sign said in words, touching the figure.
    // "Loses $6.4M", "a $6.4M loss", "$6.4M in debt", "$6.4M (negative)" are signs in words too.
    const money = /^\s*(?:million|mil|mm|mn|m|bn|b|k|thousand)?\s*$/i.test(m[3] ?? '') && (!!m[1] || /^(?:million|mil|mm|mn|m|bn|b|k|thousand)$/i.test((m[3] ?? '').trim()));
    const signWord =
      /\b(?:minus|negative|(?:a\s+|net\s+)?loss(?:es)?\s+of|deficit\s+of)\s+$/i.test(s.slice(0, at)) ||
      // "Loses $6.4M" is a loss of money; "lost 110 deals" and "loses 22% of the deals" are counts and shares.
      (money && /\b(?:loses|lose|lost|losing)\s+$/i.test(s.slice(0, at))) ||
      // "$6.4M lost" and "a $6.4M loss" are signs; "255 lost" is a count of lost deals.
      (money && /^\s*(?:(?:net\s+)?loss(?:es)?|lost)\b/i.test(s.slice(end))) ||
      /^\s*(?:(?:negative|below\s+zero|in\s+the\s+red|in\s+deficit|in\s+the\s+hole|under\s+water|underwater|in\s+losses|of\s+losses|(?:of|in)\s+red\s+ink|in\s+debt|in\s+the\s+negative|to\s+the\s+bad)\b|\(\s*negative\s*\))/i.test(s.slice(end));
    // "(75%)" and "is ($6.4M)" are negative, the way accounts write a loss. A bracket after a noun is an aside:
    // "Spend ($1.37M) is fixed", "P50 ($8.2M)".
    const brackets = /\(\s*$/.test(s.slice(0, at)) && /^\s*\)/.test(s.slice(end)) && !ASIDE_BEFORE.test(text.slice(0, at).replace(/\(\s*$/, ''));
    const tail = (m[3] ?? '').trim().toLowerCase();
    let value = Number(digits);
    let mult = 1;
    let unit: Quoted['unit'] = m[1] || m[4] ? 'money' : 'plain';
    if (/^(million|mil|mm|mn|m)$/.test(tail)) [mult, unit] = [1e6, 'money'];
    else if (tail === 'bn' || tail === 'b') [mult, unit] = [1e9, 'money'];
    else if (/^(k|thousand)$/.test(tail)) [mult, unit] = [1e3, 'money'];
    else if (tail === '%' || /^-?(?:per\s?cent|pct)$/.test(tail)) unit = 'pct';
    else if (/point|pts/.test(tail)) unit = 'points';
    else if (/^-?(?:calendar\s+)?days?$/.test(tail)) unit = 'days';
    else if (/^-?months?$/.test(tail)) unit = 'months';
    else if (/^-?weeks?$/.test(tail)) [mult, unit] = [7, 'days'];
    else if (/^(x|times)$/.test(tail)) unit = 'times';
    // A year on its own is a date, not a figure.
    if (unit === 'plain' && /^(19|20)\d{2}$/.test(digits)) continue;
    value *= mult * (negative || signBefore || signWord || brackets ? -1 : 1);
    const rough = unit === 'money' && /\b(?:about|around|roughly|approximately|some|close\s+to)\s+$/i.test(s.slice(0, m.index));
    const word = m[4]?.trim().toUpperCase().replace(/\s+/g, ' ');
    const fromSymbol = m[1] ? CUR[m[1].trim().toUpperCase()] : undefined;
    const fromWord = word
      ? /^(?:US |DOLLAR|BUCKS)/.test(word)
        ? '$'
        : /^(?:CANADIAN|AUSTRALIAN|HONG KONG|SINGAPORE|NEW ZEALAND) /.test(word)
          ? `${word.split(' ')[0]} $`
          : CUR[word.replace(/^SWISS /, '')]
      : undefined;
    // "$6.4M AUD": the code after the figure names the currency the "$" stands for.
    const cur = fromWord && fromWord !== fromSymbol ? fromWord : (fromSymbol ?? fromWord);
    out.push({ raw: text.slice(at, at + m[0].trimEnd().length), value, unit, halfStep: halfStepOf(digits, mult, unit === 'money'), at, ...(cur ? { cur } : {}), ...(rough ? { rough } : {}) });
  }
  // Numbers in words: "two reps", "sixty-five percent", "ninety days".
  let rest = s;
  for (const [re, v] of SHARE_WORDS) {
    rest = rest.replace(re, (m: string, at: number) => {
      // "Roughly a fifth" is a rough share: 21% may be said that way.
      const rough = /\b(?:about|around|roughly|approximately|some|close\s+to|nearly|almost|just\s+(?:over|under))\s+$/i.test(rest.slice(0, at));
      out.push({ raw: m.trim(), value: v, unit: 'pct', halfStep: rough ? 2.5 : 0.5, at, ...(rough ? { rough } : {}) });
      return blank(m);
    });
  }
  // "A dozen" and "dozens" are counts of twelve.
  rest = rest.replace(/\b(?:a|one)\s+dozen\b|\bdozens?\b/gi, (m: string, at: number) => {
    out.push({ raw: m.trim(), value: 12, unit: 'plain', halfStep: 0.5, at });
    return blank(m);
  });
  // "Seventy-five point four percent": a decimal said in words.
  rest = rest.replace(
    new RegExp(`\\b(${WORD_RE})(?:[- ](${WORD_RE}))?\\s+point\\s+(zero|${WORD_RE})\\b(\\s+(?:per\\s?cent|percent)\\b)?`, 'gi'),
    (m: string, a: string, b: string | undefined, d: string, tail: string | undefined, at: number) => {
      const digit = d.toLowerCase() === 'zero' ? 0 : WORDS[d.toLowerCase()]!;
      if (digit > 9) return m;
      const whole = WORDS[a.toLowerCase()]! + (b ? WORDS[b.toLowerCase()]! : 0);
      out.push({ raw: m, value: whole + digit / 10, unit: tail ? 'pct' : 'plain', halfStep: 0.05, at });
      return blank(m);
    },
  );
  // "Three hundred and twenty leads": hundreds said in words, with the tens and units after them.
  rest = rest.replace(
    new RegExp(`\\b(${WORD_RE})[\\s-]+hundred(?:[\\s-]+(?:and[\\s-]+)?(${WORD_RE})(?:[\\s-](${WORD_RE}))?)?\\b`, 'gi'),
    (m: string, a: string, b: string | undefined, c: string | undefined, at: number) => {
      const h = WORDS[a.toLowerCase()]!;
      if (h >= 10) return m;
      const value = h * 100 + (b ? WORDS[b.toLowerCase()]! : 0) + (c ? WORDS[c.toLowerCase()]! : 0);
      out.push({ raw: m, value, unit: 'plain', halfStep: 0.5, at });
      return blank(m);
    },
  );
  const wordRe = new RegExp(
    `\\b(${WORD_RE})(?:[- ](${WORD_RE}))?\\b(\\s+(?:per\\s?cent|percent|days?|months?|weeks?|points?|percentage points|million|billion|thousand|times)\\b)?`,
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
    // "Thirty-two thousand dollars": a currency named after a number in words.
    const said = unit === 'money' ? /^\s*(?:(US|Canadian|Australian|Hong\s+Kong|Singapore|New\s+Zealand)\s+)?(dollars?|bucks|euros?|pounds|quid|yen|rupees|francs)\b/i.exec(rest.slice(w.index! + w[0].length)) : null;
    const cur = said ? (said[1] && !/^US$/i.test(said[1]) ? `${said[1].toUpperCase().replace(/\s+/g, ' ').split(' ')[0]} $` : CUR[said[2]!.toUpperCase()]) : undefined;
    out.push({ raw: w[0], value: sign * (tail.startsWith('week') ? value * 7 : value) * mult, unit, halfStep: 0.5 * mult, at: w.index!, ...(cur ? { cur } : {}) });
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
    // "The chance is not 100%; it is 75%": a number the line denies is not one it quotes as a fact.
    if (DENIED.test(text.slice(0, q.at))) continue;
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

/** "Not", "never" or "isn't" right before a number. */
const DENIED = /\b(?:not|never|(?:is|are|was|were)n['’]t)\s+(?:quite\s+|even\s+|exactly\s+)?$/i;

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
    String.raw`|several|(?<!\bhow\s)many|a few|a handful|plenty of|lots of|numerous|countless)\b`,
  'gi',
);
