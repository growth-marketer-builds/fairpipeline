// How a checked line is shown, kept apart from the page so it can be tested. A line carries a label saying who
// wrote it, never a stamp on the whole sentence. On a checked AI line only the checked number is marked.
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
