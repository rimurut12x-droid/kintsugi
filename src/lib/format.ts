export const utcTime = (ms: number) => new Date(ms).toISOString().slice(11, 19);
export const utcDateTime = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
export const shortSha = (sha: string) => sha.slice(0, 7);

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function duration(from?: number, to?: number): string {
  if (!from || !to) return "";
  const s = Math.round((to - from) / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export type Verdict = "fixed" | "not_fixed" | "no_repro" | "infra" | undefined;

export const VERDICT_LABEL: Record<string, string> = {
  fixed: "Fixed",
  not_fixed: "Not fixed",
  no_repro: "Not reproduced",
  infra: "Infra error",
};

export const STATUS_LABEL: Record<string, string> = {
  queued: "Queued",
  baseline: "Running baseline",
  reproducing: "Reproducing",
  patching: "Patching",
  done: "Done",
};

export function verdictClass(status: string, verdict: Verdict): string {
  if (status !== "done") return "v-busy";
  return `v-${verdict ?? "infra"}`;
}
