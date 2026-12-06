// From a CRM export to what really happened per channel: win rates, deal sizes, sales cycles and
// opportunities per month, as low / likely / high ranges the plan can use.
import { channelTemplate, KIND_LABEL } from "../engine/plan.js";
import { LIMITS } from "../engine/limits.js";
import { endsFor, quantile } from "../engine/random.js";
import type { Channel, ChannelKind, Plan, Range } from "../engine/types.js";
import {
  detectDateOrder,
  parseDate,
  parseMoney,
  type DateOrder,
} from "./read.js";

export type Field =
  | "name"
  | "source"
  | "created"
  | "closed"
  | "stage"
  | "amount"
  | "outcome";

export const FIELD_LABEL: Record<Field, string> = {
  name: "Deal name",
  source: "Source or channel",
  created: "Date created",
  closed: "Date closed",
  stage: "Stage",
  amount: "Amount",
  outcome: "Won or lost",
};

/** Header names from common CRM exports, squashed to lower-case letters and digits. */
const NAMES: Record<Field, string[]> = {
  name: [
    "dealname",
    "opportunityname",
    "name",
    "title",
    "dealtitle",
    "opportunity",
    "leadname",
    "deal",
  ],
  source: [
    "source",
    "leadsource",
    "originalsource",
    "dealsource",
    "channel",
    "originaltrafficsource",
    "sourcechannel",
    "marketingchannel",
    "origin",
    "opportunitysource",
    "sourceorigin",
    "acquisitionchannel",
  ],
  created: [
    "createdate",
    "createddate",
    "datecreated",
    "created",
    "dealcreated",
    "addtime",
    "createdat",
    "dealcreatedon",
    "opportunitycreateddate",
    "createdon",
  ],
  closed: [
    "closedate",
    "closeddate",
    "wontime",
    "closetime",
    "datewon",
    "dateclosed",
    "closedat",
    "closedwondate",
    "actualclosedate",
    "closedon",
  ],
  stage: [
    "dealstage",
    "stage",
    "stagename",
    "pipelinestage",
    "statuslabel",
    "opportunitystage",
  ],
  amount: [
    "amount",
    "value",
    "dealvalue",
    "opportunityamount",
    "amountincompanycurrency",
    "annualcontractvalue",
    "acv",
    "dealamount",
    "totalcontractvalue",
    "firstyearvalue",
    "arr",
  ],
  outcome: [
    "won",
    "iswon",
    "status",
    "dealstatus",
    "outcome",
    "closedwon",
    "statustype",
    "result",
    "wonlost",
    "opportunitystatus",
  ],
};
/** Words that make a looser match, which the confirm screen asks about. */
const LOOSE: Record<Field, RegExp> = {
  name: /name|title/,
  source: /source|channel|origin/,
  created: /creat|added|opened/,
  closed: /close|won(time|date|on)|wondate/,
  stage: /stage|phase/,
  amount: /amount|value|revenue|price|acv|tcv|arr/,
  outcome: /status|won|outcome|result/,
};

const squash = (h: string) =>
  h
    .toLowerCase()
    .replace(/^(deal|opportunity|opp)\s*-\s*/, "")
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]/g, "");

export interface Mapping {
  columns: Record<Field, number | null>;
  /** Fields matched only loosely or not at all. */
  unsure: Field[];
  /** Why a matched field still needs a look, in words for the confirm screen. */
  notes?: Partial<Record<Field, string>>;
}

/** Amount columns that are not first-year value: a total contract value spans every year, and ARR may hold renewals. */
const NOT_FIRST_YEAR = new Set([
  "totalcontractvalue",
  "tcv",
  "contractvalue",
  "arr",
  "annualrecurringrevenue",
  "lifetimevalue",
]);

