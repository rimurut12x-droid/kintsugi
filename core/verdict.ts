// Verdicts for the reproduce and patch phases.

export type SuiteResult = { exitCode: number | null; failing: string[]; timedOut: boolean };
export type Verdict = "fixed" | "not_fixed" | "no_repro" | "infra";

export const MSG_NO_REPRO = "Could not reproduce this error as a failing test, so nothing was changed.";
export const MSG_NOT_FIXED = "Could not find a fix that turns the failing test green without breaking others.";
export const MSG_BUDGET = "Could not fix: this run's model budget was used up.";
export const MSG_INFRA = "Infrastructure error. The run was stopped.";
export const MSG_FIXED = "Fixed: the new test went from red to green and no other test broke.";

export function decideRepro(run: SuiteResult & { matched: boolean }): "reproduced" | "no_repro" {
  return !run.timedOut && run.exitCode !== 0 && run.exitCode !== null && run.matched ? "reproduced" : "no_repro";
}

export function decideFix(baseline: SuiteResult, reproAfter: SuiteResult, suiteAfter: SuiteResult): "fixed" | "not_fixed" {
  if (reproAfter.timedOut || suiteAfter.timedOut || reproAfter.exitCode !== 0) return "not_fixed";
  if (suiteAfter.exitCode === 0) return "fixed";
  if (baseline.exitCode === 0) return "not_fixed";
  // Baseline was red. If its failures could not be parsed, require the same exit code.
  if (baseline.failing.length === 0) return suiteAfter.exitCode === baseline.exitCode && suiteAfter.failing.length === 0 ? "fixed" : "not_fixed";
  if (suiteAfter.failing.length === 0) return "not_fixed";
  const before = new Set(baseline.failing);
  return suiteAfter.failing.every((t) => before.has(t)) ? "fixed" : "not_fixed";
}
