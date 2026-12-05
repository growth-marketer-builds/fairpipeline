// The ready-made example: Orrinvale, a made-up company that sells workflow software to mid-sized firms.
// Its plan and its year of deals are invented. Any likeness to a real company is by chance.
import type { Plan } from '../engine/types.js';

const r = (low: number, likely: number, high: number) => ({ low, likely, high });

export const ORRINVALE_PLAN: Plan = {
  version: 1,
  name: 'Orrinvale 2027 new business plan',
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

/**
 * What really happened in 2026, per channel, used to make the made-up deals file. It differs from the
 * plan on purpose in a few places (events won fewer deals, partner deals took longer), so the sceptical
 * CFO read has something real to find.
 */
export const ORRINVALE_HISTORY = {
  year: 2026,
  channels: [
    { source: 'Paid Search', oppsPerMonth: 38, winRate: 0.21, deal: [13000, 17500, 24000], days: [40, 68, 105] },
    { source: 'Events', oppsPerMonth: 21, winRate: 0.2, deal: [22000, 30000, 41000], days: [55, 92, 150] },
    { source: 'Partner referral', oppsPerMonth: 12, winRate: 0.31, deal: [26000, 34000, 47000], days: [70, 110, 160] },
    { source: 'Outbound', oppsPerMonth: 13, winRate: 0.15, deal: [15000, 21000, 31000], days: [55, 88, 135] },
    { source: 'Organic / Content', oppsPerMonth: 12, winRate: 0.26, deal: [11000, 14500, 19500], days: [35, 58, 95] },
  ],
} as const;
