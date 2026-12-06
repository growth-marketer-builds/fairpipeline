// Fixes from the pre-launch audit: wording that must follow the numbers, import messages and the target box.
import { beforeAll, describe, expect, it } from 'vitest';
import { cfoRead, fixedChallenges, sayFor } from '../src/board/fixed.js';
import { verify } from '../src/board/evidence.js';
import type { BoardContext } from '../src/board/context.js';
import { moneyUi, readTarget } from '../src/board/display.js';
import { channelKindFor, guessColumns, readDeals, summarise } from '../src/csv/history.js';
import { importNotes, thinNote } from '../src/csv/messages.js';
import { parseCsv, parseMoney } from '../src/csv/read.js';
import { orrinvaleDealsCsv } from '../src/samples/deals.js';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';
import { simulate } from '../src/engine/simulate.js';
import { PRESETS, runEach } from '../src/engine/scenarios.js';
import { sensitivity } from '../src/engine/sensitivity.js';
import { defaultTargets } from '../src/csv/history.js';

let ctx: BoardContext;
beforeAll(() => {
  const plan = ORRINVALE_PLAN;
  const base = simulate(plan, {}, { trials: 1500 });
  const rows = parseCsv(orrinvaleDealsCsv());
  const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
  const t = defaultTargets(plan, hs);
  const history = Object.fromEntries(hs.filter((h) => plan.channels.some((c) => c.id === t[h.source])).map((h) => [t[h.source]!, h]));
  ctx = { plan, base, scenarios: runEach(plan, PRESETS, base), swings: sensitivity(plan, base, 400), history };
});

describe('"What are you doing about it?"', () => {
  it('is a prompt for the user to fill in, never a commitment in their voice', () => {
    const q = cfoRead(ctx).questions.find((x) => x.q === 'What are you doing about it?')!;
    expect(q.prompt).toBe(true);
    expect(q.a.text).toMatch(/^Write what you will change, and how you will report it\./);
    expect(q.a.text).not.toMatch(/\bWe (are|will|check)\b/);
    expect(q.a.status).toBe('checked');
  });

  it('is a prompt with no history too, and no other question is marked as one', () => {
    const r = cfoRead({ ...ctx, history: {} });
    expect(r.questions.filter((x) => x.prompt)).toHaveLength(1);
    expect(r.questions.find((x) => x.prompt)!.a.text).not.toMatch(/\bWe (are|will|check)\b/);
  });
});

describe('the Head of Sales line follows the capacity share', () => {
  const roomy = { ...ORRINVALE_PLAN, team: { ...ORRINVALE_PLAN.team, reps: 30 } };
  const line = (over: number) => {
    const base = { ...simulate(roomy, {}, { trials: 600 }), overCapacity: over };
    const c = { ...ctx, plan: roomy, base, scenarios: runEach(roomy, PRESETS, base), history: {} };
    const o = fixedChallenges(c).find((x) => x.persona === 'sales' && x.check.type === 'result')!;
    return { o, v: verify(o, c, sayFor(roomy)) };
  };

  it('over capacity in a minority of months: says so, does not blame leads, and offers one rep fewer at most', () => {
    const { o, v } = line(0.21);
    expect(o.text).toMatch(/over that in 21% of months/);
    expect(o.text).not.toMatch(/Leads, not people/);
    expect(o.text).toMatch(/Hiring is not the fix/);
    expect(o.fixLabel).toBe('Try it with one rep fewer');
    expect(v.status, v.why).toBe('checked');
  });

  it('over capacity in most months: says deals are lost and offers two more reps', () => {
    const { o } = line(0.4);
    expect(o.text).toMatch(/over that in 40% of months/);
    expect(o.text).toMatch(/Deals we cannot work are deals we lose/);
    expect(o.text).not.toMatch(/Leads, not people/);
    expect(o.fixLabel).toBe('Try two more reps');
  });

  it('under capacity: says the team is not the limit', () => {
    const { o } = line(0.01);
    expect(o.text).toMatch(/not what limits it/);
    expect(o.text).not.toMatch(/over that in/);
  });
});

describe('channelKindFor', () => {
  it('does not read "Leads" as ads', () => {
    expect(channelKindFor('Leads')).toBe('custom');
    expect(channelKindFor('Inbound leads')).toBe('content');
    expect(channelKindFor('Cold leads')).toBe('outbound');
  });
  it('still reads real ads', () => {
    expect(channelKindFor('Google Ads')).toBe('paid-search');
    expect(channelKindFor('Paid ads')).toBe('paid-search');
    expect(channelKindFor('Ads')).toBe('paid-search');
  });
});

const read = (text: string) => {
  const rows = parseCsv(text);
  return readDeals(rows, guessColumns(rows[0]!));
};
const HEAD = 'Deal name,Source,Create date,Close date,Amount,Stage\n';

