// The plain-words messages on the import confirm screen, kept apart from the page so they can be tested.
import type { ChannelHistory, ReadResult } from './history.js';

/** Date forms the reader understands, for the message about rows it could not read. */
export const DATE_EXAMPLES = '2026-01-05, 05/01/2026, 5 Jan 2026 or Jan 5, 2026';

const n = (x: number) => x.toLocaleString('en-US');
const rows = (x: number) => `${n(x)} ${x === 1 ? 'row' : 'rows'}`;

export interface ImportNotes {
  /** Added after "N deals read", for example ", 3 rows left out because ...". */
  rowsNote: string;
  /** Why rows with a date that could not be read were skipped, and what formats work. Null when none were. */
  dateHelp: string | null;
  /** Why rows with a date before 1990 or over a year ahead were left out. Null when none were. */
  rangeHelp: string | null;
  /** A warning about rows that repeat an earlier row exactly. Null when none do. */
  duplicateWarning: string | null;
  /** A plain statement that nothing can be used, or null when there is something to use. */
  nothingToUse: string | null;
  /** Whether filling the plan from this history makes sense. */
  canFill: boolean;
  /** Whether comparing with the plan makes sense. */
  canCompare: boolean;
}

/** False when the text is mostly NUL, replacement or other control characters, as a renamed picture or zip file is. */
export function looksLikeText(text: string): boolean {
  const sample = text.slice(0, 20_000);
  if (!sample) return true;
  let bad = 0;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) bad++;
  }
  return bad / sample.length < 0.02;
}

/** What the confirm screen says about the rows read, skipped and repeated, and whether there is anything to use. */
export function importNotes(read: ReadResult): ImportNotes {
  const unread = read.skipped.filter((x) => x.why === 'nothing to read in this row').length;
  const noDate = read.skipped.filter((x) => x.why === 'no date created').length;
  const badDate = read.skipped.filter((x) => x.why.startsWith('date created not read'));
  const outOfRange = read.skipped.filter((x) => x.why.startsWith('date out of range'));
  const rowsNote = [
    unread ? `, ${rows(unread)} left out because the columns you picked held nothing we could read` : '',
    noDate ? `, ${rows(noDate)} skipped with the date created empty` : '',
    badDate.length ? `, ${rows(badDate.length)} skipped because the date created could not be read` : '',
    outOfRange.length ? `, ${rows(outOfRange.length)} left out because a date was before 1990 or more than a year after today` : '',
  ].join('');
  const example = badDate[0]?.why.match(/"(.*)"/)?.[1];
  const dateHelp = badDate.length ? `Dates we can read look like ${DATE_EXAMPLES}.${example ? ` For example, "${example}" in row ${badDate[0]!.row} was not read.` : ''} Change those dates in your file, or pick another column.` : null;
  const rangeExample = outOfRange[0]?.why.match(/"(.*)"/)?.[1];
  const rangeHelp = outOfRange.length ? `${rows(outOfRange.length)} ${outOfRange.length === 1 ? 'was' : 'were'} left out because a date was before 1990 or more than a year after today. Those dates are usually typing mistakes.${rangeExample ? ` For example, "${rangeExample}" in row ${outOfRange[0]!.row}.` : ''} Fix them in your file if the deals are real.` : null;
  const duplicateWarning = read.duplicates && read.deals.length ? `${rows(read.duplicates)} ${read.duplicates === 1 ? 'is' : 'are'} an exact copy of another row. Each one is counted as a separate deal, so repeats make win rates look more certain than they are. Remove them from your file if they are not real.` : null;
  const won = read.deals.filter((d) => d.outcome === 'won').length;
  const lost = read.deals.filter((d) => d.outcome === 'lost').length;
  let nothingToUse: string | null = null;
  if (!read.deals.length) nothingToUse = 'No deals could be read from this file, so there is nothing to use. Check the columns above, then try again.';
  else if (won + lost === 0) nothingToUse = `0 won and 0 lost deals were read, so there are no win rates or deal sizes to use. We read won and lost from words such as Won, Lost, Closed Won and Closed Lost, in English, German, Spanish, French, Portuguese, Italian or Dutch. Pick the column that holds the result, or change the words in your file.`;
  return { rowsNote, dateHelp, rangeHelp, duplicateWarning, nothingToUse, canFill: won + lost > 0, canCompare: read.deals.length > 0 };
}

/** The line under the sources table about thin sources. Null when there are no sources at all. */
export function thinNote(hs: ChannelHistory[]): string | null {
  if (!hs.length) return null;
  const thin = hs.filter((x) => x.won + x.lost < 10).map((x) => x.source);
  if (!thin.length) return 'Every source has at least 10 closed deals.';
  return `${thin.join(', ')} ${thin.length === 1 ? 'has' : 'have'} fewer than 10 closed deals, so ${thin.length === 1 ? 'its' : 'their'} win rate and deal size are a rough guide. The ranges taken from them are kept wide for that reason.`;
}
