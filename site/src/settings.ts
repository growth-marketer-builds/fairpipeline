// Reading the settings form into the plan.
import { type PersonaId } from '../../src/board/evidence.js';
import { $, store, stored } from './dom.js';

// ---------- Reading settings ----------
export function settings() {
  const root = document.documentElement;
  // Dark follows the device's setting until the visitor picks one here.
  const deviceDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  const DEFAULTS = { big: false, dark: deviceDark, dys: false, calm: false };
  const apply = () => {
    const s = stored('reading', DEFAULTS);
    root.classList.toggle('easy-read', s.big);
    root.classList.toggle('dark', s.dark);
    root.classList.toggle('dys', s.dys);
    root.classList.toggle('calm', s.calm);
    $('comfort').setAttribute('aria-pressed', String(s.big));
    $<HTMLInputElement>('theme').checked = s.dark;
    $<HTMLInputElement>('dys-font').checked = s.dys;
    $<HTMLInputElement>('calm').checked = s.calm;
  };
  const set = (k: 'big' | 'dark' | 'dys' | 'calm', v: boolean) => {
    store('reading', { ...stored('reading', DEFAULTS), [k]: v });
    apply();
  };
  $('comfort').addEventListener('click', () => set('big', $('comfort').getAttribute('aria-pressed') !== 'true'));
  $('theme').addEventListener('change', (e) => set('dark', (e.target as HTMLInputElement).checked));
  $('dys-font').addEventListener('change', (e) => set('dys', (e.target as HTMLInputElement).checked));
  $('calm').addEventListener('change', (e) => set('calm', (e.target as HTMLInputElement).checked));
  apply();
  // The board page always prints on white, whatever the screen setting.
  // Larger text is a screen setting: the page has its own print size, so it still fits on one page.
  window.addEventListener('beforeprint', () => {
    root.classList.remove('dark');
    root.classList.remove('easy-read');
  });
  window.addEventListener('afterprint', apply);
  // The panel closes with Escape or a click elsewhere, and focus goes back to its button.
  const reading = $<HTMLDetailsElement>('reading');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && reading.open) {
      reading.open = false;
      reading.querySelector('summary')!.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (reading.open && !reading.contains(e.target as Node)) reading.open = false;
  });
}

export const BADGE: Record<PersonaId, string> = { cfo: 'CFO', ceo: 'CEO', sales: 'HS', investor: 'INV', buyer: 'BUY' };