/** Matches headers to fields. An exact known header is sure; a looser match is a guess for the person to confirm. */
export function guessColumns(headers: string[]): Mapping {
  const sq = headers.map(squash);
  const loose = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const used = new Set<number>();
  const columns = {} as Record<Field, number | null>;
  const unsure: Field[] = [];
  const fields = Object.keys(NAMES) as Field[];
  for (const f of fields) {
    let at = -1;
    for (const n of NAMES[f]) {
      at = sq.findIndex((h, i) => h === n && !used.has(i));
      if (at >= 0) break;
    }
    if (at >= 0) {
      used.add(at);
      columns[f] = at;
    } else columns[f] = null;
  }
  for (const f of fields) {
    if (columns[f] !== null) continue;
    // "Expected close date" is a guess at the future, so it is only offered as a loose match.
    const at = loose.findIndex((h, i) => !used.has(i) && LOOSE[f].test(h));
    if (at >= 0) {
      used.add(at);
      columns[f] = at;
    }
    if (f !== "name") unsure.push(f);
  }
  const notes: Partial<Record<Field, string>> = {};
  const amountAt = columns.amount;
  if (amountAt !== null && NOT_FIRST_YEAR.has(loose[amountAt]!)) {
    if (!unsure.includes("amount")) unsure.push("amount");
    notes.amount = `"${headers[amountAt]}" may not be first-year value. Your target counts the first year of new deals only, so pick a first-year or annual value column if your file has one.`;
  }
  // Won or lost can come from a status column or from the stage, so one sure match covers both.
  const sure = (f: Field) => columns[f] !== null && !unsure.includes(f);
  return {
    columns,
    unsure: unsure.filter(
      (f) =>
        !(f === "stage" && sure("outcome")) &&
        !(f === "outcome" && sure("stage")),
    ),
    notes,
  };
}

export type Outcome = "won" | "lost" | "open";

export interface Deal {
  name: string;
  source: string;
  created: Date | null;
  closed: Date | null;
  amount: number | null;
  outcome: Outcome;
}

/** Won, lost or still open, from a status column or from the stage name. Common German, Spanish, French,
 * Portuguese, Italian and Dutch outcome words count too, with or without accents. */
export function readOutcome(status: string, stage: string): Outcome {
  const plain = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  const s = plain(status);
  if (
    /^(won|closed ?won|true|yes|y|1|win|gewonnen|ganado|ganada|gagne|gagnee|ganho|ganha|vinto|vinta|ja|si|oui|sim)$/.test(
      s,
    )
  )
    return "won";
  if (
    /^(lost|closed ?lost|false|no|n|0|loss|abandoned|disqualified|verloren|perdido|perdida|perdu|perdue|perso|persa|nein|non|nao|nee)$/.test(
      s,
    )
  )
    return "lost";
  const g = plain(stage).replace(/[^a-z ]/g, " ");
  const lostWord =
    /\b(closed ?lost|lost|disqualified|churned|dead|no decision|verloren|perdido|perdida|perdu|perdue|perso|persa)\b/;
  if (
    /\b(closed ?won|won|signed|customer|gewonnen|ganado|ganada|gagne|gagnee|ganho|ganha|vinto|vinta)\b/.test(
      g,
    ) &&
    !lostWord.test(g)
  )
    return "won";
  if (lostWord.test(g)) return "lost";
  return "open";
}

/** Which kind of channel a source name means. Anything unknown becomes its own custom channel. */
export function channelKindFor(source: string): ChannelKind {
  const s = source.toLowerCase();
  if (
    /paid|ppc|cpc|adwords|google ads|bing|search ads|sem\b|paid search|paid social|linkedin ads|\bads?\b/.test(
      s,
    )
  )
    return "paid-search";
  if (/event|webinar|conference|trade ?show|booth|summit|meetup|field/.test(s))
    return "events";
  if (/partner|referral|reseller|affiliate|channel partner|alliance/.test(s))
    return "partners";
  if (/outbound|sdr|bdr|cold|prospect|sales sourced|sales-sourced/.test(s))
    return "outbound";
  if (/content|organic|seo|blog|inbound|direct|newsletter|social/.test(s))
    return "content";
  return "custom";
}

