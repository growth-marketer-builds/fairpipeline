// Fixes from the second audit: big files, binary files, plurals and plain error words.
import { describe, expect, it } from 'vitest';
import { guessColumns, readDeals, summarise } from '../src/csv/history.js';
import { importNotes, looksLikeText } from '../src/csv/messages.js';
import { parseCsv } from '../src/csv/read.js';
import { plural, points } from '../src/engine/format.js';
import { lastYearWon } from '../site/src/channels-step.js';
import { friendlyAiError } from '../site/src/ai-errors.js';

describe('a very large file', () => {
  it('reads 150,000 rows without a stack overflow', () => {
    const lines = ['Source,Created,Closed,Amount,Stage'];
    for (let i = 0; i < 150_000; i++) {
      const m = String((i % 12) + 1).padStart(2, '0');
      lines.push(`Web,2025-${m}-05,2025-${m}-20,${1000 + (i % 500)},${i % 3 ? 'Closed Won' : 'Closed Lost'}`);
    }
    const rows = parseCsv(lines.join('\n'));
    const read = readDeals(rows, guessColumns(rows[0]!));
    expect(read.deals.length).toBe(150_000);
    const hs = summarise(read.deals);
    expect(hs[0]!.deals).toBe(150_000);
    expect(hs[0]!.months).toBe(12);
    expect(lastYearWon(read.deals)!.deals).toBeGreaterThan(0);
  });
});

describe('a file that is not text', () => {
  it('is recognised, and a repeat warning is not shown when no deals were read', () => {
    expect(looksLikeText('Source,Created\nWeb,2026-01-05\n')).toBe(true);
    expect(looksLikeText('\u0000\u0001��PNG\u0000\u0000�'.repeat(50))).toBe(false);
    const rows = [['a\u0000', 'b'], ['x', 'y'], ['x', 'y']];
    const n = importNotes(readDeals(rows, guessColumns(rows[0]!)));
    expect(n.duplicateWarning).toBeNull();
  });
});

describe('plurals', () => {
  it('says 1 of a thing, not 1 things', () => {
    expect(plural(1, 'deal')).toBe('1 deal');
    expect(plural(1500, 'deal')).toBe('1,500 deals');
    expect(plural(0, 'sales rep')).toBe('0 sales reps');
    expect(points(-1)).toBe('-1 point');
    expect(points(3)).toBe('+3 points');
  });
});

describe('AI errors in plain words', () => {
  it('maps each status and a network failure to one sentence', () => {
    for (const s of [400, 401, 403, 404, 429, 500, 529]) {
      const t = friendlyAiError({ status: s, message: `${s} invalid x-api-key (path: /v1/messages)` });
      expect(t).not.toMatch(/path|x-api-key|\d{3}/);
    }
    expect(friendlyAiError({ status: 401, message: 'x' })).toBe('Anthropic did not accept that key. Check it and try again.');
    expect(friendlyAiError(new Error('Connection to api.anthropic.com failed: TypeError'))).toMatch(/could not reach/);
    expect(friendlyAiError(new Error('530 weird'))).toMatch(/problem on its side/);
  });
});
