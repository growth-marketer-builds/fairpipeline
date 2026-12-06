// CSV import with messy, real-world files from four CRM styles.
import { describe, expect, it } from 'vitest';
import { applyHistory, channelKindFor, currencyOf, defaultTargets, guessColumns, rangeOf, readDeals, readOutcome, summarise, wilson } from '../src/csv/history.js';
import { detectDateOrder, parseCsv, parseDate, parseMoney } from '../src/csv/read.js';
import { orrinvaleDealsCsv } from '../src/samples/deals.js';
import { mulberry32, triangular } from '../src/engine/random.js';
import type { Deal } from '../src/csv/history.js';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

describe('CSV text', () => {
  it('handles quotes, commas inside quotes, doubled quotes, CRLF, a BOM and blank rows', () => {
    const rows = parseCsv('﻿Name,Amount\r\n"Brennick Foods, Ltd","$1,200.00"\r\n,\r\n\r\n"Say ""hi""",5\r\n');
    expect(rows).toEqual([
      ['Name', 'Amount'],
      ['Brennick Foods, Ltd', '$1,200.00'],
      ['Say "hi"', '5'],
    ]);
  });

  it('reads semicolons and tabs when that is what the file uses', () => {
    expect(parseCsv('a;b\n"1,5";2')).toEqual([['a', 'b'], ['1,5', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('keeps a line break inside a quoted cell', () => {
    expect(parseCsv('a,b\n"line one\nline two",3')).toEqual([['a', 'b'], ['line one\nline two', '3']]);
  });
});

describe('money', () => {
  it.each([
    ['$18,400.00', 18400],
    ['$ 21,000', 21000],
    ['18400', 18400],
    ['£1 200', 1200],
    ['1.200,50 €', 1200.5],
    ['1234,5', 1234.5],
    ['USD 9,000', 9000],
    ['(1,500)', -1500],
    ['12k', 12000],
    ['$1.2M', 1200000],
    ['1.234.567', 1234567],
    ['€ 4.500', 4500],
  ])('reads %s', (raw, want) => expect(parseMoney(raw)).toBe(want));

  it.each(['', 'n/a', 'N/A', '-', 'tbc', 'twelve'])('gives null for %s', (raw) => expect(parseMoney(raw)).toBeNull());
});

describe('dates', () => {
  it.each([
    ['2026-03-14', '2026-03-14'],
    ['2026-03-14 10:22', '2026-03-14'],
    ['2026-03-14T10:22:00Z', '2026-03-14'],
    ['2026/3/4', '2026-03-04'],
    ['03/14/2026', '2026-03-14'],
    ['3/4/26', '2026-03-04'],
    ['14 Mar 2026', '2026-03-14'],
    ['14-March-2026', '2026-03-14'],
    ['Mar 14, 2026', '2026-03-14'],
    ['Saturday, March 14th 2026', '2026-03-14'],
    ['46095', '2026-03-14'],
  ])('reads %s', (raw, want) => expect(ymd(parseDate(raw))).toBe(want));

  it('reads day-first when told to', () => {
    expect(ymd(parseDate('14/03/2026', 'DMY'))).toBe('2026-03-14');
    expect(ymd(parseDate('04.03.2026', 'DMY'))).toBe('2026-03-04');
  });

  it('refuses dates that do not exist', () => {
    expect(parseDate('02/30/2026')).toBeNull();
    expect(parseDate('13/13/2026')).toBeNull();
    expect(parseDate('soon')).toBeNull();
  });

  it('works out the date order from the column, and says when it cannot', () => {
    expect(detectDateOrder(['03/04/2026', '25/04/2026'])).toEqual({ order: 'DMY', sure: true });
    expect(detectDateOrder(['03/04/2026', '04/25/2026'])).toEqual({ order: 'MDY', sure: true });
    expect(detectDateOrder(['03/04/2026', '05/06/2026'])).toEqual({ order: 'MDY', sure: false });
    expect(detectDateOrder(['2026-03-04'])).toEqual({ order: 'MDY', sure: true });
  });
});

describe('columns from four CRM styles', () => {
  it('HubSpot', () => {
    const m = guessColumns(['Deal Name', 'Original Source', 'Create Date', 'Close Date', 'Deal Stage', 'Amount', 'Pipeline']);
    expect(m.columns).toMatchObject({ name: 0, source: 1, created: 2, closed: 3, stage: 4, amount: 5 });
    expect(m.unsure).toEqual([]);
  });

  it('Salesforce', () => {
    const m = guessColumns(['Opportunity Name', 'Lead Source', 'Created Date', 'Close Date', 'Stage', 'Amount', 'Won']);
    expect(m.columns).toMatchObject({ name: 0, source: 1, created: 2, closed: 3, stage: 4, amount: 5, outcome: 6 });
    expect(m.unsure).toEqual([]);
  });

  it('Pipedrive, with "Deal - " in front of every header', () => {
    const m = guessColumns(['Deal - Title', 'Deal - Source origin', 'Deal - Deal created', 'Deal - Won time', 'Deal - Status', 'Deal - Value']);
    expect(m.columns).toMatchObject({ name: 0, source: 1, created: 2, closed: 3, outcome: 4, amount: 5 });
    expect(m.unsure).toEqual([]);
  });

  it('Close', () => {
    const m = guessColumns(['lead_name', 'lead_source', 'date_created', 'date_won', 'status_type', 'value', 'value_currency']);
    expect(m.columns).toMatchObject({ name: 0, source: 1, created: 2, closed: 3, outcome: 4, amount: 5 });
  });

  it('a home-made sheet gets loose guesses and asks to confirm them', () => {
    const m = guessColumns(['Client', 'Where they came from (channel)', 'Opened on', 'Expected close date', 'Deal value USD', 'Result?']);
    expect(m.columns.source).toBe(1);
    expect(m.columns.closed).toBe(3);
    expect(m.columns.amount).toBe(4);
    expect(m.unsure).toEqual(expect.arrayContaining(['source', 'closed', 'amount']));
  });
});

describe('won, lost or open', () => {
  it.each([
    ['Won', '', 'won'],
    ['true', '', 'won'],
    ['lost', '', 'lost'],
    ['0', '', 'lost'],
    ['', 'Closed Won', 'won'],
    ['', 'closedwon', 'won'],
    ['', 'Closed Lost', 'lost'],
    ['', 'Contract sent', 'open'],
    ['open', 'Negotiation', 'open'],
  ] as const)('status %s, stage %s', (status, stage, want) => expect(readOutcome(status, stage)).toBe(want));
});

describe('channel names', () => {
  it.each([
    ['Paid Search', 'paid-search'],
    ['Google Ads', 'paid-search'],
    ['Trade show', 'events'],
    ['Webinar', 'events'],
    ['Partner referral', 'partners'],
    ['Reseller', 'partners'],
    ['SDR outbound', 'outbound'],
    ['Organic / Content', 'content'],
    ['SEO', 'content'],
    ['Podcast', 'custom'],
  ] as const)('%s is %s', (src, kind) => expect(channelKindFor(src)).toBe(kind));
});

describe('a messy Salesforce-style file, end to end', () => {
  const csv = [
    'Opportunity Name;Lead Source;Created Date;Close Date;Stage;Amount',
    'Brennick Foods - new;Webinar;03.02.2026;28.04.2026;Closed Won;"12.500,00 €"',
    'Oskvale Dental;Webinar;10.02.2026;02.05.2026;Closed Won;€ 9.800',
    'Tarnby Labs;Webinar;15.02.2026;01.03.2026;Closed Lost;',
    ';;;;;',
    'Holmere Travel;Webinar;20.02.2026;;Prospecting;"7.000"',
    'Quenford Print;Partner;not a date;01.03.2026;Closed Won;5000',
    'Velcombe Farms;Partner;25.02.2026;30.03.2026;Closed Lost;twelve',
    'Kellwick Legal;Content;01.09.2026;;Prospecting;',
  ].join('\n');

  it('reads day-first dates, European money, and skips what it cannot read with a reason', () => {
    const rows = parseCsv(csv, { keepBlank: true });
    const m = guessColumns(rows[0]!);
    const r = readDeals(rows, m);
    expect(r.dateOrder).toBe('DMY');
    expect(r.dateOrderSure).toBe(true);
    expect(r.deals).toHaveLength(6);
    // Updated: an unreadable date now says so, with the text, instead of "no date created".
    expect(r.skipped).toEqual([{ row: 7, why: 'date created not read: "not a date"' }]);
    expect(r.notes[0]!.why).toMatch(/twelve/);
    expect(r.deals[0]!.amount).toBe(12500);
    expect(ymd(r.deals[0]!.closed)).toBe('2026-04-28');
    const hs = summarise(r.deals);
    const web = hs.find((h) => h.source === 'Webinar')!;
    expect(web.won).toBe(2);
    expect(web.lost).toBe(1);
    expect(web.open).toBe(1);
    expect(web.winRate).toBeCloseTo(2 / 3, 10);
    // 84 days and 81 days: fewer than five, so lowest, middle and highest.
    expect(web.days).toEqual({ low: 81, likely: 82.5, high: 84 });
    // The year's average deal: the mean, plus and minus 1.28 standard errors.
    expect(web.deal!.likely).toBeCloseTo(11150, 6);
    expect(web.deal!.low).toBeCloseTo(11150 - 1.2816 * (1909.188 / Math.SQRT2), 0);
    expect(web.recent).toBe(0);
  });

  it('leaves deals too new to have closed out of the win rate, and keeps the band sensible with few deals', () => {
    const rows = parseCsv(csv.replace('Kellwick Legal;Content;01.09.2026', 'Kellwick Legal;Content;10.05.2026'), { keepBlank: true });
    const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
    // The file now ends on 10 May, so deals from 10 February on are under 90 days old and wait.
    expect(hs.find((h) => h.source === 'Webinar')!.recent).toBe(3);
    expect(hs.find((h) => h.source === 'Webinar')!.winRate).toBeNull();
    const all = wilson(3, 3);
    expect(all.likely).toBe(1);
    expect(all.low).toBeGreaterThan(0.5);
    expect(all.low).toBeLessThan(0.9);
  });
});

describe('history from the example file', () => {
  const rows = parseCsv(orrinvaleDealsCsv());
  const mapping = guessColumns(rows[0]!);
  const read = readDeals(rows, mapping);
  const hs = summarise(read.deals);

  it('is the same file every time', () => expect(orrinvaleDealsCsv()).toBe(orrinvaleDealsCsv()));

  it('reads every deal and finds all five sources', () => {
    expect(read.deals.length).toBeGreaterThan(1000);
    expect(read.skipped).toEqual([]);
    expect(hs.map((h) => h.kind).sort()).toEqual(['content', 'events', 'outbound', 'paid-search', 'partners']);
  });

  it('shows events winning fewer deals than the plan hopes', () => {
    const ev = hs.find((h) => h.kind === 'events')!;
    expect(ev.winRate!).toBeLessThan(ORRINVALE_PLAN.channels.find((c) => c.id === 'events')!.oppToWin.likely - 0.05);
  });

  it('fills the plan from history, keeping lead-to-opportunity rates and matching opportunities per month', () => {
    const targets = defaultTargets(ORRINVALE_PLAN, hs);
    expect(targets['Events']).toBe('events');
    const { plan, changed } = applyHistory(ORRINVALE_PLAN, hs, targets);
    expect(changed).toHaveLength(5);
    const ev = plan.channels.find((c) => c.id === 'events')!;
    const h = hs.find((x) => x.kind === 'events')!;
    expect(ev.oppToWin.likely).toBeCloseTo(h.winRate!, 3);
    expect(ev.leadToOpp).toEqual(ORRINVALE_PLAN.channels.find((c) => c.id === 'events')!.leadToOpp);
    expect(ev.leads.likely * ev.leadToOpp.likely).toBeCloseTo(h.oppsPerMonth!.likely, 0);
    // The original plan is not changed.
    expect(ORRINVALE_PLAN.channels.find((c) => c.id === 'events')!.oppToWin.likely).toBe(0.28);
  });

  it('adds a new channel for a source with no match, and skips tiny ones', () => {
    const extra = summarise([
      ...read.deals,
      ...Array.from({ length: 6 }, (_, i) => ({ name: `p${i}`, source: 'Podcast', created: new Date(Date.UTC(2026, i, 3)), closed: new Date(Date.UTC(2026, i, 28)), amount: 9000, outcome: (i % 2 ? 'won' : 'lost') as 'won' | 'lost' })),
      { name: 'x', source: 'Billboard', created: new Date(Date.UTC(2026, 1, 1)), closed: null, amount: null, outcome: 'open' as const },
    ]);
    const targets = defaultTargets(ORRINVALE_PLAN, extra);
    expect(targets['Podcast']).toBe('new:custom');
    expect(targets['Billboard']).toBe('skip');
    const { plan } = applyHistory(ORRINVALE_PLAN, extra, targets);
    const pod = plan.channels.find((c) => c.name === 'Podcast')!;
    expect(pod.id).toBe('podcast');
    expect(pod.oppToWin.likely).toBe(0.5);
  });

  it('joins two sources sent to one channel', () => {
    const targets = { ...defaultTargets(ORRINVALE_PLAN, hs), Outbound: 'events' };
    const { plan } = applyHistory(ORRINVALE_PLAN, hs, targets);
    const ev = plan.channels.find((c) => c.id === 'events')!;
    const a = hs.find((x) => x.source === 'Events')!;
    const b = hs.find((x) => x.source === 'Outbound')!;
    expect(ev.oppToWin.likely).toBeCloseTo((a.won + b.won) / (a.won + a.lost + b.won + b.lost), 3);
  });
});

describe('ranges from lists', () => {
  it('uses the 20th, 50th and 80th percentile with five or more values', () => {
    expect(rangeOf([1, 2, 3, 4, 5])).toEqual({ low: 1.8, likely: 3, high: 4.2 });
    expect(rangeOf([5, 1])).toEqual({ low: 1, likely: 3, high: 5 });
    expect(rangeOf([])).toBeNull();
  });
});

describe('80% bands become P10 and P90', () => {
  it('sets wider ends so the band holds 80% of draws', async () => {
    const { endsFor, triangular } = await import('../src/engine/random.js');
    const r = endsFor({ low: 80, likely: 100, high: 130 });
    expect(r.low).toBeLessThan(80);
    expect(r.high).toBeGreaterThan(130);
    expect(triangular(0.1, r.low, r.likely, r.high)).toBeCloseTo(80, 1);
    expect(triangular(0.9, r.low, r.likely, r.high)).toBeCloseTo(130, 1);
    // A rate stays between 0 and 1.
    const w = endsFor({ low: 0.05, likely: 0.4, high: 0.95 }, 0.1, 0, 1);
    expect(w.low).toBeGreaterThanOrEqual(0);
    expect(w.high).toBeLessThanOrEqual(1);
  });
});

describe('the file currency and new channels', () => {
  it('reads the currency most amounts are marked with', () => {
    expect(currencyOf(['£1,200', '£900', '1000'])).toBe('GBP');
    expect(currencyOf(['1.200,50 €', 'EUR 900'])).toBe('EUR');
    expect(currencyOf(['1200', '900', '$50'])).toBe(null);
  });

  it('starts a new channel at zero spend, since a deals file has none', () => {
    const rows = [['Source', 'Created', 'Closed', 'Amount', 'Stage'], ...Array.from({ length: 12 }, (_, i) => ['Webinar', `2026-0${1 + (i % 6)}-03`, `2026-0${3 + (i % 6)}-10`, '£12,000', i % 3 ? 'Closed Won' : 'Closed Lost'])];
    const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
    const r = applyHistory(ORRINVALE_PLAN, hs, { [hs[0]!.source]: 'new:events' });
    const added = r.plan.channels.find((c) => !ORRINVALE_PLAN.channels.some((o) => o.id === c.id))!;
    expect(added.spend).toEqual({ low: 0, likely: 0, high: 0 });
  });
});

describe('amount columns that are not first-year value', () => {
  it('asks about a total contract value or ARR column and says why', () => {
    for (const head of ['Total Contract Value', 'ARR', 'TCV']) {
      const m = guessColumns(['Deal Name', 'Original Source', 'Create Date', 'Close Date', 'Deal Stage', head]);
      expect(m.columns.amount).toBe(5);
      expect(m.unsure).toContain('amount');
      expect(m.notes?.amount).toMatch(/first-year value/);
    }
    const plain = guessColumns(['Deal Name', 'Original Source', 'Create Date', 'Close Date', 'Deal Stage', 'Amount']);
    expect(plain.unsure).not.toContain('amount');
    expect(plain.notes?.amount).toBeUndefined();
  });
});

describe('win rates read back from files where the true rate is known', () => {
  // Made-up files: each source wins a known share of deals, won deals take 30 to 200 days, and lost deals
  // go quiet sooner (a third of the time). The file ends on a fixed day, so recent deals are still open.
  const SOURCES = [
    { source: 'Webinar', rate: 0.22, days: [30, 60, 120] as const },
    { source: 'Partner', rate: 0.35, days: [60, 120, 200] as const },
    { source: 'Paid search', rate: 0.12, days: [30, 45, 90] as const },
    { source: 'Outbound', rate: 0.18, days: [40, 80, 150] as const },
  ];
  const DAY = 86400000;
  const fileFor = (seed: number): Deal[] => {
    const rng = mulberry32(seed);
    const start = Date.UTC(2025, 0, 1);
    const end = Date.UTC(2026, 11, 31);
    const out: Deal[] = [];
    for (const s of SOURCES)
      for (let k = 0; k < 400; k++) {
        const created = new Date(start + Math.floor(rng() * ((end - start) / DAY)) * DAY);
        const won = rng() < s.rate;
        const days = triangular(rng(), s.days[0], s.days[1], s.days[2]) * (won ? 1 : 1 / 3);
        const closed = new Date(created.getTime() + Math.round(days) * DAY);
        const open = closed.getTime() > end;
        out.push({ name: `${s.source} ${k}`, source: s.source, created, closed: open ? null : closed, amount: 10000, outcome: open ? 'open' : won ? 'won' : 'lost' });
      }
    return out;
  };

  it('shows no lean either way, where counting every closed deal leans low', () => {
    const errs: number[] = [];
    const naive: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const deals = fileFor(seed);
      for (const h of summarise(deals)) {
        const truth = SOURCES.find((s) => s.source === h.source)!.rate;
        errs.push(h.winRate! - truth);
        const closed = deals.filter((d) => d.source === h.source && d.outcome !== 'open');
        naive.push(closed.filter((d) => d.outcome === 'won').length / closed.length - truth);
      }
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    // 120 sources of about 300 settled deals each: an average error within half a point is no lean.
    expect(Math.abs(mean(errs))).toBeLessThan(0.005);
    expect(mean(naive)).toBeLessThan(-0.005);
  });
});