describe('import messages', () => {
  it('rows with unread columns are not called blank', () => {
    const r = read('Quelle,Phase,Gewonnen\nWeb,Neu,ja\nMesse,Neu,nein\nWeb,Neu,ja\n');
    const n = importNotes(r);
    expect(r.deals).toHaveLength(0);
    expect(n.rowsNote).toMatch(/3 rows left out because the columns you picked held nothing we could read/);
    expect(n.rowsNote).not.toMatch(/blank/);
  });

  it('says there is nothing to use, and offers no fill, when no deals are read', () => {
    const n = importNotes(read('Quelle,Phase,Gewonnen\nWeb,Neu,ja\n'));
    expect(n.nothingToUse).toMatch(/nothing to use/);
    expect(n.canFill).toBe(false);
    expect(n.canCompare).toBe(false);
  });

  it('says 0 won and 0 lost plainly when outcome words are not recognised, and offers no fill', () => {
    const r = read(HEAD + 'A,Events,2026-01-05,2026-02-05,1000,Gewonnen\nB,Events,2026-01-06,2026-02-06,2000,Verloren\n');
    const n = importNotes(r);
    expect(r.deals).toHaveLength(2);
    expect(n.nothingToUse).toMatch(/0 won and 0 lost/);
    expect(n.canFill).toBe(false);
    expect(n.canCompare).toBe(true);
    expect(thinNote(summarise(r.deals))).not.toMatch(/Every source/);
  });

  it('offers a fill when there are closed deals', () => {
    const n = importNotes(read(HEAD + 'A,Events,2026-01-05,2026-02-05,1000,Closed Won\nB,Events,2026-01-06,2026-02-06,2000,Closed Lost\n'));
    expect(n.nothingToUse).toBeNull();
    expect(n.canFill).toBe(true);
  });

  it('claims "at least 10 closed deals" only when every source has them', () => {
    const rows = parseCsv(orrinvaleDealsCsv());
    const own = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
    expect(own.every((x) => x.won + x.lost >= 10)).toBe(true);
    expect(thinNote(own)).toBe('Every source has at least 10 closed deals.');
    const few = summarise(read(HEAD + 'A,Content,2026-01-03,2026-02-03,900,Closed Won\nB,Content,2026-01-04,2026-02-04,900,Closed Won\nC,Content,2026-01-05,2026-02-04,900,Closed Won\n').deals);
    expect(thinNote(few)).toMatch(/Content has fewer than 10 closed deals/);
    expect(thinNote([])).toBeNull();
  });

  it('warns with the count when rows repeat exactly', () => {
    const row = 'A,Events,2026-01-05,2026-02-05,1000,Closed Won\n';
    const r = read(HEAD + row.repeat(5) + 'B,Events,2026-01-06,2026-02-06,2000,Closed Lost\n');
    expect(r.duplicates).toBe(4);
    expect(importNotes(r).duplicateWarning).toMatch(/^4 rows are an exact copy of another row/);
    expect(importNotes(read(HEAD + row)).duplicateWarning).toBeNull();
  });

  it('gives the reason and formats that work when a date cannot be read', () => {
    const r = read(HEAD + 'A,Events,5th Jan 2026,2026-02-05,1000,Closed Won\nB,Events,2026-01-06,2026-02-06,2000,Closed Lost\n');
    expect(r.skipped).toEqual([{ row: 2, why: 'date created not read: "5th Jan 2026"' }]);
    const n = importNotes(r);
    expect(n.rowsNote).toMatch(/1 row skipped because the date created could not be read/);
    expect(n.dateHelp).toMatch(/2026-01-05, 05\/01\/2026, 5 Jan 2026 or Jan 5, 2026/);
    expect(n.dateHelp).toMatch(/"5th Jan 2026" in row 2 was not read/);
  });

  it('keeps an empty date apart from an unreadable one', () => {
    const r = read(HEAD + 'A,Events,,2026-02-05,1000,Closed Won\nB,Events,2026-01-06,2026-02-06,2000,Closed Lost\n');
    expect(importNotes(r).rowsNote).toMatch(/1 row skipped with the date created empty/);
    expect(importNotes(r).dateHelp).toBeNull();
  });
});

describe('the target box', () => {
  it('rejects 0, negative, blank and words, and says why', () => {
    for (const raw of ['0', '-5', '$-5', '', '   ', 'abc']) {
      const r = readTarget(raw);
      expect(r.ok, raw).toBe(false);
      if (!r.ok) expect(r.why).toMatch(/Type the target as a number/);
    }
    const zero = readTarget('0');
    expect(!zero.ok && zero.why).toMatch(/more than zero/);
    const blank = readTarget('');
    expect(!blank.ok && blank.why).toMatch(/empty/);
    const word = readTarget('abc');
    expect(!word.ok && word.why).toMatch(/"abc" is not a number/);
  });

  it('reads a good target', () => {
    expect(readTarget('2.5M')).toEqual({ ok: true, value: 2_500_000 });
    expect(readTarget('800000')).toEqual({ ok: true, value: 800_000 });
  });

  it('reads "$-5" as negative, not 5', () => {
    expect(parseMoney('$-5')).toBe(-5);
    expect(parseMoney('-$5')).toBe(-5);
    expect(parseMoney('$5')).toBe(5);
  });

  it('writes billions as $1B, not $1000M', () => {
    expect(moneyUi(1e9)).toBe('$1B');
    expect(moneyUi(1.5e9)).toBe('$1.5B');
    expect(moneyUi(12e9)).toBe('$12B');
    expect(moneyUi(999_990_000)).toBe('$1B');
    expect(moneyUi(2_500_000)).toBe('$2.5M');
    expect(moneyUi(950_000_000)).toBe('$950M');
    expect(moneyUi(1e9, 'GBP')).toBe('£1B');
  });
});
