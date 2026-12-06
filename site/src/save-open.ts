// Saving a plan to a file and opening one again.
import { customScenario } from '../../src/engine/scenarios.js';
import { readPlan } from '../../src/engine/plan.js';
import { type Levers, type Scenario } from '../../src/engine/types.js';
import { $, download } from './dom.js';
import { snapshot } from '../../src/engine/unsaved.js';
import { state, plan, announce } from './state.js';
import { go, setPlan } from './steps.js';

// ---------- Save and open ----------
export function savePlan() {
  const p = plan();
  const file = { app: 'FairPipeline', version: 1, plan: p, whatIfs: state.custom };
  const name = `${(p.name || 'plan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan'}.json`;
  download(name, JSON.stringify(file, null, 2), 'application/json');
  state.saved = snapshot(p, state.custom);
  announce(`Saved ${name} to your downloads.`);
}

export async function openPlan(input: HTMLInputElement, statusId: string) {
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  try {
    if (f.size > 2_000_000) throw new Error('That file is too big to be a plan.');
    const data = JSON.parse(await f.text()) as { plan?: unknown; whatIfs?: unknown };
    const p = readPlan(data.plan ?? data);
    setPlan(p);
    if (Array.isArray(data.whatIfs))
      state.custom = (data.whatIfs as Scenario[]).slice(0, 20).flatMap((w, i) => (w && typeof w.label === 'string' && w.levers && typeof w.levers === 'object' ? [{ ...customScenario(w.label.slice(0, 40), sanitizeLevers(w.levers)), id: `custom-open-${i}` }] : []));
    state.saved = snapshot(p, state.custom);
    announce(`Opened ${p.name}.`);
    void go(3);
  } catch (e) {
    $(statusId).textContent = (e as Error).message.startsWith('This file') || (e as Error).message.startsWith('That file') ? (e as Error).message : 'That file could not be read as a FairPipeline plan.';
  }
}

function sanitizeLevers(l: Levers): Levers {
  const out: Levers = {};
  const n = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : undefined);
  const set = <K extends keyof Levers>(k: K, v: Levers[K] | undefined) => v !== undefined && (out[k] = v);
  set('spendPct', n(l.spendPct, -1, 5));
  set('leadsPct', n(l.leadsPct, -1, 5));
  set('dealSizePct', n(l.dealSizePct, -1, 5));
  set('winRatePct', n(l.winRatePct, -1, 5));
  set('cycleDays', n(l.cycleDays, -365, 365));
  set('extraReps', n(l.extraReps, -100, 100));
  set('priceRise', n(l.priceRise, -0.9, 5));
  if (Array.isArray(l.pause)) out.pause = l.pause.slice(0, 5).filter((p) => p && typeof p.channel === 'string').map((p) => ({ channel: p.channel, fromMonth: n(p.fromMonth, 0, 36) ?? 0, months: n(p.months, 0, 36) ?? 0 }));
  if (Array.isArray(l.slower)) out.slower = l.slower.slice(0, 5).filter((p) => p && typeof p.channel === 'string').map((p) => ({ channel: p.channel, days: n(p.days, -365, 365) ?? 0 }));
  return out;
}