export interface ReadResult {
  deals: Deal[];
  /** Rows that could not be read, with the reason, for the confirm screen. */
  skipped: { row: number; why: string }[];
  /** Rows kept with a cell left out. */
  notes: { row: number; why: string }[];
  dateOrder: DateOrder;
  dateOrderSure: boolean;
  /** Rows that repeat an earlier row exactly. They are still read as separate deals, so the confirm screen warns. */
  duplicates: number;
  /** The currency the amounts are written in, when most of them say so ("£", "EUR"). Null when none do. */
  currency: "USD" | "GBP" | "EUR" | null;
}

/** The currency most amounts are marked with, or null when fewer than half say. */
export function currencyOf(amounts: string[]): ReadResult["currency"] {
  const n = { USD: 0, GBP: 0, EUR: 0 };
  const marked = amounts.filter((a) => a.trim());
  for (const a of marked) {
    if (/£|\bGBP\b/i.test(a)) n.GBP++;
    else if (/€|\bEUR\b/i.test(a)) n.EUR++;
    else if (/\$|\bUSD\b/i.test(a)) n.USD++;
  }
  const [best, count] = (
    Object.entries(n) as ["USD" | "GBP" | "EUR", number][]
  ).sort((a, b) => b[1] - a[1])[0]!;
  return count > 0 && count >= marked.length / 2 ? best : null;
}

/** The first year a deal date can be, and how far past today it can be: a year. Dates outside are mistakes. */
export const FIRST_DEAL_YEAR = 1990;
const OUT_OF_RANGE = "date out of range";
const outOfRange = (d: Date | null, today: Date) =>
  !!d && (d.getUTCFullYear() < FIRST_DEAL_YEAR || d.getTime() > today.getTime() + 366 * 86_400_000);

/** Turns rows into deals with the chosen columns. Rows with nothing usable are skipped and counted. */
export function readDeals(
  rows: string[][],
  mapping: Mapping,
  dateOrder?: DateOrder,
  today: Date = new Date(),
): ReadResult {
  const [, ...body] = rows;
  const blank = (r: string[]) => r.every((c) => c.trim() === "");
  const col = (r: string[], f: Field) =>
    mapping.columns[f] === null ? "" : (r[mapping.columns[f]!] ?? "");
  const dateCells = body.flatMap((r) => [col(r, "created"), col(r, "closed")]);
  const detected = detectDateOrder(dateCells);
  const order = dateOrder ?? detected.order;
  const deals: Deal[] = [];
  const skipped: { row: number; why: string }[] = [];
  const notes: { row: number; why: string }[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  body.forEach((r, i) => {
    if (blank(r)) return;
    const key = JSON.stringify(r.map((c) => c.trim()));
    if (seen.has(key)) duplicates++;
    else seen.add(key);
    const source = col(r, "source").trim();
    const created = parseDate(col(r, "created"), order);
    const closed = parseDate(col(r, "closed"), order);
    const amountRaw = col(r, "amount");
    const amount = parseMoney(amountRaw);
    const outcome = readOutcome(col(r, "outcome"), col(r, "stage"));
    if (!source && !created && amount === null)
      return skipped.push({ row: i + 2, why: "nothing to read in this row" });
    if (!created) {
      const raw = col(r, "created").trim();
      return skipped.push({
        row: i + 2,
        why: raw
          ? `date created not read: "${raw.slice(0, 20)}"`
          : "no date created",
      });
    }
    // A date before 1990 or over a year ahead is a typing or export mistake: the row is left out, so it cannot
    // set days to close, a target or the plan's numbers.
    for (const [d, f] of [[created, "created"], [closed, "closed"]] as const)
      if (outOfRange(d, today))
        return skipped.push({ row: i + 2, why: `${OUT_OF_RANGE}: "${col(r, f).trim().slice(0, 20)}"` });
    // A deal with an amount we cannot read still counts for win rates and cycle length, just not for deal size.
    if (
      amountRaw.trim() &&
      amount === null &&
      !/^(n\/?a|null|none|tbd|-+)$/i.test(amountRaw.trim())
    )
      notes.push({
        row: i + 2,
        why: `amount "${amountRaw.slice(0, 20)}" is not a number, so it is left out of deal sizes`,
      });
    if (amount !== null && amount > LIMITS.money)
      notes.push({
        row: i + 2,
        why: `amount "${amountRaw.slice(0, 20)}" is over 1 trillion, so it is left out of deal sizes`,
      });
    deals.push({
      name: col(r, "name"),
      source: source || "No source",
      created,
      closed,
      amount: amount !== null && amount >= 0 && amount <= LIMITS.money ? amount : null,
      outcome,
    });
  });
  return {
    deals,
    skipped,
    notes,
    dateOrder: order,
    dateOrderSure: dateOrder !== undefined || detected.sure,
    duplicates,
    currency: currencyOf(body.map((r) => col(r, "amount"))),
  };
}

export interface ChannelHistory {
  source: string;
  kind: ChannelKind;
  deals: number;
  won: number;
  lost: number;
  open: number;
  /** Won out of won and lost, or null with fewer than three closed. */
  winRate: number | null;
  win: Range | null;
  deal: Range | null;
  days: Range | null;
  oppsPerMonth: Range | null;
  months: number;
  /** Deals created too recently to have closed yet, left out of the win rate and cycle length. */
  recent: number;
}

const DAY = 86400000;
const monthKey = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

/**
 * A band for the year's average, from single values: the mean, plus and minus 1.28 standard errors (an
 * 80% band). The simulation draws one value for the whole year, so it needs the uncertainty of the
 * average, not the spread of single deals. With one value the band is that value.
 */
export function meanBand(values: number[]): Range | null {
  const n = values.length;
  if (!n) return null;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (n === 1) return { low: mean, likely: mean, high: mean };
  const sd = Math.sqrt(
    values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1),
  );
  const half = 1.2816 * (sd / Math.sqrt(n));
  return { low: Math.max(0, mean - half), likely: mean, high: mean + half };
}

