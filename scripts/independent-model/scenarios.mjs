// Plans and what-ifs both models are run on. Plain data: the engine and the independent model read the same objects.
const r = (low, likely, high) => ({ low, likely, high });
const fixed = (v) => r(v, v, v);

const one = {
  version: 1,
  name: 'One channel, fixed values',
  currency: 'USD',
  startMonth: '2027-01',
  months: 12,
  target: 560000,
  alreadyRunning: false,
  team: { reps: 0, oppsPerRep: 0, rampMonths: 0 },
  channels: [
    { id: 'a', name: 'Paid search', kind: 'paid-search', on: true, paid: true, spend: fixed(10000), leads: fixed(100), leadToOpp: fixed(0.2), oppToWin: fixed(0.25), dealSize: fixed(10000), daysToClose: fixed(30) },
  ],
};

export const ORRINVALE = {
  version: 1,
  name: 'Orrinvale',
  currency: 'USD',
  startMonth: '2027-01',
  months: 12,
  target: 7200000,
  alreadyRunning: true,
  market: 0.5,
  priceLoss: r(0.5, 1, 1.5),
  team: { reps: 11, oppsPerRep: 11, rampMonths: 3 },
  channels: [
    { id: 'paid', name: 'Paid search', kind: 'paid-search', on: true, paid: true, spend: r(38000, 45000, 55000), leads: r(260, 320, 380), leadToOpp: r(0.1, 0.13, 0.16), oppToWin: r(0.18, 0.22, 0.27), dealSize: r(14000, 18000, 23000), daysToClose: r(45, 70, 100) },
    { id: 'events', name: 'Events', kind: 'events', on: true, paid: true, spend: r(20000, 30000, 45000), leads: r(60, 90, 130), leadToOpp: r(0.2, 0.25, 0.32), oppToWin: r(0.22, 0.28, 0.34), dealSize: r(25000, 32000, 42000), daysToClose: r(60, 95, 140) },
    { id: 'partners', name: 'Partners', kind: 'partners', on: true, paid: false, spend: r(6000, 8000, 10000), leads: r(25, 35, 50), leadToOpp: r(0.3, 0.38, 0.45), oppToWin: r(0.25, 0.32, 0.4), dealSize: r(28000, 35000, 48000), daysToClose: r(50, 80, 120), growth: 0.03 },
    { id: 'outbound', name: 'Outbound', kind: 'outbound', on: true, paid: false, spend: r(15000, 18000, 22000), leads: r(120, 160, 210), leadToOpp: r(0.06, 0.09, 0.12), oppToWin: r(0.12, 0.16, 0.2), dealSize: r(16000, 22000, 30000), daysToClose: r(60, 90, 130) },
    { id: 'content', name: 'Content', kind: 'content', on: true, paid: false, spend: r(8000, 10000, 12000), leads: r(140, 180, 230), leadToOpp: r(0.05, 0.07, 0.09), oppToWin: r(0.2, 0.25, 0.3), dealSize: r(12000, 15000, 19000), daysToClose: r(40, 60, 90), growth: 0.04 },
  ],
};

// The exact average assumes inputs move on their own, so it is checked with the market setting at 0.
const noLimit = { ...ORRINVALE, name: 'Orrinvale with no team limit', market: 0, team: { reps: 9, oppsPerRep: 0, rampMonths: 3 } };

const quarter = {
  version: 1,
  name: 'A quarter of big deals, standing start',
  currency: 'GBP',
  startMonth: '2027-04',
  months: 3,
  target: 300000,
  alreadyRunning: false,
  market: 0,
  team: { reps: 2, oppsPerRep: 0, rampMonths: 2 },
  channels: [
    { id: 'ev', name: 'Events', kind: 'events', on: true, paid: true, spend: r(10000, 15000, 20000), leads: r(20, 30, 45), leadToOpp: r(0.2, 0.3, 0.4), oppToWin: r(0.2, 0.3, 0.4), dealSize: r(40000, 60000, 90000), daysToClose: r(10, 25, 45) },
    { id: 'pa', name: 'Partners', kind: 'partners', on: true, paid: false, spend: r(0, 0, 0), leads: r(5, 10, 15), leadToOpp: r(0.4, 0.5, 0.6), oppToWin: r(0.3, 0.4, 0.5), dealSize: r(50000, 70000, 100000), daysToClose: r(20, 40, 60) },
  ],
};

const tight = { ...ORRINVALE, name: 'Orrinvale with a small team', team: { reps: 5, oppsPerRep: 12, rampMonths: 2 }, target: 5000000 };

const B = { spendPct: -0.2 };
const DRY = { pause: [{ channel: 'best', fromMonth: 0, months: 3 }] };
const REPS = { extraReps: 2 };
const LONG = { cycleDays: 30 };
const SMALL = { dealSizePct: -0.15 };
const PRICE = { dealSizePct: 0.1, winRatePct: -0.05 };
const PRICE_RISE = { priceRise: 0.1 };
const LOSE = { extraReps: -2 };

