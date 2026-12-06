// Billions are written "$1.2B" everywhere, and every reader of numbers reads them back.
import { describe, expect, it } from 'vitest';
import { money } from '../src/engine/format.js';
import { quotedNumbers } from '../src/board/numbers.js';
import { parseMoney } from '../src/csv/read.js';

describe('billions', () => {
  it('the engine writes $1B, not $1000M', () => {
    expect(money(1e9)).toBe('$1B');
    expect(money(1.25e9)).toBe('$1.25B');
    expect(money(12e9)).toBe('$12B');
    expect(money(999_990_000)).toBe('$1B');
    expect(money(950_000_000)).toBe('$950M');
    expect(money(-2e9, 'EUR')).toBe('-€2B');
  });

  it('the number check reads $1.25B back as money', () => {
    const q = quotedNumbers('The plan needs $1.25B in bookings, P50 is $900M.');
    expect(q.map((x) => [x.value, x.unit])).toEqual([
      [1.25e9, 'money'],
      [9e8, 'money'],
    ]);
  });

  it('a range in billions reads both ends', () => {
    const q = quotedNumbers('P10 to P90 is $1.1-1.6B.');
    expect(q.map((x) => x.value)).toEqual([1.1e9, 1.6e9]);
  });

  it('a word that starts with b after a number is not billions', () => {
    const q = quotedNumbers('We closed 10 bookings worth $2M.');
    expect(q.map((x) => x.value)).toEqual([10, 2e6]);
  });

  it('a deals file can say 1.2B', () => {
    expect(parseMoney('$1.2B')).toBe(1.2e9);
    expect(parseMoney('3b')).toBe(3e9);
  });
});
