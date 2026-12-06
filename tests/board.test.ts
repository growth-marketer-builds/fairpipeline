// The board room: the number check on AI lines (with a stand-in AI reply), the evidence check on every
// challenge, "try the fix", and the fixed challenges used when there is no key.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { checkLine, quotedNumbers, type Fact } from '../src/board/numbers.js';
import { facts, factSheet, type BoardContext } from '../src/board/context.js';
import { applyFix, checkedAt, fixIsValid, tryFix, verify, type Objection } from '../src/board/evidence.js';
import { answerCheck, cfoRead, fixedChallenges, historyGaps, onOwnHistory, relabelRisky, sayFor } from '../src/board/fixed.js';
import { aiBoard, aiReply, BOARD_SCHEMA, boardPrompt, parseBoard, parseReply, toObjection } from '../src/board/ai.js';
import { guessColumns, readDeals, summarise, defaultTargets } from '../src/csv/history.js';
import { parseCsv } from '../src/csv/read.js';
import { orrinvaleDealsCsv } from '../src/samples/deals.js';
import { ORRINVALE_PLAN } from '../src/samples/orrinvale.js';
import { simulate } from '../src/engine/simulate.js';
import { PRESETS, runEach } from '../src/engine/scenarios.js';
import { sensitivity } from '../src/engine/sensitivity.js';
import { money } from '../src/engine/format.js';

let ctx: BoardContext;
let bare: BoardContext;
beforeAll(() => {
  const plan = ORRINVALE_PLAN;
  const base = simulate(plan, {}, { trials: 2000 });
  const scenarios = runEach(plan, PRESETS, base);
  const swings = sensitivity(plan, base, 600);
  const rows = parseCsv(orrinvaleDealsCsv());
  const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
  const t = defaultTargets(plan, hs);
  const history = Object.fromEntries(hs.filter((h) => plan.channels.some((c) => c.id === t[h.source])).map((h) => [t[h.source]!, h]));
  ctx = { plan, base, scenarios, swings, history };
  bare = { ...ctx, history: {} };
});
const say = () => sayFor(ORRINVALE_PLAN);

describe('reading numbers out of a line', () => {
  it('finds money, shares, points, days, months and plain counts', () => {
    const q = quotedNumbers('Odds go from 72% to 41%, down 31 points; P10 is $6.7M, $500K short, deals take 95 days, ramp 3 months, 9 reps, 1,250 leads.');
    expect(q.map((x) => [x.value, x.unit])).toEqual([
      [72, 'pct'],
      [41, 'pct'],
      [31, 'points'],
      [6700000, 'money'],
      [500000, 'money'],
      [95, 'days'],
      [3, 'months'],
      [9, 'plain'],
      [1250, 'plain'],
    ]);
  });

  it('ignores names like P10, Q3 and FY27, and years', () => {
    expect(quotedNumbers('P10, P50 and P90 for Q3 of FY27 in 2027')).toEqual([]);
  });

  it('reads small numbers in words', () => {
    expect(quotedNumbers('two reps and thirty days').map((x) => [x.value, x.unit])).toEqual([
      [2, 'plain'],
      [30, 'days'],
    ]);
  });

  it('reads "million" and "thousand" as money', () => {
    expect(quotedNumbers('a 7.2 million target and 450 thousand of spend').map((x) => x.value)).toEqual([7200000, 450000]);
  });

  it('reads fifths, tenths, dozens, multiples and amounts in words', () => {
    const read = (t: string) => quotedNumbers(t).map((x) => [x.value, x.unit]);
    expect(read('a fifth of the leads')).toEqual([[20, 'pct']]);
    expect(read('cut spend by a tenth')).toEqual([[10, 'pct']]);
    expect(read('a dozen reps')).toEqual([[12, 'plain']]);
    expect(read('2x the leads and three times the spend')).toEqual([[2, 'times'], [3, 'times']]);
    expect(read('two million of bookings')).toEqual([[2000000, 'money']]);
    // A multiple matches a ratio, or a rise of (n - 1) x 100%.
    expect(checkLine('2x the leads', [{ value: 100, unit: 'pct', label: 'rise' }]).ok).toBe(true);
    expect(checkLine('2x the leads', [{ value: 2, unit: 'count', label: 'ratio' }]).ok).toBe(true);
    expect(checkLine('a dozen reps', [{ value: 9, unit: 'count', label: 'sales reps' }]).ok).toBe(false);
    expect(checkLine('two million of bookings', [{ value: 7200000, unit: 'money', label: 'your target' }]).ok).toBe(false);
  });
});