/** An 80% Wilson band for a win rate: sensible with few deals, and never 0 to 0 or 100 to 100. */
export function wilson(won: number, n: number): Range {
  const z = 1.2816;
  const p = won / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return {
    low: Math.max(0, centre - half),
    likely: p,
    high: Math.min(1, centre + half),
  };
}

/** A range from a list: 20th, 50th and 80th percentile with five or more values; lowest, middle and highest with fewer. */
export function rangeOf(values: number[]): Range | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const [lo, hi] = s.length >= 5 ? [0.2, 0.8] : [0, 1];
  return {
    low: quantile(s, lo),
    likely: quantile(s, 0.5),
    high: quantile(s, hi),
  };
}

/** Sums up history per source. */
export function summarise(deals: Deal[]): ChannelHistory[] {
  const bySource = new Map<string, Deal[]>();
  for (const d of deals) {
    const list = bySource.get(d.source);
    if (list) list.push(d);
    else bySource.set(d.source, [d]);
  }
  const allMonths = deals
    .filter((d) => d.created)
    .map((d) => monthKey(d.created!));
  // Loops, not Math.min(...x): spreading a huge array overflows the call stack.
  let first = Infinity;
  let last = -Infinity;
  for (const m of allMonths) {
    if (m < first) first = m;
    if (m > last) last = m;
  }
  const span = allMonths.length ? last - first + 1 : 0;
  // Recent deals have had less time to close, and lost deals tend to go quiet sooner than won ones close,
  // so in recent months the losses show and the slow wins do not. The win rate and cycle length only use
  // deals created long enough before the file ends for nearly all of them to close: the 95th percentile of
  // that source's own won cycles, so slow channels such as partners wait longer. A source with fewer than
  // five won deals uses the 95th percentile of every won cycle in the file, or 90 days when there are too few.
  let fileEnd = -Infinity;
  for (const d of deals)
    for (const x of [d.created, d.closed])
      if (x && x.getTime() > fileEnd) fileEnd = x.getTime();
  const cyclesOf = (ds: Deal[]) =>
    ds
      .filter(
        (d) =>
          d.outcome === "won" && d.closed && d.created && d.closed >= d.created,
      )
      .map((d) => (d.closed!.getTime() - d.created!.getTime()) / DAY);
  const settleOf = (cycles: number[], fallback: number) =>
    cycles.length >= 5
      ? quantile(
          [...cycles].sort((a, b) => a - b),
          0.95,
        )
      : fallback;
  const pooled = settleOf(cyclesOf(deals), 90);
  return [...bySource.entries()]
    .map(([source, list]): ChannelHistory => {
      const settle = settleOf(cyclesOf(list), pooled);
      const cohort = list.filter(
        (d) => !!d.created && fileEnd - d.created.getTime() >= settle * DAY,
      );
      const won = cohort.filter((d) => d.outcome === "won");
      const lost = cohort.filter((d) => d.outcome === "lost");
      const closedN = won.length + lost.length;
      const p = closedN >= 3 ? won.length / closedN : null;
      const counts = new Array<number>(span).fill(0);
      for (const d of list)
        if (d.created) counts[monthKey(d.created) - first]!++;
      const days = won
        .filter((d) => d.closed && d.created && d.closed >= d.created)
        .map((d) => (d.closed!.getTime() - d.created!.getTime()) / DAY);
      const allWon = list.filter((d) => d.outcome === "won");
      return {
        source,
        kind: channelKindFor(source),
        deals: list.length,
        won: won.length,
        lost: lost.length,
        open: cohort.length - closedN,
        winRate: p,
        win: p === null ? null : wilson(won.length, closedN),
        // Deal size uses every won deal: its value does not depend on how long the deal took.
        deal: meanBand(
          allWon.flatMap((d) =>
            d.amount !== null && d.amount > 0 ? [d.amount] : [],
          ),
        ),
        // Days to close keeps the spread of single deals: the simulation gives a channel one cycle per run,
        // so the spread stands in for deals landing in different months.
        days: rangeOf(days),
        // Months with no deals count as zero, but the last month may be cut short, so it is left out.
        oppsPerMonth:
          span >= 3
            ? meanBand(counts.slice(0, -1))
            : span >= 2
              ? meanBand(counts)
              : null,
        months: span,
        recent: list.length - cohort.length,
      };
    })
    .sort((a, b) => b.deals - a.deals);
}

