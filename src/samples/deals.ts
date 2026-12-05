// A made-up year of Orrinvale deals, written as a HubSpot-style CSV export with the mess real exports
// have: currency signs, commas in numbers, mixed date styles, blank rows and the odd bad cell.
// It is generated from a fixed seed, so the file is the same every time. Every company name is invented.
import { mulberry32, poissonInv, triangular } from '../engine/random.js';
import { ORRINVALE_HISTORY } from './orrinvale.js';

const FIRST = ['Bram', 'Cor', 'Dun', 'Elv', 'Fen', 'Gal', 'Hol', 'Ister', 'Jun', 'Kell', 'Lorn', 'Mar', 'Nor', 'Ost', 'Pell', 'Quen', 'Rav', 'Sel', 'Tarn', 'Vey', 'Wick', 'Yarl'];
const SECOND = ['by', 'mere', 'wick', 'stead', 'holt', 'ford', 'vale', 'combe', 'ridge', 'ley', 'brook', 'gate'];
const TRADE = ['Freight', 'Dental', 'Foods', 'Logistics', 'Clinics', 'Studio', 'Builders', 'Insurance', 'Labs', 'Outdoor', 'Print', 'Travel', 'Legal', 'Farms'];
const OPEN_STAGES = ['Appointment scheduled', 'Qualified to buy', 'Presentation scheduled', 'Decision maker bought-in', 'Contract sent'];

const DAY = 86400000;
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const us = (d: Date) => `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${d.getUTCFullYear()}`;

export function orrinvaleDealsCsv(seed = 2026): string {
  const rng = mulberry32(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)]!;
  const end = Date.UTC(ORRINVALE_HISTORY.year, 11, 31);
  const lines: string[] = ['Deal Name,Original Source,Create Date,Close Date,Deal Stage,Amount,Pipeline'];
  let n = 0;
  for (let month = 0; month < 12; month++) {
    for (const ch of ORRINVALE_HISTORY.channels) {
      const count = poissonInv(rng(), ch.oppsPerMonth);
      for (let k = 0; k < count; k++) {
        n++;
        const created = new Date(Date.UTC(ORRINVALE_HISTORY.year, month, 1 + Math.floor(rng() * 28), 9 + Math.floor(rng() * 8), Math.floor(rng() * 60)));
        const days = Math.round(triangular(rng(), ch.days[0], ch.days[1], ch.days[2]));
        const amount = Math.round(triangular(rng(), ch.deal[0], ch.deal[1], ch.deal[2]) / 50) * 50;
        const wins = rng() < ch.winRate;
        // Lost deals usually go quiet sooner than won ones close.
        const closeAt = created.getTime() + (wins ? days : Math.round(days * (0.4 + rng() * 0.6))) * DAY;
        const closed = closeAt <= end;
        const stage = !closed ? pick(OPEN_STAGES) : wins ? 'Closed won' : 'Closed lost';
        const company = `${pick(FIRST)}${pick(SECOND)} ${pick(TRADE)}`;
        const name = n % 9 === 0 ? `"${company}, Ltd - ${pick(['new', 'pilot', 'team plan'])}"` : `${company} - ${pick(['new', 'pilot', 'team plan'])}`;
        // Amounts written the ways people write them.
        const style = n % 7;
        const amt = n % 53 === 0 ? 'n/a' : style === 0 ? String(amount) : style === 1 ? `"$ ${amount.toLocaleString('en-US')}"` : `"$${amount.toLocaleString('en-US')}.00"`;
        const createdText = `${iso(created)} ${pad(created.getUTCHours())}:${pad(created.getUTCMinutes())}`;
        const closeText = closed ? us(new Date(closeAt)) : '';
        lines.push([name, ch.source, createdText, closeText, stage, amt, 'Sales pipeline'].join(','));
        if (n % 97 === 0) lines.push(',,,,,,');
      }
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}
