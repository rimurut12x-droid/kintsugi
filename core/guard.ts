// Which files the agent may write in each phase.

export const REPRO_TEST = "kintsugi.repro.test.ts";

export function isTestPath(p: string): boolean {
  return /(^|\/)(__tests__|tests?)\//.test(p) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
}

const LOCKED = /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|\.npmrc|\.nvmrc|tsconfig[^/]*\.json)$/;
const CONFIG = /(^|\/)[^/]*\.config\.[cm]?[jt]s$/;

export type WriteCheck = { ok: true } | { ok: false; reason: string };

export function canWrite(phase: "repro" | "patch", p: string, reproPath: string): WriteCheck {
  if (!p || p.startsWith("/") || p.split("/").includes("..")) return { ok: false, reason: "path must stay inside the repo" };
  if (phase === "repro") {
    return p === reproPath ? { ok: true } : { ok: false, reason: `in this phase you may only write ${reproPath}` };
  }
  if (p === reproPath || isTestPath(p)) return { ok: false, reason: "tests are locked; fix the source code instead" };
  if (LOCKED.test(p) || CONFIG.test(p)) return { ok: false, reason: "package and config files are locked" };
  if (p.startsWith(".")) return { ok: false, reason: "dotfiles and CI files are locked" };
  return { ok: true };
}
