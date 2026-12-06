// Turns an error from the AI call into one plain sentence, so nobody reads a raw SDK message.

const BY_STATUS: Record<number, string> = {
  400: 'Anthropic could not use that request. Try a different model, or try again.',
  401: 'Anthropic did not accept that key. Check it and try again.',
  403: 'That key is not allowed to use this model. Check your Anthropic account, or pick another model.',
  404: 'Anthropic does not know that model. Pick another model and try again.',
  413: 'That plan is too big to send to the AI in one go. Remove a channel or two and try again.',
  429: 'Anthropic says there have been too many requests, or the account is out of credit. Wait a minute and try again.',
  500: 'Anthropic had a problem on its side. Try again in a moment.',
  529: 'Anthropic is very busy right now. Try again in a minute.',
};
const NETWORK = 'We could not reach Anthropic. Check your internet connection and try again.';
const OTHER = 'The AI call did not work. Try again in a moment.';

/** One plain sentence for any error from the AI call. */
export function friendlyAiError(e: unknown): string {
  const err = e as { status?: unknown; name?: unknown; message?: unknown; cause?: unknown } | null;
  const message = typeof err?.message === 'string' ? err.message : '';
  const name = typeof err?.name === 'string' ? err.name : '';
  const status = typeof err?.status === 'number' ? err.status : Number(/^\s*(\d{3})\b/.exec(message)?.[1] ?? 0);
  if (status in BY_STATUS) return BY_STATUS[status]!;
  if (status >= 500) return BY_STATUS[500]!;
  if (/Connection|Timeout/i.test(name) || /connection|fetch failed|failed to fetch|network|timed? ?out|TypeError/i.test(message) || err?.cause instanceof TypeError) return NETWORK;
  // Our own plain messages pass through. Anything that looks like raw SDK output does not.
  if (message && message.length < 200 && !/[{}]|path:|request_id|https?:|\bat \w+\.|Error:/.test(message)) return message;
  return OTHER;
}
