// Whether the visitor would lose work by leaving the page: only when the plan differs from the last saved or
// opened one. The page shows the browser's own "leave this page?" question in that case and never otherwise.
import type { Plan, Scenario } from './types.js';

/** The plan and the visitor's own what-ifs as one string, to compare with the last saved copy. */
export const snapshot = (plan: Plan | null, whatIfs: Scenario[]): string | null => (plan ? JSON.stringify({ plan, whatIfs }) : null);

/** True when there is a plan and it is not the saved one. `saved` is null when nothing has been saved or opened. */
export const hasUnsavedChanges = (current: string | null, saved: string | null): boolean => current !== null && current !== saved;

/** The browser's leave-the-page event, as much of it as is used here. */
export interface LeaveEvent {
  preventDefault(): void;
  returnValue?: unknown;
}

/** Asks the browser to confirm leaving, only when there are unsaved changes. Returns whether it asked. */
export function warnBeforeLeaving(e: LeaveEvent, current: string | null, saved: string | null): boolean {
  if (!hasUnsavedChanges(current, saved)) return false;
  e.preventDefault();
  e.returnValue = '';
  return true;
}
