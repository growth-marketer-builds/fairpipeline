// Reading a CRM export in the browser: the CSV itself, which column is which, and messy money and dates.
// Built for exports from HubSpot, Salesforce, Pipedrive and Close, and for files people have edited by hand.

/**
 * Splits CSV text into rows. Handles quotes, commas or semicolons or tabs, Windows line ends and a leading
 * BOM. Drops blank rows, unless `keepBlank` is set so row numbers still match the file.
 */
export function parseCsv(text: string, { keepBlank = false } = {}): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.slice(0, Math.max(0, src.search(/\r?\n/)) || src.length);
  const delim = [',', ';', '\t'].map((d) => [d, countOutsideQuotes(firstLine, d)] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const trimmed = rows.map((r) => r.map((c) => c.trim()));
  return keepBlank ? trimmed : trimmed.filter((r) => r.some((c) => c !== ''));
}

function countOutsideQuotes(line: string, d: string): number {
  let n = 0;
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === d && !q) n++;
  }
  return n;
}

/**
 * Reads a money amount however it is written: "$18,400.00", "£ 1 200", "1.200,50 €", "USD 9,000",
 * "(1,500)", "12k", "1.2M". Returns null when there is no number.
 */
export function parseMoney(raw: string): number | null {
  let s = raw.replace(/[  ]/g, ' ').trim();
  if (!s || /^(n\/?a|null|none|-+)$/i.test(s)) return null;
  const negative = /^\(.*\)$/.test(s) || /^[^\d(]*-/.test(s) || /-\s*$/.test(s);
  s = s.replace(/[()]/g, '').replace(/\b(USD|GBP|EUR|CAD|AUD|US\$)\b/gi, '').replace(/[$£€¥]/g, '').replace(/^\s*-|-\s*$/g, '').trim();
  const m = s.match(/^([\d.,' ]+)\s*([kKmMbB])?$/);
  if (!m) return null;
  let digits = m[1]!.replace(/[' ]/g, '');
  const lastComma = digits.lastIndexOf(',');
  const lastDot = digits.lastIndexOf('.');
  if (lastComma > lastDot) {
    // "1.234,56" or "1234,5": a comma with one or two digits after it, and no later dot, is a decimal comma.
    const after = digits.length - lastComma - 1;
    digits = after > 0 && after <= 2 ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '');
  } else {
    // "1,234.56", or "1.234.567" with dots as thousands.
    digits = digits.replace(/,/g, '');
    // "1.234.567", or "4.500": money is never written to three decimal places, so these dots group thousands.
    if ((digits.match(/\./g) ?? []).length > 1 || /^\d{1,3}\.\d{3}$/.test(digits)) digits = digits.replace(/\./g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(digits)) return null;
  let v = Number(digits);
  const unit = m[2]?.toLowerCase();
  if (unit === 'k') v *= 1e3;
  if (unit === 'm') v *= 1e6;
  if (unit === 'b') v *= 1e9;
  return negative ? -v : v;
}

export type DateOrder = 'MDY' | 'DMY';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Reads a date written many ways. Day-first or month-first numbers follow `order`. Returns a UTC date or null. */
export function parseDate(raw: string, order: DateOrder = 'MDY'): Date | null {
  const s = raw.trim();
  if (!s) return null;
  const make = (y: number, m: number, d: number, wide = false) => {
    // Two-digit years mean 20xx; a four-digit year such as 0001 is kept as written.
    if (y < 100 && !wide) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 ? dt : null;
  };
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/);
  if (m) return make(+m[1]!, +m[2]!, +m[3]!, true);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[ T,].*)?$/);
  if (m) {
    const wide = m[3]!.length === 4;
    return order === 'MDY' ? make(+m[3]!, +m[1]!, +m[2]!, wide) : make(+m[3]!, +m[2]!, +m[1]!, wide);
  }
  m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})\.?[ ,-]*(\d{2,4})/);
  if (m) {
    const mi = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase());
    return mi >= 0 ? make(+m[3]!, mi + 1, +m[1]!) : null;
  }
  m = s.match(/^(?:[A-Za-z]{3,9},?\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (m) {
    const mi = MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase());
    return mi >= 0 ? make(+m[3]!, mi + 1, +m[2]!) : null;
  }
  // A spreadsheet date number, such as 46100 for early 2026.
  m = s.match(/^(\d{5})(?:\.\d+)?$/);
  if (m && +m[1]! > 30000 && +m[1]! < 60000) return new Date(Date.UTC(1899, 11, 30) + +m[1]! * 86400000);
  return null;
}

/**
 * Works out whether dates like 03/04/2026 are month-first or day-first from the whole column. `sure` is
 * false when no date in the file settles it, so the confirm screen asks.
 */
export function detectDateOrder(values: string[]): { order: DateOrder; sure: boolean } {
  let mdy = false;
  let dmy = false;
  let any = false;
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (!m) continue;
    any = true;
    if (+m[1]! > 12) dmy = true;
    if (+m[2]! > 12) mdy = true;
  }
  if (dmy && !mdy) return { order: 'DMY', sure: true };
  if (mdy && !dmy) return { order: 'MDY', sure: true };
  return { order: 'MDY', sure: !any };
}