describe('the number check', () => {
  const F: Fact[] = [
    { value: 6677447, unit: 'money', label: 'P10' },
    { value: 7200000, unit: 'money', label: 'target' },
    { value: 60.3, unit: 'pct', label: 'chance' },
    { value: 95, unit: 'days', label: 'days' },
    { value: 9, unit: 'count', label: 'reps' },
  ];

  it('passes numbers that are in the plan, rounded the way they are written', () => {
    expect(checkLine('P10 is $6.7M against $7.2M; 60% chance; 95 days; 9 reps.', F).ok).toBe(true);
    expect(checkLine('P10 is $6,677,447.', F).ok).toBe(true);
    expect(checkLine('About $6.68 million.', F).ok).toBe(true);
  });

  it('drops numbers that are not', () => {
    expect(checkLine('P10 is $6.2M.', F)).toMatchObject({ ok: false, unknown: ['$6.2M'] });
    expect(checkLine('A 64% chance.', F).ok).toBe(false);
    expect(checkLine('Deals take 120 days.', F).ok).toBe(false);
    expect(checkLine('Hire 7 reps.', F).ok).toBe(false);
    // "$7M" is $7.2M rounded too far: more than 2.5% off.
    expect(checkLine('A $7M target.', F).ok).toBe(false);
  });

  it('allows one, two or three as plain counts, and lines with no numbers', () => {
    expect(checkLine('Name three risks and two fixes.', F).ok).toBe(true);
    expect(checkLine('Is this realistic?', F)).toMatchObject({ ok: true, numbers: 0 });
  });

  it('does not let a share stand in for money or days', () => {
    expect(checkLine('$95', F).ok).toBe(false);
    expect(checkLine('9%', F).ok).toBe(false);
  });
});

