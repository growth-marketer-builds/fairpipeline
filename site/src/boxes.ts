// Number boxes: each one is checked against its limits, and a bad one shows its message right beside it.
import { readBox } from '../../src/engine/limits.js';
import { h } from './dom.js';

/** The boxes holding a bad number right now. */
const bad = new Set<HTMLInputElement>();
let uid = 0;

/** Where a box's message goes: a line the row shares, or one made after the box. */
function messageFor(input: HTMLInputElement, host: HTMLElement | null): HTMLElement {
  if (host) return host;
  const existing = input.parentElement?.querySelector<HTMLElement>(`:scope > [data-for="${input.id}"]`);
  if (existing) return existing;
  const p = h('p', { class: 'error box-error', role: 'alert', 'data-for': input.id, id: `${input.id || `box-${++uid}`}-error` });
  input.after(p);
  return p;
}

/** Takes the bad mark off a box and puts back the hint it was linked to before. */
function unmark(input: HTMLInputElement) {
  input.removeAttribute('aria-invalid');
  if (input.dataset.was === undefined) return;
  if (input.dataset.was) input.setAttribute('aria-describedby', input.dataset.was);
  else input.removeAttribute('aria-describedby');
  delete input.dataset.was;
}

/**
 * Checks a number box. A good number returns its value and clears the message. A bad one marks the box, shows the
 * message beside it, moves focus there, and returns null so the old number stays in the plan.
 * `row` holds every box that shares `host`, so the message goes only when none of them is bad.
 */
export function checkBox(input: HTMLInputElement, min: number, max: number, name: string, host: HTMLElement | null = null, row: HTMLInputElement[] = [input]): number | null {
  const r = readBox(input.value, min, max, input.validity.badInput);
  const msg = messageFor(input, host);
  if (r.ok) {
    bad.delete(input);
    unmark(input);
    if (!row.some((x) => bad.has(x))) msg.hidden = true;
    if (msg.hidden) msg.textContent = '';
    return r.value;
  }
  bad.add(input);
  input.setAttribute('aria-invalid', 'true');
  if (!msg.id) msg.id = `box-msg-${++uid}`;
  if (input.dataset.was === undefined) input.dataset.was = input.getAttribute('aria-describedby') ?? '';
  input.setAttribute('aria-describedby', `${msg.id} ${input.dataset.was}`.trim());
  msg.textContent = `${name}: ${r.why}`;
  msg.hidden = false;
  // After the browser has finished moving focus on from the box.
  setTimeout(() => input.focus(), 0);
  return null;
}

/** The first box on the page that still holds a bad number, or null. */
export function firstBadBox(): HTMLInputElement | null {
  for (const x of bad) if (x.isConnected) return x;
  bad.clear();
  return null;
}

/** Forgets every bad box, such as when the boxes are filled again from the plan. */
export function clearBadBoxes() {
  for (const x of bad) unmark(x);
  bad.clear();
  for (const m of document.querySelectorAll<HTMLElement>('.box-error')) {
    m.hidden = true;
    m.textContent = '';
  }
}
