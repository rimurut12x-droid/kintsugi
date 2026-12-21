// Write docs/BACKTEST.md and src/data/backtest.json from the finished backtest.
// Usage: npx tsx --env-file=.env.local scripts/backtest/report.ts [--prod]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { score } from "../../core/backtest";

type Row = { id: string; repo: string; url: string; title: string; error: string; verdict: string; runId?: string; tokens: number; attempts: number };
const prod = process.argv.includes("--prod") ? ["--prod"] : [];
const rows = JSON.parse(execFileSync("npx", ["convex", "run", ...prod, "backtest:rows", "{}"]).toString()) as Row[];
const lock = JSON.parse(readFileSync("backtest/bugs.lock.json", "utf8")) as { lockedAt: string };
const pending = rows.filter((r) => r.verdict === "pending");
if (pending.length) throw new Error(`${pending.length} bugs still pending; wait for the backtest to finish`);

const s = score(rows);
// v1 ran the same locked bugs before three pipeline fixes; its rows are saved, not re-scored.
const v1 = JSON.parse(readFileSync("backtest/results-v1.json", "utf8")) as Row[];
const v1Verdict = new Map(v1.map((r) => [r.id, r.verdict]));
const s1 = score(v1);
const tokens = rows.reduce((n, r) => n + r.tokens, 0);
const model = process.env.KINTSUGI_MODEL ?? "deepseek/deepseek-v4-flash";
const site = prod.length ? process.env.KINTSUGI_SITE ?? "" : "";
const date = new Date().toISOString().slice(0, 10);
const LABEL: Record<string, string> = {
  fixed: "fixed", fixed_wrong: "green, but hidden test fails", not_fixed: "not fixed", no_repro: "not reproduced", infra: "infra error",
};

const md = [
  "# Backtest",
  "",
  `Run on ${date} (UTC) with \`${model}\`. Bugs locked ${lock.lockedAt}.`,
  "",
  "Each bug is a merged bug-fix PR from a public library. It was kept only if the PR's own tests, run at the commit before the fix,",
  "crash with an error thrown from source code, and pass once the fix is applied (`scripts/backtest/verify.ts`).",
  "Kintsugi gets that error and the code at the commit before the fix. Nothing else: no PR title, no fix, no tests from the PR.",
  "",
  "A bug counts as **fixed** only if Kintsugi's own repro test went red to green, no test that passed before fails,",
  "**and** the maintainers' regression tests from the real fix, never shown to the agent, pass on Kintsugi's patch.",
  "",
  `**${s.fixed} of ${s.total} fixed.** ${s.fixedWrong} went green on Kintsugi's test but failed the hidden test.`,
  `${s.notFixed} not fixed, ${s.noRepro} not reproduced (no PR would open for either), ${s.infra} infra errors. ${tokens.toLocaleString("en-US")} tokens in total.`,
  "",
  "| Bug | Error | Verdict | v1 verdict | Attempts | Tokens | Run |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  ...rows.map((r) =>
    `| [${r.repo}#${r.url.split("/").pop()}](${r.url}) | \`${r.error.replace(/\|/g, "\\|").replace(/`/g, "'")}\` | ${LABEL[r.verdict] ?? r.verdict} | ${LABEL[v1Verdict.get(r.id) ?? ""] ?? "-"} | ${r.attempts} | ${r.tokens.toLocaleString("en-US")} | ${r.runId && site ? `[open](${site}/run/${r.runId})` : r.runId ? `\`${r.runId}\`` : ""} |`,
  ),
  "",
  "## Run history",
  "",
  `**v1** (same ${s1.total} bugs, same model): ${s1.fixed} fixed, ${s1.fixedWrong} green but wrong, ${s1.notFixed} not fixed, ${s1.noRepro} not reproduced, ${s1.infra} infra errors.`,
  "Reading the v1 runs showed three pipeline faults. None is specific to a bug in this set:",
  "",
  "- The check that a repro crashes in the same function as production compared names like `Foo.bar` and `bar` as different. It now compares base names.",
  "- When the agent's repro test passed (for example, it caught the error itself), the agent was not told. `run_tests` now says the test must fail.",
  "- Writes the agent was not allowed to make were refused silently. They are now logged on the run's timeline.",
  "",
  "The table above is the run after those fixes (**v2**). v1 results are kept in `backtest/results-v1.json`.",
  "",
].join("\n");
writeFileSync("docs/BACKTEST.md", md);
writeFileSync(
  "src/data/backtest.json",
  JSON.stringify({ status: "done", date, model, ...s, tokens, v1: { fixed: s1.fixed, total: s1.total }, rows: rows.map(({ id, repo, title, verdict, runId }) => ({ id, repo, title, verdict, runId })) }, null, 2) + "\n",
);
console.log(`docs/BACKTEST.md: ${s.fixed}/${s.total} fixed, ${s.fixedWrong} fixed_wrong, ${s.notFixed} not fixed, ${s.noRepro} no repro, ${s.infra} infra`);
