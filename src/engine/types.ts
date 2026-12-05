// The shapes a plan, a what-if and a result take. Everything is plain data, so a plan saves as JSON.

/** Three guesses for one number: the lowest you think likely, your best guess, and the highest. */
export interface Range {
  low: number;
  likely: number;
  high: number;
}

export type ChannelKind = 'paid-search' | 'events' | 'partners' | 'outbound' | 'content' | 'custom';

export interface Channel {
  id: string;
  name: string;
  kind: ChannelKind;
  /** Switched off channels stay in the plan but add nothing. */
  on: boolean;
  /** Spend per month, in the plan's currency. */
  spend: Range;
  /** True when leads rise and fall with spend, as with ads or events. A budget cut then cuts leads too. */
  paid: boolean;
  /** New leads per month. */
  leads: Range;
  /** Share of leads that become a sales opportunity, from 0 to 1. */
  leadToOpp: Range;
  /** Share of opportunities that are won, from 0 to 1. */
  oppToWin: Range;
  /** Average first-year value of a won deal, in the plan's currency. */
  dealSize: Range;
  /** Days from a new lead to a signed deal. */
  daysToClose: Range;
  /** Monthly growth in leads during the period: 0.02 is 2% more each month than the month before. Missing means 0. */
  growth?: number;
}

export interface Team {
  /** Sales reps who work opportunities today. */
  reps: number;
  /** New opportunities one rep can work well in a month. 0 means no limit. */
  oppsPerRep: number;
  /** Months before a new hire works a full load. */
  rampMonths: number;
  /** What one rep costs a month, salary and commission together. 0 or missing leaves the team out of cost per won deal. */
  costPerRep?: number;
}

export interface Plan {
  version: 1;
  name: string;
  currency: 'USD' | 'GBP' | 'EUR';
  /** First month of the target period, as YYYY-MM. */
  startMonth: string;
  /** Length of the target period in months. */
  months: number;
  /** New revenue the plan has to bring in during the period. */
  target: number;
  /**
   * True when these channels were already running before the period starts, so deals already in
   * progress close in the first months. False plans from a standing start.
   */
  alreadyRunning: boolean;
  /**
   * How much one market mood moves every channel together, from 0 (channels move on their own) to 0.9.
   * In a bad run, win rates, lead to opportunity and deal sizes are low and cycles long in every channel
   * at once. Missing means 0.5.
   */
  market?: number;
  /**
   * For a price rise: the share of the rise that comes back as fewer wins. 1 is about break-even (10% dearer,
   * 10% fewer wins, so bookings fall about 1%); 0.5 loses half that. Drawn per run from low, likely and high. Missing means 0.5 / 1 / 1.5.
   */
  priceLoss?: Range;
  /** Gross margin on new bookings, from 0 to 1. Optional: when set, the page shows how many months of gross profit pay back the spend to win a deal. */
  grossMargin?: number;
  team: Team;
  channels: Channel[];
}

/** A what-if is a set of changes to the plan. Several can be stacked. */
export interface Levers {
  /** Change to spend, as a share: -0.2 is 20% less. Leads on paid channels follow, with diminishing returns. */
  spendPct?: number;
  /** Change to leads on every channel, as a share. */
  leadsPct?: number;
  /** Change to average deal size, as a share. */
  dealSizePct?: number;
  /** Change to the share of opportunities won, as a share of itself: -0.1 wins 10% fewer. */
  winRatePct?: number;
  /** Extra days on every sales cycle, including deals already in progress. */
  cycleDays?: number;
  /** Extra days on one channel's sales cycle, including its deals already in progress. */
  slower?: { channel: string; days: number }[];
  /** Sales reps added at the start of the period, who work a full load after the ramp. Negative reps leave at the start. */
  extraReps?: number;
  /** A price rise, as a share: 0.1 is 10% dearer. Wins fall by the plan's price loss. */
  priceRise?: number;
  /** A channel that brings no leads for a while. 'best' means the channel that brings the most revenue. */
  pause?: { channel: string; fromMonth: number; months: number }[];
}

export interface Scenario {
  id: string;
  label: string;
  /** One plain sentence on what changes and what we assume. */
  says: string;
  levers: Levers;
}

export interface MonthBand {
  /** YYYY-MM */
  month: string;
  mean: number;
  p10: number;
  p50: number;
  p90: number;
  /** New bookings landed from the start to the end of this month: a bad, middle and good run. */
  soFar: { p10: number; p50: number; p90: number };
}

export interface ChannelResult {
  id: string;
  name: string;
  /** Average revenue from this channel in the period. */
  mean: number;
  /** Average won deals in the period. */
  wins: number;
  /** Average spend in the period. */
  spend: number;
}

export interface SimResult {
  trials: number;
  seed: number;
  target: number;
  /** Share of runs that reach the target, from 0 to 1. */
  pHit: number;
  mean: number;
  p10: number;
  p50: number;
  p90: number;
  /** Revenue by month the money lands, across runs. */
  monthly: MonthBand[];
  channels: ChannelResult[];
  /** Average spend across the period. */
  spend: number;
  /** Average won deals across the period. */
  wins: number;
  /** Share of months in which there were more opportunities than the team could work, on average. */
  overCapacity: number;
  /** Sorted totals of every run, kept for the spread chart. */
  totals: Float64Array;
}

export type Lever = 'leads' | 'leadToOpp' | 'oppToWin' | 'dealSize' | 'daysToClose';

export interface Swing {
  /** Channel id, or 'team' for the sales team. */
  channel: string;
  channelName: string;
  input: Lever | 'reps';
  /** Plain label, such as "Deal size in Events". */
  label: string;
  /** The value used for the worse end and the better end, in the input's own unit. */
  worseValue: number;
  betterValue: number;
  /** Chance of hitting the target at each end, from 0 to 1. */
  pWorse: number;
  pBetter: number;
  /** Middle result (P50) at each end. */
  p50Worse: number;
  p50Better: number;
  /** Size of the swing in chance points, used to sort. */
  swing: number;
}
