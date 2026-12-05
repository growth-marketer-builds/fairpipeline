// What a line is about. A number in a line only counts as checked when the line talks about the same
// thing as the fact it matches: "60%" said of a win rate is not the 60% chance of hitting the target.
// Lines and fact labels are both read into the same small set of topics, and they must share one.
import type { Plan } from '../engine/types.js';

const TOPICS: [string, RegExp][] = [
  ['chance', /\b(?:chances?|odds|likel(?:y|ihood)|probab\w*|runs?|shot|succeed\w*|success)\b|\b(?:hit|hits|hitting|reach|reaches|reaching|make|clears?|clearing)\s+(?:the\s+|your\s+|our\s+|it|[$£€]|\d)|\d+%\s+(?:down|up)\s+to\s+\d+%|\bfrom\s+\d+%\s+to\s+\d+%/i],
  ['target', /\b(?:target|goal|quota|the number|hit|hits|hitting|reach|reaches|reaching|clears?|clearing|gets? there|getting there|make it)\b|\bends?\s+(?:past|above|over)\s+[$£€]/i],
  ['p10', /\bp10\b|\b(?:bad|poor|weak|tough|lean)[\s-]+(?:years?|ones?|runs?|cases?)\b|\b(?:go|goes|going|went|turn|turns|turned)\s+(?:badly|wrong|south)\b|\bworst\b|\bdownside\b|\blow end\b|\bcome in under\b|\bpessimistic\b|\btenth[- ]percentile\b|\b10th\s+percentile\b|\bone\s+(?:year|run|time)\s+in\s+ten\b/i],
  ['p20', /\bp20\b|\bcommit\w*\b/i],
  ['p50', /\bp50\b|\bmiddle\b|\bmedian\b|\btypical\b|\bcentral\b|\bmidpoint\b|\b50th\s+percentile\b|\bhalf\s+(?:the\s+time|of\s+(?:the\s+)?(?:runs|years))\b/i],
  ['p80', /\bp80\b|\bstretch\b/i],
  ['p90', /\bp90\b|\b(?:good|strong|great)\s+(?:year|one|run)\b|\bbest case\b|\bupside\b|\boptimistic\b|\b90th\s+percentile\b|\b(?:best|top)\s+tenth\b|\bone\s+(?:year|run|time)\s+in\s+ten\b(?:[^.]|\.(?=\d)){0,40}\b(?:or\s+(?:more|better|above)|at\s+least|more\s+than|above|tops?)\b/i],
  ['mean', /\baverag(?:e|ed|es|ing)\b|\bmean\b|\bexpected?\b/i],
  ['win', /\blogos?\b|\b(?:new\s+)?(?:customers|clients|accounts)\b|\bwin(?:s|ning)?\b|\bwon\b|\blost\b|\bclose rate\b|\bclos(?:ed|es|ing)\b|\bsign(?:s|ed|ing)?\b|\bconver\w*\b/i],
  ['deal', /\bdeals?\b|\bsale\b|\bworth\b|\bapiece\b|\bpays\b|\bdeal size\b|\bcontracts?\b|\bACV\b|\bprice\w*\b|\bsmaller\b|\blarger\b/i],
  ['days', /\bdays?\b|\bclos(?:es|e|ing)\s+in\b|\bcycles?\b|\blonger\b|\bslower\b|\bto close\b|\btakes?\b|\btook\b/i],
  ['leads', /\bleads?\b/i],
  ['opps', /\bopportunit\w*\b|\bopps?\b|\bpipeline\b/i],
  ['spend', /\bspend\w*\b|\binvest(?:s|ed|ing|ment)?\b|\bmarketing\s+gets\b|\bburns?\s+through\b|\bbudget\w*\b|\bcosts?\b|\bCAC\b|\bper \$1\b|\bpayback\b/i],
  ['reps', /\breps?\b|\bsales ?people\b|\bsellers?\b|\bhir(?:e|es|ed|ing)\b|\bheadcount\b|\bteam\s+of\b|\bpeople\s+selling\b/i],
  ['capacity', /\bcapacity\b|\bswamped\b|\boverloaded\b|\bstretched\b|\bmore\s+(?:opportunities|opps|deals)\s+than\s+(?:they|the\s+team|it|reps)\s+can\b|\bcan work\b|\bcan handle\b|\bmaxed\s+out\b|\bflat\s+out\b|\bat\s+full\s+stretch\b|\bover that\b|\bmore than (?:the|your|our) team\b/i],
  ['ramp', /\bramp\w*\b/i],
  ['channels', /\bchannels?\b|\b(?:of|all)\s+the\s+(?:two|three|four|five|six|seven|eight)\b(?!\s+[a-z])/i],
  ['bookings', /\bbookings?\b|\brevenue\b|\bbrings?\b|\bbring in\b|\bsales\b|\blands?\b|\blanding\b/i],
  ['share', /\bshare\b|\bof (?:the |your |our )?(?:revenue|bookings|total)\b/i],
  ['history', /\bfile\b|\bhistory\b|\bCRM\b|\blast year\b|\bin the past\b|\breally happened\b/i],
  ['period', /\bmonth(?:s|ly)?\b|\bquarters?\b|\bperiod\b|\bthe year\b/i],
  ['change', /\bpoints?\b|\bmoves?\b|\bfalls?\b|\bdrops?\b|\bgoes from\b|\brises?\b|\bchange\w*\b|\bswing\w*\b|\bfrom\b[^.]{0,40}\bto\b/i],
  ['gap', /\bgap\b|\bshort\b|\bunder\b|\bbelow\b|\babove\b|\bbehind\b/i],
];

/** Topics too general to tie a number to a fact on their own. */
const WEAK = new Set(['period', 'change', 'gap', 'history']);

export function topics(s: string, plan?: Plan): Set<string> {
  const out = new Set<string>();
  for (const [k, re] of TOPICS) if (re.test(s)) out.add(k);
  for (const c of plan?.channels ?? []) {
    const name = c.name.trim();
    // "Partner deals" and "an Events booth" name the Partners and Events channels: the singular counts too.
    const stem = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/s$/i, '');
    if (name && new RegExp(`\\b${stem}s?(?:['’]s?)?\\b`, 'i').test(s)) out.add(`ch:${c.id}`);
  }
  return out;
}

/** True when the line talks about the same thing as the fact's label. */
export function about(text: string, label: string, plan?: Plan): boolean {
  const t = topics(text, plan);
  const l = topics(label, plan);
  // A fact about one channel only counts when the line names that channel.
  for (const k of l) if (k.startsWith('ch:') && !t.has(k)) return false;
  for (const k of l) if (!k.startsWith('ch:') && !WEAK.has(k) && t.has(k)) return true;
  // A fact with only general topics, such as "months in the period", counts on any shared topic.
  if ([...l].every((k) => k.startsWith('ch:') || WEAK.has(k))) return [...l].some((k) => t.has(k));
  return false;
}
