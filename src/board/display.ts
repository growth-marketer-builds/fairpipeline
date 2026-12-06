// How a checked line is shown, kept apart from the page so it can be tested. A line carries a label saying who
// wrote it, never a stamp on the whole sentence. On a checked AI line only the checked number is marked.
import { currencySymbol, money } from '../engine/format.js';
import type { Plan } from '../engine/types.js';
import { parseMoney } from '../csv/read.js';
import type { BoardContext } from './context.js';
import { checkedAt, type Verified } from './evidence.js';

export type Tag = { kind: 'opinion' | 'ai' | 'built'; text: string };

/** The label on a line: "Opinion", "AI's view" or "From your numbers". */
export function tagOf(v: Verified): Tag {
  if (v.status !== 'checked') return { kind: 'opinion', text: 'Opinion' };
  return v.ai ? { kind: 'ai', text: "AI's view" } : { kind: 'built', text: 'From your numbers' };
}

/** A line split around its checked number, or the whole line in `before` when nothing is marked. */
export function lineParts(v: Verified, ctx: BoardContext): { before: string; mark: string; after: string } {
  const at = v.ai && v.status === 'checked' ? checkedAt(v.text, v.check, ctx) : null;
  if (!at) return { before: v.text, mark: '', after: '' };
  return { before: v.text.slice(0, at.start), mark: v.text.slice(at.start, at.end), after: v.text.slice(at.end) };
}

/** Money for the page: the engine's short style, with billions as "$1B" and not "$1000M". */
export function moneyUi(v: number, currency: Plan['currency'] = 'USD'): string {
  const a = Math.abs(v);
  if (a < 999_950_000) return money(v, currency);
  const s = currencySymbol(currency);
  const b = a / 1e9;
  const text = (b >= 10 ? b.toFixed(1) : b.toFixed(2)).replace(/\.?0+$/, '');
  return `${v < 0 ? '-' : ''}${s}${text}B`;
}

export type TargetRead = { ok: true; value: number } | { ok: false; why: string };

/** What the target box holds: a number above zero, or the reason it cannot be used. */
export function readTarget(raw: string): TargetRead {
  const text = raw.trim();
  const ask = 'Type the target as a number, such as 2.5M or 800000.';
  if (!text) return { ok: false, why: `The target is empty. ${ask}` };
  const v = parseMoney(text);
  if (v === null || !Number.isFinite(v)) return { ok: false, why: `"${text.slice(0, 20)}" is not a number. ${ask}` };
  if (v <= 0) return { ok: false, why: `The target must be more than zero. ${ask}` };
  return { ok: true, value: v };
}
