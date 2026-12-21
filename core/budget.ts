// Convex kills an action after 10 minutes without running catch/finally, so every
// sandbox command must finish inside one shared budget per action.
export const ACTION_BUDGET_MS = 9 * 60 * 1000;
const MARGIN_SEC = 30;
const MIN_STAGE_SEC = 15;

/** Seconds a command may run: its own timeout, cut to the time left before the deadline. 0 means do not start it. */
export function stageBudget(wantSec: number, deadline: number, now: number): number {
  const left = Math.floor((deadline - now) / 1000) - MARGIN_SEC;
  const sec = Math.min(wantSec, left);
  return sec < MIN_STAGE_SEC ? 0 : sec;
}
