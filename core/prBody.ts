// Title and body of the pull request Kintsugi opens.
import type { ErrorSig } from "./stack";

type RunLike = {
  _id: string; title: string; error: ErrorSig; redLog?: string; greenLog?: string; reproPath?: string;
  baseline?: { exitCode: number | null; failing: string[] }; attempt: number;
};

const tail = (s: string | undefined, n: number) => (s ?? "").split("\n").slice(-n).join("\n");
// A fence longer than any backtick run in the content cannot be closed by it.
function fence(s: string): string {
  const longest = Math.max(2, ...(s.match(/`+/g) ?? []).map((m) => m.length));
  const f = "`".repeat(longest + 1);
  return `${f}text\n${s}\n${f}`;
}

export function prTitle(run: Pick<RunLike, "error">): string {
  const top = run.error.frames[0];
  const where = top?.fn ? `${top.fn}` : top?.file ?? "code";
  const t = `Fix ${run.error.type} in ${where}`;
  const msg = run.error.message.length > 0 ? `: ${run.error.message}` : "";
  return (t + msg).length <= 72 ? t + msg : t.slice(0, 72);
}

export function prBody(run: RunLike, links: { site: string; sentryIssueUrl?: string }): string {
  const baseFail = run.baseline?.failing.length ?? 0;
  const suiteLine = baseFail === 0
    ? "The full test suite passes, as it did before. No test that passed before fails now."
    : `The suite had ${baseFail} failing test(s) before this change. No test that passed before fails now.`;
  return [
    `Kintsugi turned this production error into a failing test, then changed the source until that test passed.`,
    ``,
    `**Error:** ${run.error.type}: ${run.error.message}`,
    run.error.frames[0] ? `**Thrown in:** \`${run.error.frames[0].fn ?? "?"}\` (${run.error.frames[0].file}:${run.error.frames[0].line ?? "?"})` : ``,
    links.sentryIssueUrl ? `**Sentry issue:** ${links.sentryIssueUrl}` : ``,
    `**New test:** \`${run.reproPath ?? "?"}\``,
    `**Attempts:** ${run.attempt}`,
    ``,
    `### Red before`,
    fence(tail(run.redLog, 40)),
    ``,
    `### Green after`,
    fence(tail(run.greenLog, 40)),
    ``,
    suiteLine,
    ``,
    `Full run, step by step: ${links.site}/run/${run._id}`,
    ``,
    `Opened by Kintsugi. Review before merging.`,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}