describe('fixed challenges (no key)', () => {
  it('every persona gets two or three, and every one passes the number check and is checked', () => {
    const list = fixedChallenges(ctx);
    for (const p of ['cfo', 'ceo', 'sales', 'investor', 'buyer'] as const) {
      const mine = list.filter((o) => o.persona === p);
      expect(mine.length, p).toBeGreaterThanOrEqual(2);
      expect(mine.length, p).toBeLessThanOrEqual(3);
    }
    for (const o of list) {
      const v = verify(o, ctx, say());
      expect(v.status, `${o.text} / ${v.why}`).toBe('checked');
      expect(v.evidence).toMatch(/^Checked/);
      expect(o.fix, o.text).toBeDefined();
      expect(fixIsValid(ctx.plan, o.fix)).toBe(true);
      expect(o.text).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it('read right and stay checked when the target is out of reach or easy', () => {
    for (const mult of [0.2, 6]) {
      const plan = { ...ORRINVALE_PLAN, target: ORRINVALE_PLAN.target * mult };
      const base = simulate(plan, {}, { trials: 1500 });
      const c: BoardContext = { plan, base, scenarios: runEach(plan, PRESETS, base), swings: sensitivity(plan, base, 400), history: {} };
      const ceo = fixedChallenges(c).filter((o) => o.persona === 'ceo');
      expect(ceo[0]!.text).toMatch(mult < 1 ? /too low/ : /^No possible year hits/);
      for (const o of fixedChallenges(c)) {
        const v = verify(o, c, sayFor(plan));
        expect(v.status, `${o.text} / ${v.why}`).toBe('checked');
      }
    }
  });

  it('the buyer line follows the price loss on the plan', () => {
    const plan = { ...ORRINVALE_PLAN, priceLoss: { low: 0.2, likely: 0.4, high: 0.6 } };
    const base = simulate(plan, {}, { trials: 1500 });
    const c: BoardContext = { plan, base, scenarios: runEach(plan, PRESETS, base), swings: [], history: {} };
    const buyer = fixedChallenges(c).find((o) => o.persona === 'buyer' && /price/.test(o.text))!;
    expect(buyer.text).toMatch(/4% fewer of us signing/);
    expect(buyer.text).toMatch(/test it at 6% fewer/);
    expect(verify(buyer, c, sayFor(plan)).status).toBe('checked');
  });

  it('still work with no history file', () => {
    const list = fixedChallenges(bare);
    expect(list.length).toBeGreaterThanOrEqual(10);
    for (const o of list) expect(verify(o, bare, say()).status).toBe('checked');
  });

  it('find where the plan is more hopeful than the file, biggest first', () => {
    const g = historyGaps(ctx);
    // The example file was made with fewer Events wins and slower Partners deals than the plan.
    expect(g.some((x) => x.name === 'Events' && x.input === 'oppToWin')).toBe(true);
    expect(g.some((x) => x.name === 'Partners' && x.input === 'daysToClose')).toBe(true);
    for (let i = 1; i < g.length; i++) expect(g[i - 1]!.hope).toBeGreaterThanOrEqual(g[i]!.hope);
    expect(historyGaps(bare)).toEqual([]);
  });
});

describe('the sceptical CFO read', () => {
  it('has three risky assumptions, history lines, a channel to fix first and three questions, all checked', () => {
    const r = cfoRead(ctx);
    expect(r.risky).toHaveLength(3);
    expect(r.history.length).toBeGreaterThanOrEqual(1);
    expect(r.hasHistory).toBe(true);
    expect(r.fixFirst?.status).toBe('checked');
    expect(r.questions).toHaveLength(3);
    for (const v of [...r.risky, ...r.history, r.fixFirst!, ...r.questions.map((q) => q.a)]) expect(v.status, `${v.text} / ${v.why}`).toBe('checked');
  });

  it('starts with "Riskiest:" even when the first risky line was already shown and left out', () => {
    const r = cfoRead(ctx);
    expect(r.risky[0]!.text.startsWith('Riskiest: ')).toBe(true);
    const rest = relabelRisky(r.risky.slice(1));
    expect(rest[0]!.text.startsWith('Riskiest: ')).toBe(true);
    for (const v of rest.slice(1)) expect(v.text.startsWith('Also risky: ')).toBe(true);
    expect(rest[0]!.text.replace(/^Riskiest: /, '')).toBe(r.risky[1]!.text.replace(/^Also risky: /, ''));
    expect(relabelRisky([{ text: 'No lead here.' }])[0]!.text).toBe('No lead here.');
  });

  it('says there is no history when there is none', () => {
    const r = cfoRead(bare);
    expect(r.hasHistory).toBe(false);
    expect(r.history).toEqual([]);
    expect(r.questions).toHaveLength(3);
  });
});

describe('the evidence check', () => {
  const o = (check: Objection['check'], text = 'A challenge.'): Objection => ({ persona: 'cfo', text, check });

  it('checks a plan input, and calls a wrong one an opinion', () => {
    const line = 'A 28% win rate in Events is hopeful.';
    expect(verify(o({ type: 'input', channel: 'events', input: 'oppToWin', value: 28 }, line), ctx, say()).status).toBe('checked');
    expect(verify(o({ type: 'input', channel: 'events', input: 'oppToWin', value: 40 }, line), ctx, say()).status).toBe('opinion');
    expect(verify(o({ type: 'input', channel: 'nowhere', input: 'oppToWin', value: 28 }, line), ctx, say()).status).toBe('opinion');
  });

  it('checks history against the file, and is an opinion with no file', () => {
    const h = ctx.history['events']!;
    const won = Math.round(h.winRate! * 100);
    const v = verify(o({ type: 'history', channel: 'events', input: 'oppToWin', value: won }, `Your file shows a ${won}% win rate in Events.`), ctx, say());
    expect(v.status).toBe('checked');
    expect(v.evidence).toContain(`${h.won + h.lost} closed`);
    expect(verify(o({ type: 'history', channel: 'events', input: 'oppToWin', value: 50 }), ctx, say()).status).toBe('opinion');
    expect(verify(o({ type: 'history', channel: 'events', input: 'oppToWin', value: 19 }), bare, say()).why).toMatch(/no history/);
  });

  it('reruns a what-if to check the odds it quotes', () => {
    const s = ctx.scenarios.find((x) => x.scenario.id === 'longer-cycle')!;
    const after = Math.round(s.result.pHit * 100);
    expect(verify(o({ type: 'scenario', scenario: 'longer-cycle', value: after }, `With longer cycles the chance falls to ${after}%.`), ctx, say()).status).toBe('checked');
    expect(verify(o({ type: 'scenario', scenario: 'longer-cycle', value: Math.round(s.result.pHit * 100) + 9 }), ctx, say()).status).toBe('opinion');
    expect(verify(o({ type: 'scenario', scenario: 'made-up', value: 10 }), ctx, say()).status).toBe('opinion');
  });

  it('never vouches for a true number borrowed for a different claim', () => {
    const chance = Math.round(ctx.base.pHit * 100);
    const paid = ctx.plan.channels.find((c) => c.on && c.id !== 'events')!;
    // The chance of hitting the target, quoted as a win rate.
    const borrowed = verify(o({ type: 'result', metric: 'pHit', value: chance }, `Your ${paid.name} win rate is ${chance}%, which no software company has ever achieved.`), ctx, say());
    expect(borrowed.status).not.toBe('checked');
    // A number about something outside the plan.
    expect(verify(o({ type: 'none' }, `Competitors grow ${chance}% a year.`), ctx, say()).status).toBe('dropped');
    // Numbers in words are read too.
    expect(verify(o({ type: 'none' }, 'Sixty-three percent of buyers will walk.'), ctx, say()).status).toBe('dropped');
    expect(verify(o({ type: 'none' }, 'Double the events budget and see.'), ctx, say()).status).toBe('dropped');
    // The check passes, but the line names a different channel.
    expect(verify(o({ type: 'input', channel: 'events', input: 'oppToWin', value: 28 }, `A 28% win rate in ${paid.name} is hopeful.`), ctx, say()).status).not.toBe('checked');
  });

  it('checks results and drivers', () => {
    expect(verify(o({ type: 'result', metric: 'p10', value: ctx.base.p10 }, `In a bad year (P10) you bring in ${say().money(ctx.base.p10)}.`), ctx, say()).status).toBe('checked');
    expect(verify(o({ type: 'result', metric: 'pHit', value: 99 }), ctx, say()).status).toBe('opinion');
    const top = ctx.swings[0]!;
    expect(verify(o({ type: 'driver', channel: top.channel, input: top.input }, `${top.label} carries this plan.`), ctx, say()).status).toBe('checked');
    const low = ctx.swings[ctx.swings.length - 1]!;
    expect(verify(o({ type: 'driver', channel: low.channel, input: low.input }), ctx, say()).status).toBe('opinion');
  });

  it('does not badge a number the line denies, bounds or gives as a change', () => {
    const chance = Math.round(ctx.base.pHit * 100);
    const check = { type: 'result' as const, metric: 'pHit' as const, value: chance };
    expect(verify(o(check, `The chance of hitting the target is ${chance}%.`), ctx, say()).status).toBe('checked');
    for (const line of [
      `The chance of hitting the target is nowhere near ${chance}%.`,
      `The chance of hitting the target is not ${chance}%.`,
      `The chance of hitting the target is more than ${chance}%.`,
      `The chance of hitting the target falls by ${chance}%.`,
      `The chance of hitting the target is ${chance}% per quarter.`,
    ]) {
      const v = verify(o(check, line), ctx, say());
      expect(v.status, line).toBe('opinion');
    }
    // The page's own lines keep their label.
    expect(verify(o(check, `${chance}% of runs reach ${say().money(ctx.plan.target)}, so the chance is fair.`), ctx, say()).status).toBe('checked');
  });

  it('vouches for the number, not the words around it', () => {
    const chance = Math.round(ctx.base.pHit * 100);
    const check = { type: 'result' as const, metric: 'pHit' as const, value: chance };
    // A wrong sentence around the right number keeps the tick, and the tick sits on the number alone.
    const line = `The chance of hitting the target is ${chance}%, so the plan cannot miss.`;
    const v = verify(o(check, line), ctx, say());
    expect(v.status).toBe('checked');
    expect(v.evidence).toContain(`chance of hitting the target is ${chance}%`);
    const at = checkedAt(line, check, ctx)!;
    expect(line.slice(at.start, at.end)).toBe(`${chance}%`);
    // Words in the number's own clause that make it another figure take the tick away: a chance of missing is not one of hitting.
    expect(verify(o(check, `The chance of missing the target is ${chance}%.`), ctx, say()).status).toBe('opinion');
  });

  it('does not badge a line with an unsourced count of customers or one of these vague amounts', () => {
    const chance = Math.round(ctx.base.pHit * 100);
    const check = { type: 'result' as const, metric: 'pHit' as const, value: chance };
    for (const line of [
      `You lost 3 of your top 3 customers last year, and the chance is ${chance}%.`,
      `Two big accounts could walk, and the chance is ${chance}%.`,
      `Hundreds of firms miss, and thousands of deals slip; the chance is ${chance}%.`,
      `Most plans like this slip, and the chance is ${chance}%.`,
    ]) {
      const v = verify(o(check, line), ctx, say());
      expect(v.status, line).toBe('opinion');
    }
    // Small counts of plain things still need no source.
    expect(verify(o(check, `Across three channels and two reps, the chance is ${chance}%.`), ctx, say()).status).toBe('checked');
  });

  it('greys out a challenge with nothing to check, and drops one quoting a number not in the plan', () => {
    expect(verify(o({ type: 'none' }, 'Feels optimistic.'), ctx, say()).status).toBe('opinion');
    const d = verify(o({ type: 'result', metric: 'p10', value: ctx.base.p10 }, 'Your P10 is $123K.'), ctx, say());
    expect(d.status).toBe('dropped');
    expect(d.why).toContain('$123K');
  });
});

describe('try the fix', () => {
  it('changes only the assumption it targets, and reruns with the same random runs', () => {
    const fix = { kind: 'range' as const, channel: 'events', input: 'oppToWin' as const, to: { low: 0.15, likely: 0.19, high: 0.23 } };
    const { plan } = applyFix(ctx.plan, fix);
    expect(plan.channels.find((c) => c.id === 'events')!.oppToWin).toEqual(fix.to);
    expect(ctx.plan.channels.find((c) => c.id === 'events')!.oppToWin.likely).toBe(0.28);
    const r = tryFix(ctx, fix);
    expect(r.before).toBe(ctx.base);
    expect(r.after.pHit).toBeLessThan(r.before.pHit);
    expect(r.after.trials).toBe(ctx.base.trials);
    // The same fix twice gives the same answer.
    expect(tryFix(ctx, fix).after.pHit).toBe(r.after.pHit);
  });

  it('handles reps, target and what-if fixes, and keeps rates within 0 and 1', () => {
    expect(tryFix(ctx, { kind: 'reps', reps: 7 }).after.pHit).toBeLessThan(ctx.base.pHit);
    expect(tryFix(ctx, { kind: 'target', target: ctx.base.p10 }).after.pHit).toBeGreaterThan(0.85);
    expect(tryFix(ctx, { kind: 'levers', levers: { cycleDays: 30 } }).after.pHit).toBeLessThan(ctx.base.pHit);
    const { plan } = applyFix(ctx.plan, { kind: 'range', channel: 'events', input: 'oppToWin', to: { low: 0.5, likely: 2, high: -1 } });
    expect(plan.channels.find((c) => c.id === 'events')!.oppToWin).toEqual({ low: 0, likely: 0.5, high: 1 });
  });

  it('refuses fixes that point at nothing', () => {
    expect(fixIsValid(ctx.plan, { kind: 'range', channel: 'nowhere', input: 'leads', to: { low: 1, likely: 2, high: 3 } })).toBe(false);
    expect(fixIsValid(ctx.plan, { kind: 'reps', reps: -2 })).toBe(false);
    expect(fixIsValid(ctx.plan, { kind: 'target', target: 0 })).toBe(false);
    expect(fixIsValid(ctx.plan, undefined)).toBe(false);
  });
});

/** A stand-in AI reply: some lines good, one quoting a made-up number, one with no check, one broken. */
function standIn(c: BoardContext): string {
  const ev = c.history['events']!;
  const item = (o: Record<string, unknown>) => ({
    persona: 'cfo', text: '', check_type: 'none', channel: '', input: '', scenario: '', metric: '', value: 0,
    fix_kind: 'none', fix_low: 0, fix_likely: 0, fix_high: 0, fix_reps: 0, fix_target: 0, fix_scenario: '', fix_label: '', ...o,
  });
  const pHit = Math.round(c.base.pHit * 100);
  const longer = Math.round(c.scenarios.find((s) => s.scenario.id === 'longer-cycle')!.result.pHit * 100);
  return JSON.stringify({
    challenges: [
      item({ persona: 'cfo', text: `Events wins ${Math.round(ev.winRate! * 100)}% in your file, not 28%.`, check_type: 'history', channel: 'events', input: 'oppToWin', value: Math.round(ev.winRate! * 100), fix_kind: 'range', fix_low: 15, fix_likely: 19, fix_high: 23, fix_label: 'Use your history' }),
      item({ persona: 'sales', text: `With deals 30 days longer, the chance falls to ${longer}%.`, check_type: 'scenario', scenario: 'longer-cycle', value: longer, fix_kind: 'scenario', fix_scenario: 'longer-cycle', fix_label: 'Run it' }),
      item({ persona: 'investor', text: 'Your P10 is $3.1M, far below target.', check_type: 'result', metric: 'p10', value: 3100000 }),
      item({ persona: 'ceo', text: 'This feels optimistic for a slow market.', check_type: 'none' }),
      item({ persona: 'buyer', text: `I doubt a ${pHit}% chance survives a price rise.`, check_type: 'result', metric: 'pHit', value: pHit }),
      { text: 42 },
    ],
    cfo_risky: [item({ text: 'Deal size in Events matters most.', check_type: 'driver', channel: c.swings[0]!.channel, input: c.swings[0]!.input })],
    cfo_history: [],
    cfo_fix_first: item({ text: 'Fix Events first.', check_type: 'driver', channel: c.swings[0]!.channel, input: c.swings[0]!.input }),
    cfo_questions: [{ q: 'How likely?', a: item({ text: `${pHit}% of runs hit the target.`, check_type: 'result', metric: 'pHit', value: pHit }) }],
  });
}

describe('AI lines from a stand-in reply', () => {
  it('reads the reply, keeps checked lines, greys opinions and drops made-up numbers', () => {
    const r = parseBoard(`Here you go:\n\`\`\`json\n${standIn(ctx)}\n\`\`\``);
    expect(r.challenges).toHaveLength(5);
    const v = r.challenges.map((o) => verify(o, ctx, say()));
    expect(v.map((x) => x.status)).toEqual(['checked', 'checked', 'dropped', 'opinion', 'checked']);
    expect(v[2]!.why).toContain('$3.1M');
    // Rates in fixes come back as shares.
    expect(r.challenges[0]!.fix).toEqual({ kind: 'range', channel: 'events', input: 'oppToWin', to: { low: 0.15, likely: 0.19, high: 0.23 } });
    expect(r.challenges[1]!.fix).toEqual({ kind: 'levers', levers: { cycleDays: 30 } });
    expect(r.risky).toHaveLength(1);
    expect(r.fixFirst?.text).toBe('Fix Events first.');
    expect(r.questions).toHaveLength(1);
  });

  it('refuses a reply it cannot read, or one with no challenges', () => {
    expect(() => parseBoard('no json here')).toThrow(/could not be read/);
    expect(() => parseBoard('{"challenges": []}')).toThrow(/could not be read/);
  });

  it('never trusts odd fields', () => {
    expect(toObjection({ text: 'x', persona: 'king', check_type: 'input', channel: 'events', input: 'oppToWin', value: 'lots' })).toEqual({ persona: 'cfo', text: 'x', check: { type: 'none' } });
    expect(toObjection({ text: '' })).toBeNull();
    expect(toObjection({ text: 'y', fix_kind: 'scenario', fix_scenario: 'made-up' })!.fix).toBeUndefined();
    // An input or result the plan does not have is no check at all, and the line never throws.
    for (const raw of [
      { text: 'Paid search spend is $10,000 a month.', check_type: 'input', channel: 'paid', input: 'spend', value: 10000 },
      { text: 'Paid search wins 22%.', check_type: 'driver', channel: 'paid', input: 'winRate' },
      { text: 'Revenue is $8.2M.', check_type: 'result', metric: 'revenue', value: 8.2e6 },
      { text: 'The odds are 75%.', check_type: 'result', metric: 'constructor', value: 75 },
    ]) {
      const o = toObjection(raw)!;
      expect(o.check).toEqual({ type: 'none' });
      expect(() => verify(o, ctx, say())).not.toThrow();
    }
  });

  it('reads a reply to an answer back', () => {
    const o = parseReply(JSON.stringify({ text: 'Fair, but the 28% win rate in Events still needs proof.', check_type: 'input', channel: 'events', input: 'oppToWin', value: 28 }), 'ceo');
    expect(o.persona).toBe('ceo');
    expect(verify(o, ctx, say()).status).toBe('checked');
  });

  it('gives the AI every number it may quote, and the ids to point at', () => {
    const sheet = factSheet(ctx, (v) => money(v));
    for (const id of ['paid', 'events', 'partners', 'outbound', 'content', 'longer-cycle', 'best-dries-up']) expect(sheet).toContain(id);
    expect(sheet).toContain("visitor's own CRM history");
    const { system, user } = boardPrompt(ctx);
    expect(system).toMatch(/never flattering/);
    expect(user).toContain('two or three per persona');
    // Every number in the fact sheet passes the number check.
    expect(checkLine(sheet.replace(/\b(?:c\d+|20\d\d-\d\d)\b/g, ''), facts(ctx)).unknown).toEqual([]);
  });
});

describe('the call to Anthropic', () => {
  it('goes from the browser with the visitor key, the chosen model and a JSON schema', async () => {
    const calls: Record<string, unknown>[] = [];
    let options: Record<string, unknown> = {};
    vi.doMock('@anthropic-ai/sdk', () => ({
      default: class {
        constructor(o: Record<string, unknown>) {
          options = o;
        }
        messages = { create: async (p: Record<string, unknown>) => (calls.push(p), { stop_reason: 'end_turn', content: [{ type: 'text', text: standIn(ctx) }] }) };
        beta = { messages: { create: async (p: Record<string, unknown>) => (calls.push(p), { stop_reason: 'end_turn', content: [{ type: 'text', text: standIn(ctx) }] }) } };
      },
    }));
    const r = await aiBoard('  sk-test  ', 'claude-opus-5-5', ctx);
    expect(r.challenges.length).toBe(5);
    expect(options.apiKey).toBe('sk-test');
    expect(calls[0]!.model).toBe('claude-opus-5-5');
    expect(calls[0]!.output_config).toEqual({ effort: 'medium', format: { type: 'json_schema', schema: BOARD_SCHEMA } });
    expect(calls[0]!.fallbacks).toBe('default');
    await aiReply('sk-test', 'claude-haiku-5-5', ctx, 'buyer', 'A challenge', 'An answer').catch(() => null);
    expect(calls[1]!.model).toBe('claude-haiku-5-5');
    expect(calls[1]!.fallbacks).toBeUndefined();
    vi.doUnmock('@anthropic-ai/sdk');
  });

  it('turns a refusal or a cut-off into a plain message', async () => {
    vi.doMock('@anthropic-ai/sdk', () => ({
      default: class {
        messages = { create: async () => ({ stop_reason: 'max_tokens', content: [] }) };
        beta = { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } };
      },
    }));
    await expect(aiBoard('k', 'claude-opus-5-5', ctx)).rejects.toThrow(/declined/);
    await expect(aiBoard('k', 'claude-haiku-5-5', ctx)).rejects.toThrow(/cut off/);
    vi.doUnmock('@anthropic-ai/sdk');
  });
});

describe('third review: the board reads history fairly', () => {
  it('reads the example file back close to the rates it was made from', async () => {
    const { ORRINVALE_HISTORY } = await import('../src/samples/orrinvale.js');
    const rows = parseCsv(orrinvaleDealsCsv());
    const hs = summarise(readDeals(rows, guessColumns(rows[0]!)).deals);
    for (const c of ORRINVALE_HISTORY.channels) {
      const h = hs.find((x) => x.source === c.source)!;
      expect(Math.abs(h.winRate! - c.winRate)).toBeLessThan(0.03);
    }
  });

  it('reads win rates back without a lean across many made-up files', () => {
    const sums = new Map<string, number[]>();
    for (let seed = 300; seed < 330; seed++) {
      const rows = parseCsv(orrinvaleDealsCsv(seed));
      for (const h of summarise(readDeals(rows, guessColumns(rows[0]!)).deals)) sums.set(h.source, [...(sums.get(h.source) ?? []), h.winRate ?? 0]);
    }
    const partners = sums.get('Partner referral')!;
    expect(partners.reduce((a, b) => a + b, 0) / partners.length).toBeGreaterThan(0.28);
  });
});

describe('third review: board lines that earn their place', () => {
  it('only calls a win rate or deal size a gap when the plan sits above the file’s band', () => {
    for (const g of historyGaps(ctx)) {
      const h = ctx.history[g.channel]!;
      if (g.input === 'oppToWin') expect(g.plan).toBeGreaterThan(h.win!.high);
      if (g.input === 'dealSize') expect(g.plan).toBeGreaterThan(h.deal!.high);
    }
  });

  it('runs the plan on the visitor’s own history, and shows nothing without a file', () => {
    const own = onOwnHistory(ctx);
    expect(own).not.toBeNull();
    expect(own!.changed).toBe(historyGaps(ctx).length);
    expect(own!.result.pHit).toBeLessThan(ctx.base.pHit);
    expect(onOwnHistory(bare)).toBeNull();
  });

  it('offers fewer reps, not two more, when the team is not what limits the plan', () => {
    const roomy = { ...ORRINVALE_PLAN, team: { ...ORRINVALE_PLAN.team, reps: 30 } };
    const base = simulate(roomy, {}, { trials: 800 });
    const c = { ...bare, plan: roomy, base, scenarios: runEach(roomy, PRESETS, base) };
    const line = fixedChallenges(c).find((o) => o.persona === 'sales' && o.check.type === 'result')!;
    expect(line.text).toMatch(/not what limits it/);
    expect(line.fixLabel).toMatch(/fewer/);
  });

  it('never writes "100% to 100%" or "0% to 0%", and drops what-ifs too small to raise', () => {
    for (const target of [1, 1e9]) {
      const plan = { ...ORRINVALE_PLAN, target };
      const base = simulate(plan, {}, { trials: 800 });
      const c = { ...bare, plan, base, scenarios: runEach(plan, PRESETS, base), swings: sensitivity(plan, base, 300) };
      const lines = fixedChallenges(c).map((o) => verify(o, c, sayFor(plan)));
      const read = cfoRead(c);
      const all = [...lines.flatMap((v) => [v.text, v.evidence ?? '']), ...read.questions.map((q) => q.a.text)].join('\n');
      expect(all).not.toMatch(/\b(\d+)% to \1%/);
      for (const v of lines.filter((x) => x.check.type === 'scenario')) expect(v.status, v.text).toBe('checked');
    }
  });

  // At a 0% or 100% chance two more reps cannot move the odds, so the middle (P50) decides whether they help.
  for (const [name, target] of [['0%', 1e9], ['100%', 1]] as const) {
    it(`offers two more reps on a stretched team when the chance is ${name}`, () => {
      const tight = { ...ORRINVALE_PLAN, target, team: { ...ORRINVALE_PLAN.team, reps: 6 } };
      const base = simulate(tight, {}, { trials: 800 });
      expect(Math.round(base.pHit * 100)).toBe(name === '0%' ? 0 : 100);
      const scenarios = runEach(tight, PRESETS, base);
      const reps = scenarios.find((x) => x.scenario.id === 'two-reps')!;
      expect(reps.deltaPoints).toBe(0);
      expect(reps.result.p50 / base.p50).toBeGreaterThan(1.02);
      const line = fixedChallenges({ ...bare, plan: tight, base, scenarios }).find((o) => o.persona === 'sales' && o.check.type === 'result')!;
      expect(line.text).toMatch(/Deals we cannot work are deals we lose/);
      expect(line.fixLabel).toBe('Try two more reps');
    });
  }
});

describe('answering back without a key', () => {
  it('checks the numbers in your answer against the plan', () => {
    const p50 = money(ctx.base.p50);
    expect(answerCheck(ctx, `The middle (P50) is ${p50}, so we are fine.`)).toMatch(new RegExp(`^${p50.replace('$', '\\$')} \\(P50 result\\) matches your plan\\.$`));
    expect(answerCheck(ctx, 'Our win rate in Events will be 61% next year.')).toMatch(/61% is not a number in your plan/);
    expect(answerCheck(ctx, 'We have a plan for this.')).toMatch(/quotes no numbers/);
  });
});