const round = (r: Range, step: number): Range => ({
  low: Math.round(r.low / step) * step,
  likely: Math.round(r.likely / step) * step,
  high: Math.round(r.high / step) * step,
});
const roundRate = (r: Range): Range => ({
  low: Math.round(r.low * 1000) / 1000,
  likely: Math.round(r.likely * 1000) / 1000,
  high: Math.round(r.high * 1000) / 1000,
});

/**
 * Fills a plan's channels from history. Each source goes to the channel picked for it (by id), or a
 * new channel. The file has deals, not leads, so lead-to-opportunity rates stay as they are and leads
 * are set so opportunities per month match the history.
 */
export function applyHistory(
  plan: Plan,
  history: ChannelHistory[],
  targets: Record<string, string>,
): {
  plan: Plan;
  changed: string[];
  byChannel: Record<string, ChannelHistory>;
} {
  const next: Plan = JSON.parse(JSON.stringify(plan)) as Plan;
  const changed: string[] = [];
  const byChannel: Record<string, ChannelHistory> = {};
  // Several sources can go to one channel; join them first.
  const groups = new Map<string, ChannelHistory[]>();
  for (const h of history) {
    const to = targets[h.source] ?? "skip";
    if (to === "skip") continue;
    groups.set(to, [...(groups.get(to) ?? []), h]);
  }
  for (const [to, hs] of groups) {
    let ch: Channel | undefined = next.channels.find((c) => c.id === to);
    if (!ch) {
      const kind = to.startsWith("new:")
        ? (to.slice(4) as ChannelKind)
        : "custom";
      ch = channelTemplate(
        kind in KIND_LABEL ? kind : "custom",
        uniqueId(next, hs[0]!.source),
        hs.length === 1 ? hs[0]!.source : KIND_LABEL[kind],
      );
      // A deals file has no spend, so a new channel starts at zero rather than a made-up template figure.
      ch.spend = { low: 0, likely: 0, high: 0 };
      next.channels.push(ch);
    }
    const h = hs.length === 1 ? hs[0]! : merge(hs);
    byChannel[ch.id] = h;
    // The win rate, deal size and opportunities are 80% bands, so they become the P10 and P90 of the range.
    if (h.win) ch.oppToWin = roundRate(endsFor(h.win, 0.1, 0, 1));
    if (h.deal) ch.dealSize = round(endsFor(h.deal), 100);
    if (h.days) ch.daysToClose = round(h.days, 1);
    if (h.oppsPerMonth) {
      const l2o = ch.leadToOpp.likely > 0 ? ch.leadToOpp.likely : 0.1;
      const o = endsFor(h.oppsPerMonth);
      ch.leads = round(
        { low: o.low / l2o, likely: o.likely / l2o, high: o.high / l2o },
        1,
      );
    }
    ch.on = true;
    changed.push(ch.name);
  }
  return { plan: next, changed, byChannel };
}