/** Each case: a plan, what-ifs to stack, and, where it can be worked out by hand, the exact answer. */
export const CASES = [
  { id: 'one-cold', plan: one, levers: [], hand: 550000, why: '5 wins x $10,000 a month; a 30-day cycle lands one month later, so 11 of 12 months count' },
  { id: 'one-warm', plan: { ...one, alreadyRunning: true }, levers: [], hand: 600000, why: 'already running, so deals from December land in January: 12 months count' },
  { id: 'one-warm-longer', plan: { ...one, alreadyRunning: true }, levers: [LONG], hand: 550000, why: 'cycle grows to two months; December deals slip to February, so January is empty' },
  { id: 'one-cut', plan: one, levers: [B], hand: 550000 * 0.8 ** 0.7, why: 'paid channel, so leads follow spend with diminishing returns: 550,000 x 0.8^0.7' },
  { id: 'one-sooner', plan: { ...one, alreadyRunning: true }, levers: [{ cycleDays: -30 }], hand: 650000, why: 'deals now close in the month they start, and the deal in progress from December keeps its own pace and closes in January: 13 months of deals' },
  { id: 'one-growing', plan: { ...one, channels: [{ ...one.channels[0], growth: 0.02 }] }, levers: [], hand: Array.from({ length: 11 }, (_, m) => 50000 * 1.02 ** m).reduce((a, b) => a + b, 0), why: 'leads grow 2% a month; the first 11 months of deals land' },
  { id: 'one-dry', plan: { ...one, alreadyRunning: true }, levers: [DRY], hand: 450000, why: 'no leads in January to March; deals already in progress still land in January' },
  { id: 'one-price', plan: one, levers: [PRICE], hand: 550000 * 1.1 * 0.95, why: 'deals worth 10% more, 5% fewer won' },
  { id: 'one-price-loss', plan: { ...one, priceLoss: { low: 1, likely: 1, high: 1 } }, levers: [PRICE_RISE], hand: 550000 * 1.1 * 0.9, why: 'price up 10% with a break-even loss: 10% fewer won' },
  { id: 'one-slower', plan: { ...one, alreadyRunning: true }, levers: [{ slower: [{ channel: 'a', days: 30 }] }], hand: 550000, why: 'one channel 30 days slower acts like a longer cycle for that channel' },
  { id: 'orrinvale', plan: ORRINVALE, levers: [] },
  { id: 'orrinvale-cut', plan: ORRINVALE, levers: [B] },
  { id: 'orrinvale-dry', plan: ORRINVALE, levers: [DRY] },
  { id: 'orrinvale-reps', plan: ORRINVALE, levers: [REPS] },
  { id: 'orrinvale-longer', plan: ORRINVALE, levers: [LONG] },
  { id: 'orrinvale-smaller', plan: ORRINVALE, levers: [SMALL] },
  { id: 'orrinvale-price', plan: ORRINVALE, levers: [PRICE] },
  { id: 'orrinvale-stacked', plan: ORRINVALE, levers: [B, LONG] },
  { id: 'no-limit', plan: noLimit, levers: [], exact: true },
  { id: 'no-limit-longer', plan: noLimit, levers: [LONG], exact: true },
  { id: 'no-limit-stacked', plan: noLimit, levers: [B, SMALL, DRY], exact: true },
  { id: 'quarter', plan: quarter, levers: [], exact: true },
  { id: 'quarter-longer', plan: quarter, levers: [LONG], exact: true },
  { id: 'no-limit-slower', plan: noLimit, levers: [{ slower: [{ channel: 'partners', days: 29 }] }], exact: true },
  { id: 'orrinvale-sooner', plan: ORRINVALE, levers: [{ cycleDays: -30 }], why: 'a shorter cycle speeds up new deals only; deals in progress keep their pace' },
  { id: 'no-limit-growing', plan: { ...noLimit, channels: noLimit.channels.map((c) => ({ ...c, growth: 0.02 })) }, levers: [B], exact: true },
  { id: 'orrinvale-slower', plan: ORRINVALE, levers: [{ slower: [{ channel: 'events', days: 30 }] }] },
  { id: 'tight-team', plan: tight, levers: [] },
  { id: 'tight-team-reps', plan: tight, levers: [REPS] },
  { id: 'tight-team-lose-reps', plan: tight, levers: [LOSE], why: 'two reps leave at the start' },
  { id: 'orrinvale-price-rise', plan: ORRINVALE, levers: [PRICE_RISE], why: 'the price loss is drawn per run' },
  { id: 'orrinvale-no-market', plan: { ...ORRINVALE, market: 0 }, levers: [], why: 'channels move on their own' },
  { id: 'orrinvale-strong-market', plan: { ...ORRINVALE, market: 0.8 }, levers: [], why: 'one market moves every channel together' },
];
