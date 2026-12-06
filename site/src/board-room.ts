// Step 5: the board room, where each challenge is checked against the plan.
import { customScenario, runEach } from '../../src/engine/scenarios.js';
import { chanceShift } from '../../src/engine/format.js';
import { type BoardContext } from '../../src/board/context.js';
import { PERSONAS, checkKey, fixIsValid, tryFix, verify, type Objection, type PersonaId, type Verified } from '../../src/board/evidence.js';
import { answerCheck, cfoRead, fixedChallenges, relabelRisky } from '../../src/board/fixed.js';
import { lineParts, tagOf } from '../../src/board/display.js';
import { $, h, store } from './dom.js';
import { State, state, aiKey, plan, money, say, announce, setAiKey, boardCtx, flow } from './state.js';
import { BADGE } from './settings.js';
import { friendlyAiError } from './ai-errors.js';

// ---------- Step 5: board room ----------

export function renderBoard() {
  const ctx = boardCtx();
  if (!ctx) {
    $('board').replaceChildren(h('p', { class: 'status' }, 'Getting your numbers ready for the board…'));
    $('cfo').replaceChildren();
    return;
  }
  const useAi = state.ai && state.aiFor === state.resultsFor;
  // An AI challenge with no fix borrows the fix of the page's own challenge on the same number, so every line on the
  // board says what to change.
  const ownFix = new Map(fixedChallenges(ctx).filter((o) => o.fix).map((o) => [checkKey(o.check), o] as const));
  const withFix = (o: Objection): Objection => {
    const k = checkKey(o.check);
    const mine = o.fix ? undefined : k ? ownFix.get(k) : undefined;
    return mine ? { ...o, fix: mine.fix, fixLabel: mine.fixLabel } : o;
  };
  const list = useAi ? state.ai!.challenges.map(markAi).map(withFix) : fixedChallenges(ctx);
  const verified = list.map((o) => verify(o, ctx, say()));
  // Each challenge once: a second line that checks the same number is left out.
  const seen = new Set<string>();
  const once = (v: Verified) => {
    const k = checkKey(v.check);
    if (!k) return true;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const dropped = verified.filter((v) => v.status === 'dropped');
  // Repeats go first, across the whole board: of the lines that check the same number, the checked one stays over an
  // opinion, then the first one written. Only then does a seat with nothing left fall back to the page's own lines.
  const rank = (v: Verified) => (v.status === 'checked' ? 0 : 1);
  const best = new Map<string, Verified>();
  for (const v of verified) {
    if (v.status === 'dropped') continue;
    const k = checkKey(v.check);
    if (!k) continue;
    const had = best.get(k);
    if (!had || rank(v) < rank(had)) best.set(k, v);
  }
  const kept = verified.filter((v) => v.status !== 'dropped' && (!checkKey(v.check) || best.get(checkKey(v.check)) === v));
  const repeats = useAi ? verified.filter((v) => v.status !== 'dropped').length - kept.length : 0;
  if (useAi) for (const v of kept) if (checkKey(v.check)) seen.add(checkKey(v.check));
  // Worked out once for the whole board: `once` remembers every key it passes, so running it inside each seat would
  // let the first seat use up every other seat's lines.
  const pool = useAi ? kept : verified.filter((v) => v.status !== 'dropped').filter(once);
  // When the AI gave a persona nothing that survived the checks, that persona keeps the page's own challenges.
  const own = useAi ? fixedChallenges(ctx).map((o) => verify(o, ctx, say())) : [];
  const shown: Verified[] = [];
  const aiNote = [
    dropped.length ? `${dropped.length} line${dropped.length === 1 ? ' was' : 's were'} dropped for quoting a number not in your plan.` : 'No lines were dropped.',
    repeats ? `${repeats} line${repeats === 1 ? '' : 's'} that repeated a number another seat had already checked ${repeats === 1 ? 'was' : 'were'} left out.` : '',
  ].filter(Boolean).join(' ');
  $('board').replaceChildren(
    h('p', { class: 'hint' }, useAi ? `Challenges from the AI board. ${aiNote}` : 'Challenges written from your numbers. Add an AI key above for sharper ones.'),
    h(
      'div',
      { class: 'personas' },
      PERSONAS.map((p) => {
        const fromAi = pool.filter((v) => v.persona === p.id);
        const mine = fromAi.length ? fromAi : own.filter((v) => v.persona === p.id && v.status !== 'dropped').filter(once);
        shown.push(...mine);
        return h(
          'section',
          { class: 'persona', 'aria-labelledby': `p-${p.id}` },
          h('div', { class: 'persona-head' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, BADGE[p.id]), h('div', {}, h('h2', { id: `p-${p.id}` }, p.name), h('p', { class: 'persona-cares' }, p.cares))),
          useAi && !fromAi.length && mine.length ? h('p', { class: 'hint' }, 'Nothing from the AI for this seat passed the checks, so these are written from your numbers.') : '',
          mine.length ? h('ul', { class: 'challenges' }, mine.map((v, i) => challengeItem(v, ctx, `${p.id}-${i}`))) : h('p', { class: 'hint' }, 'No challenges that could be checked.'),
        );
      }),
    ),
    dropped.length ? h('details', { class: 'dropped' }, h('summary', {}, `Lines we dropped (${dropped.length})`), h('ul', {}, dropped.map((d) => h('li', {}, `"${d.text}" ${d.why ?? ''}`)))) : '',
  );
  renderCfo(ctx, useAi ? state.ai : null, seen);
  // The example in the key above the board is a button this board really shows, so the two always agree.
  const labels = shown.filter((v) => v.fix).map((v) => v.fixLabel ?? '').filter(Boolean);
  const example = labels.find((l) => l.startsWith('Use your history:')) ?? labels[0];
  if (example) $('legend-fix').textContent = example;
}

const markAi = (o: Objection): Objection => ({ ...o, ai: true });

/** The label on a line: who wrote it, never a stamp on the whole sentence. */
export function tagFor(v: Verified): HTMLElement {
  const t = tagOf(v);
  return h('span', { class: `tag tag-${t.kind}` }, t.text);
}

/**
 * The words of a line. On a checked AI line only the checked number is marked, with a tick and "matches your
 * plan", so a true number never lends its tick to the words around it.
 */
export function lineBody(v: Verified, ctx: BoardContext): (string | HTMLElement)[] {
  const p = lineParts(v, ctx);
  if (!p.mark) return [p.before];
  return [p.before, h('mark', { class: 'num-ok' }, p.mark, h('span', { class: 'num-ok-tag' }, h('span', { 'aria-hidden': 'true' }, '✓'), ' matches your plan')), p.after];
}

function challengeItem(v: Verified, ctx: BoardContext, key: string, withReply = true): HTMLElement {
  const out = h('div', { class: 'fix-result', hidden: true, 'aria-live': 'polite' });
  const tools = h('div', { class: 'c-tools' });
  if (fixIsValid(ctx.plan, v.fix)) {
    tools.append(
      h(
        'button',
        {
          type: 'button',
          class: 'button secondary small',
          onclick: () => {
            const r = tryFix(ctx, v.fix!);
            out.hidden = false;
            const keep =
              v.fix!.kind === 'levers'
                ? h('button', { type: 'button', class: 'button link small', onclick: () => keepAsWhatIf(v) }, 'Add it to my what-ifs')
                : h('button', { type: 'button', class: 'button link small', onclick: () => keepFix(v) }, 'Keep this change in my plan');
            out.replaceChildren(
              h('span', {}, `${v.fixLabel ?? 'The fix'}. ${chanceShift(r.before, r.after, money).replace(/^\w/, (x) => x.toUpperCase())}.${/P50/.test(chanceShift(r.before, r.after, money)) ? '' : ` Middle result ${money(r.before.p50)} to ${money(r.after.p50)}.`} `),
              keep,
            );
          },
        },
        v.fixLabel ?? 'Try the fix',
      ),
    );
  }
  if (withReply) {
    const ta = h('textarea', { id: `r-${key}`, rows: 2, maxlength: 1500 });
    const answer = h('div', { class: 'reply-text', hidden: true, 'aria-live': 'polite' });
    const form = h(
      'details',
      { class: 'reply' },
      h('summary', { class: 'button link small' }, 'Answer back'),
      h(
        'div',
        { class: 'reply-form' },
        h('label', { for: `r-${key}` }, 'Your answer'),
        ta,
        h('div', {}, h('button', { type: 'button', class: 'button ghost small', onclick: () => void reply(v, ta.value, answer, ctx) }, 'Send')),
        answer,
      ),
    );
    tools.append(form);
  }
  return h(
    'li',
    { class: `challenge ${v.status}` },
    tagFor(v),
    h('p', { class: 'c-text' }, ...lineBody(v, ctx)),
    h('p', { class: 'c-evidence' }, v.status === 'checked' ? (v.evidence ?? '') : (v.why ?? '')),
    tools,
    out,
  );
}

async function reply(v: Verified, text: string, box: HTMLElement, ctx: BoardContext) {
  box.hidden = false;
  if (!text.trim()) {
    box.textContent = 'Write your answer first.';
    return;
  }
  if (!aiKey) {
    box.textContent = `${answerCheck(ctx, text)} Without an AI key nobody argues back, but you can test the challenge: ${v.fix ? 'press Try the fix to see what happens if it is right.' : 'change the number on the Channels step and see the odds move.'}`;
    return;
  }
  box.textContent = 'Asking…';
  try {
    const { aiReply } = await import('../../src/board/ai.js');
    const o = await aiReply(aiKey, $<HTMLSelectElement>('ai-model').value, ctx, v.persona as PersonaId, v.text, text);
    const r = verify(markAi(o), ctx, say());
    if (r.status === 'dropped') box.textContent = `The reply was dropped: ${r.why}`;
    else box.replaceChildren(tagFor(r), ' ', ...lineBody(r, ctx), r.evidence ? h('span', { class: 'c-evidence' }, ` ${r.evidence}`) : '');
  } catch (e) {
    box.textContent = friendlyAiError(e);
  }
}

function keepFix(v: Verified) {
  const f = v.fix!;
  const p = plan();
  if (f.kind === 'range') {
    const c = p.channels.find((x) => x.id === f.channel);
    if (c) c[f.input] = { ...f.to };
  } else if (f.kind === 'reps') p.team.reps = Math.round(f.reps);
  else if (f.kind === 'target') p.target = Math.round(f.target);
  state.ai = null;
  flow.changed();
  announce('Changed your plan. Running it again.');
  void flow.refresh();
}

function keepAsWhatIf(v: Verified) {
  if (v.fix?.kind !== 'levers') return;
  const sc = customScenario(v.fixLabel?.replace(/^Run it:\s*/i, '') || 'From the board', v.fix.levers);
  sc.id = `${sc.id}-${state.custom.length + 1}`;
  state.custom.push(sc);
  if (state.scenarios && state.base) state.scenarios = [...state.scenarios, ...runEach(plan(), [sc], state.base)];
  announce(`Added "${sc.label}" to your what-ifs. Pick it there to stack it with others.`);
}

function renderCfo(ctx: BoardContext, ai: State['ai'], shown = new Set<string>()) {
  const fixed = cfoRead(ctx);
  const v = (o: Objection) => verify(markAi(o), ctx, say());
  const keepGood = (xs: Verified[]) => xs.filter((x) => x.status !== 'dropped');
  const fixFirstAi = ai?.fixFirst ? v(ai.fixFirst) : null;
  const fixFirst = fixFirstAi && fixFirstAi.status !== 'dropped' ? fixFirstAi : fixed.fixFirst;
  // A line the board already showed, or the channel to fix first, is not listed again.
  const skip = new Set([...shown, ...(fixFirst ? [checkKey(fixFirst.check)] : [])]);
  const fresh = (xs: Verified[]) => xs.filter((x) => !checkKey(x.check) || !skip.has(checkKey(x.check)));
  // The labels are set after the filter, so the first line shown always says "Riskiest:".
  const risky = relabelRisky(fresh(ai?.risky.length ? keepGood(ai.risky.map(v)) : fixed.risky));
  const history = fresh(ai?.history.length ? keepGood(ai.history.map(v)) : fixed.history);
  const qsAi = ai?.questions.map((q) => ({ q: q.q, a: v(q.a) })).filter((q) => q.a.status !== 'dropped') ?? [];
  const qs = qsAi.length === 3 ? qsAi : fixed.questions;
  const list = (xs: Verified[], key: string) => h('ul', {}, xs.map((x, i) => challengeItem(x, ctx, `${key}-${i}`, false)));
  $('cfo').replaceChildren(
    h('h3', {}, 'The riskiest assumptions'),
    risky.length ? list(risky, 'risky') : h('p', { class: 'hint' }, ctx.swings.some((s) => Math.abs(s.swing) >= 1) ? 'The board challenges above already cover them.' : 'No single assumption moves the odds much.'),
    h('h3', {}, 'Your plan against your own history'),
    fixed.hasHistory ? (history.length ? list(history, 'hist') : h('p', { class: 'hint' }, fixed.history.length ? 'The gaps with your history are in the board challenges above.' : 'Your plan is close to your history everywhere we could check.')) : h('p', { class: 'hint' }, 'Add a CRM export on the Start step to compare your plan with what really happened.'),
    h('h3', {}, 'The channel to fix first'),
    fixFirst ? list([fixFirst], 'first') : h('p', { class: 'hint' }, 'Nothing stands out.'),
    h('h3', {}, 'Three questions the board will ask'),
    h(
      'ol',
      {},
      qs.map((q, i) => h('li', {}, h('p', { class: 'q' }, q.q), h('ul', {}, challengeItem(q.a, ctx, `q-${i}`, false)))),
    ),
  );
}

export async function runAi() {
  const key = $<HTMLInputElement>('ai-key').value.trim();
  const status = $('ai-status');
  if (!key) {
    status.textContent = 'Paste your Anthropic API key first.';
    $('ai-key').focus();
    return;
  }
  setAiKey(key);
  if ($<HTMLInputElement>('ai-remember').checked) store('key', key);
  let ctx = boardCtx();
  for (let i = 0; !ctx && i < 600; i++) {
    status.textContent = 'Your numbers are still being worked out. The board will start in a moment.';
    await new Promise((r) => setTimeout(r, 100));
    ctx = boardCtx();
  }
  if (!ctx) {
    status.textContent = 'Your numbers are not ready yet. Try again in a moment.';
    return;
  }
  const btn = $<HTMLButtonElement>('ai-run');
  btn.disabled = true;
  status.textContent = 'The board is reading your plan. This can take a minute.';
  try {
    const { aiBoard } = await import('../../src/board/ai.js');
    state.ai = await aiBoard(key, $<HTMLSelectElement>('ai-model').value, ctx);
    state.aiFor = state.resultsFor;
    status.textContent = 'Done. Every number the AI quoted was checked against your plan.';
    renderBoard();
  } catch (e) {
    status.textContent = friendlyAiError(e);
  } finally {
    btn.disabled = false;
  }
}