/** History per plan channel, for comparing only: the plan's numbers are left alone. New-channel and skipped sources are left out. */
export function attachHistory(
  plan: Plan,
  history: ChannelHistory[],
  targets: Record<string, string>,
): Record<string, ChannelHistory> {
  const out: Record<string, ChannelHistory> = {};
  for (const c of plan.channels) {
    const hs = history.filter((h) => targets[h.source] === c.id);
    if (hs.length) out[c.id] = hs.length === 1 ? hs[0]! : merge(hs);
  }
  return out;
}

function uniqueId(plan: Plan, source: string): string {
  const base =
    source
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "channel";
  let id = base;
  for (let k = 2; plan.channels.some((c) => c.id === id); k++)
    id = `${base}-${k}`;
  return id;
}

/** Joins the history of several sources that go to the same channel. Ranges are rebuilt from the joined totals where possible. */
function merge(hs: ChannelHistory[]): ChannelHistory {
  const won = hs.reduce((a, h) => a + h.won, 0);
  const lost = hs.reduce((a, h) => a + h.lost, 0);
  const n = won + lost;
  const p = n >= 3 ? won / n : null;
  const sumRange = (key: "oppsPerMonth") => {
    const rs = hs.map((h) => h[key]).filter((r): r is Range => !!r);
    return rs.length
      ? {
          low: rs.reduce((a, r) => a + r.low, 0),
          likely: rs.reduce((a, r) => a + r.likely, 0),
          high: rs.reduce((a, r) => a + r.high, 0),
        }
      : null;
  };
  const weighted = (key: "deal" | "days") => {
    const rs = hs.filter((h) => h[key] && h.won);
    if (!rs.length) return null;
    const w = rs.reduce((a, h) => a + h.won, 0);
    const avg = (k: keyof Range) =>
      rs.reduce((a, h) => a + h[key]![k] * h.won, 0) / w;
    return { low: avg("low"), likely: avg("likely"), high: avg("high") };
  };
  return {
    source: hs.map((h) => h.source).join(", "),
    kind: hs[0]!.kind,
    deals: hs.reduce((a, h) => a + h.deals, 0),
    won,
    lost,
    open: hs.reduce((a, h) => a + h.open, 0),
    winRate: p,
    win: p === null ? null : wilson(won, n),
    deal: weighted("deal"),
    days: weighted("days"),
    oppsPerMonth: sumRange("oppsPerMonth"),
    months: hs.reduce((a, h) => Math.max(a, h.months), -Infinity),
    recent: hs.reduce((a, h) => a + h.recent, 0),
  };
}

/** The channel each source goes to by default: the plan's channel of the same kind, or a new one. */
export function defaultTargets(
  plan: Plan,
  history: ChannelHistory[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of history) {
    const same =
      plan.channels.find((c) => c.kind === h.kind && h.kind !== "custom") ??
      plan.channels.find(
        (c) => c.name.toLowerCase() === h.source.toLowerCase(),
      );
    out[h.source] = same ? same.id : h.deals >= 5 ? `new:${h.kind}` : "skip";
  }
  return out;
}
