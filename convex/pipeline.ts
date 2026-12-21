"use node";
// baseline -> reproduce -> patch (up to 3 attempts) -> verdict. One action per step, chained by the scheduler.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { ACTION_BUDGET_MS, stageBudget } from "../core/budget";
import { errorExcerpt, failingTests } from "../core/failures";
import { canWrite } from "../core/guard";
import { pickNode } from "../core/node";
import { detectPM, pmCommands } from "../core/pm";
import { detectRunner, reproPathFor, testCommands } from "../core/runner";
import { reproMatches } from "../core/stack";
import { decideFix, decideRepro, MSG_BUDGET, MSG_FIXED, MSG_INFRA, MSG_NO_REPRO, MSG_NOT_FIXED, type SuiteResult } from "../core/verdict";
import { patchPrompt, reproPrompt, runAgent } from "./agent";
import { attachBox, closeBox, exec, openBox, type Box } from "./sandbox";
import { captureError, withSpan } from "./telemetry";
import { makeTools } from "./tools";

export const DIR = "/home/daytona/repo";
export const MAX_ATTEMPTS = 3;
const MAX_STEPS = { repro: 14, patch: 18 };
const RUN_TOKENS = () => Number(process.env.KINTSUGI_RUN_TOKENS ?? 400000) || 400000;
const SAFE_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_SHA = /^[0-9a-f]{7,40}$/;
const SAFE_PATH = /^[A-Za-z0-9_@+=,.\/-]+$/;
const MAX_DIFF = 60_000;
const MAX_FILES_BYTES = 200_000;

type Phase = "baseline" | "repro" | "patch" | "verdict" | "pr";
type Run = Doc<"runs">;
type Env = { node: string; pm: ReturnType<typeof detectPM>; runner: ReturnType<typeof detectRunner> };

function nodePrefix(node: string): string {
  return `export N_PREFIX=$HOME/.n PATH=$HOME/.n/bin:$PATH CI=1 FORCE_COLOR=0 NO_COLOR=1; (node -v | grep -q "^v${node}\\.") || npx -y n ${node} >/dev/null 2>&1;`;
}

const log = async (ctx: ActionCtx, runId: Id<"runs">, phase: Phase, text: string): Promise<void> => {
  await ctx.runMutation(internal.events.log, { runId, phase, text });
};

async function sh(box: Box, node: string, cmd: string, wantSec: number, deadline: number, cwd = DIR) {
  const timeoutSec = stageBudget(wantSec, deadline, Date.now());
  if (timeoutSec === 0) return { exitCode: null, output: "[not started: time limit used up]", timedOut: true };
  return exec(box, `${nodePrefix(node)} ${cmd}`, { cwd, timeoutSec });
}

async function suite(box: Box, env: Env, deadline: number, cmd?: string): Promise<SuiteResult & { output: string }> {
  const r = await sh(box, env.node, `${cmd ?? testCommands(env.runner, env.pm).all} 2>&1`, 300, deadline);
  return { exitCode: r.exitCode, failing: failingTests(r.output), timedOut: r.timedOut, output: r.output };
}

async function readEnv(box: Box): Promise<Env & { files: string[]; typescript: boolean }> {
  const ls = await exec(box, "ls -a", { cwd: DIR, timeoutSec: 30 });
  const top = ls.output.split(/\s+/).filter(Boolean);
  const pj = await exec(box, "cat package.json", { cwd: DIR, timeoutSec: 30 });
  let pkg: { scripts?: Record<string, string>; devDependencies?: Record<string, string>; dependencies?: Record<string, string>; engines?: { node?: string } } | null = null;
  try { pkg = JSON.parse(pj.output); } catch { pkg = null; }
  const nv = await exec(box, "cat .nvmrc 2>/dev/null || cat .node-version 2>/dev/null || true", { cwd: DIR, timeoutSec: 30 });
  const lf = await exec(box, "git ls-files | head -5000", { cwd: DIR, timeoutSec: 30 });
  const files = lf.output.split("\n").map((s) => s.trim()).filter(Boolean);
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  return {
    node: pickNode(nv.output.trim() || null, pkg?.engines?.node ?? null),
    pm: detectPM(top),
    runner: detectRunner(pkg),
    files,
    typescript: "typescript" in deps || top.includes("tsconfig.json"),
  };
}

// Backtest only: after our fix is green, bring in the maintainers' own regression tests from the real fix
// commit (never shown to the agent) and run them against our patched source.
async function hiddenTests(ctx: ActionCtx, box: Box, env: Env, run: Run, deadline: number): Promise<{ hiddenPass?: boolean; hiddenLog?: string }> {
  const bug = await ctx.runQuery(internal.backtest.bugForRun, { runId: run._id });
  if (!bug || !SAFE_SHA.test(bug.fixSha) || !bug.testFiles.every((f) => SAFE_PATH.test(f))) return {};
  const list = bug.testFiles.map((f) => `'${f}'`).join(" ");
  await exec(box, `git cat-file -e ${bug.fixSha} 2>/dev/null || git fetch -q origin ${bug.fixSha}`, { cwd: DIR, timeoutSec: 120 });
  const co = await exec(box, `git checkout -q ${bug.fixSha} -- ${list}`, { cwd: DIR, timeoutSec: 60 });
  if (co.exitCode !== 0) return {};
  const r = await suite(box, env, deadline, testCommands(env.runner, env.pm).one(bug.testFiles.join("' '")));
  const hiddenPass = r.exitCode === 0 && !r.timedOut;
  await log(ctx, run._id, "verdict", `Hidden maintainer tests (${bug.testFiles.length} file(s)): ${hiddenPass ? "pass" : "fail"}.`);
  return { hiddenPass, hiddenLog: errorExcerpt(r.output, 40) };
}

async function finish(ctx: ActionCtx, run: Run, verdict: Run["verdict"], message: string, extra: Record<string, unknown> = {}) {
  await ctx.runMutation(internal.runs.patch, { id: run._id, verdict, message, finished: true, ...extra });
  await log(ctx, run._id, "verdict", message);
  if (run.boxId) await closeBox(await attachBox(run.boxId)).catch(() => undefined);
  if (run.kind === "backtest") await ctx.scheduler.runAfter(0, internal.backtest.pump, {});
}

async function guarded(ctx: ActionCtx, runId: Id<"runs">, name: string, fn: (run: Run) => Promise<void>) {
  const run = await ctx.runQuery(internal.runs.getInternal, { id: runId });
  if (!run || run.status === "done") return;
  try {
    await withSpan(`kintsugi.${name}`, { runId, kind: run.kind }, () => fn(run));
  } catch (e) {
    const sentryEventId = await captureError(e);
    const fresh = (await ctx.runQuery(internal.runs.getInternal, { id: runId })) ?? run;
    await log(ctx, runId, "verdict", `Error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500));
    await finish(ctx, fresh, "infra", MSG_INFRA, sentryEventId ? { sentryEventId } : {});
  }
}

// Env is re-read each step from package.json; cheap and keeps actions stateless.
async function envFor(run: Run): Promise<{ box: Box; env: Env }> {
  const box = await attachBox(run.boxId!);
  const e = await readEnv(box);
  return { box, env: { node: e.node, pm: e.pm, runner: e.runner } };
}

export const start = internalAction({
  args: { runId: v.id("runs") },
  handler: (ctx, { runId }) =>
    guarded(ctx, runId, "baseline", async (run) => {
      if (!SAFE_REPO.test(run.repo) || !SAFE_SHA.test(run.sha)) throw new Error(`Refused repo or sha: ${run.repo}@${run.sha}`);
      const deadline = Date.now() + ACTION_BUDGET_MS;
      await ctx.runMutation(internal.runs.patch, { id: runId, status: "baseline", started: true });
      const box = await openBox();
      await ctx.runMutation(internal.runs.patch, { id: runId, boxId: box.id });
      await log(ctx, runId, "baseline", `Sandbox ready. Checking out ${run.repo}@${run.sha.slice(0, 7)}.`);
      let fetched = false;
      for (let i = 1; i <= 3 && !fetched; i++) {
        const r = await exec(box,
          `rm -rf ${DIR} && git init -q ${DIR} && cd ${DIR} && git remote add origin https://github.com/${run.repo}.git && git fetch -q --depth 1 origin ${run.sha} && git checkout -q FETCH_HEAD`,
          { cwd: "/home/daytona", timeoutSec: 180 });
        fetched = r.exitCode === 0;
      }
      if (!fetched) throw new Error(`Could not fetch ${run.repo}@${run.sha}`);
      const e = await readEnv(box);
      const env: Env = { node: e.node, pm: e.pm, runner: e.runner };
      const reproPath = reproPathFor(e.files, e.runner, e.typescript);
      await log(ctx, runId, "baseline", `Node ${env.node}, ${env.pm}, ${env.runner}. Installing.`);
      const inst = await sh(box, env.node, `${pmCommands(env.pm).install} 2>&1 | tail -30`, 300, deadline);
      if (inst.exitCode !== 0) throw new Error(`Install failed: ${errorExcerpt(inst.output, 10)}`);
      const base = await suite(box, env, deadline);
      await log(ctx, runId, "baseline", `Baseline suite: exit ${base.exitCode ?? "timeout"}, ${base.failing.length} failing.`);
      await ctx.runMutation(internal.runs.patch, {
        id: runId, reproPath, status: "reproducing",
        baseline: { exitCode: base.exitCode, failing: base.failing, timedOut: base.timedOut },
      });
      await ctx.scheduler.runAfter(0, internal.pipeline.reproduce, { runId });
    }),
});

export const reproduce = internalAction({
  args: { runId: v.id("runs") },
  handler: (ctx, { runId }) =>
    guarded(ctx, runId, "reproduce", async (run) => {
      const deadline = Date.now() + ACTION_BUDGET_MS;
      const { box, env } = await envFor(run);
      const reproPath = run.reproPath!;
      if (!SAFE_PATH.test(reproPath)) throw new Error(`Unsafe repro path: ${reproPath.slice(0, 80)}`);
      const tools = makeTools({
        boxId: box.id, repoDir: DIR, phase: "repro", reproPath, testCmd: testCommands(env.runner, env.pm), deadline,
        onEvent: (text) => log(ctx, runId, "repro", text),
      });
      await log(ctx, runId, "repro", "Agent is writing a test that triggers the error.");
      const a = await runAgent("repro", tools, reproPrompt(run.error, run.title, reproPath, run.inputs), { tokensLeft: RUN_TOKENS() - run.tokens, maxSteps: MAX_STEPS.repro });
      await ctx.runMutation(internal.runs.patch, { id: runId, addTokens: a.tokens });
      if (a.stoppedForBudget) return finish(ctx, run, "not_fixed", MSG_BUDGET);
      const r = await sh(box, env.node, `${testCommands(env.runner, env.pm).one(reproPath)} 2>&1`, 240, deadline);
      const matched = reproMatches(run.error, r.output);
      const verdict = decideRepro({ exitCode: r.exitCode, failing: [], timedOut: r.timedOut, matched });
      if (verdict === "no_repro") {
        await log(ctx, runId, "repro", `Repro test exit ${r.exitCode ?? "timeout"}; same error: ${matched ? "yes" : "no"}.`);
        return finish(ctx, run, "no_repro", MSG_NO_REPRO, { redLog: errorExcerpt(r.output, 40) });
      }
      // Freeze the repro test so the patch phase is measured against exactly this file. The test is code that
      // ran in the sandbox: if it changed any tracked file, the red result is not a reproduction of production.
      await exec(box, `git add -- '${reproPath}' && git -c user.name=kintsugi -c user.email=kintsugi@invalid commit -qm "kintsugi: repro test" --no-verify`, { cwd: DIR, timeoutSec: 30 });
      const dirty = (await exec(box, "git status --porcelain --untracked-files=no", { cwd: DIR, timeoutSec: 30 })).output.trim();
      if (dirty) {
        await log(ctx, runId, "repro", `The repro test changed tracked files (${dirty.split("\n").length}), so it does not count.`);
        return finish(ctx, run, "no_repro", MSG_NO_REPRO, { redLog: errorExcerpt(r.output, 40) });
      }
      await exec(box, "git clean -qfd", { cwd: DIR, timeoutSec: 30 });
      await log(ctx, runId, "repro", `Reproduced: ${run.error.type} from ${run.error.frames[0]?.fn ?? "?"}. The test is red.`);
      await ctx.runMutation(internal.runs.patch, { id: runId, status: "patching", redLog: errorExcerpt(r.output, 40) });
      await ctx.scheduler.runAfter(0, internal.pipeline.patch, { runId });
    }),
});

export const patch = internalAction({
  args: { runId: v.id("runs") },
  handler: (ctx, { runId }) =>
    guarded(ctx, runId, "patch", async (run) => {
      const deadline = Date.now() + ACTION_BUDGET_MS;
      const attempt = run.attempt + 1;
      const tokensLeft = RUN_TOKENS() - run.tokens;
      if (tokensLeft <= 0) return finish(ctx, run, "not_fixed", MSG_BUDGET);
      const { box, env } = await envFor(run);
      const reproPath = run.reproPath!;
      const cmds = testCommands(env.runner, env.pm);
      await ctx.runMutation(internal.runs.patch, { id: runId, attempt });
      await log(ctx, runId, "patch", `Attempt ${attempt} of ${MAX_ATTEMPTS}.`);
      if (attempt > 1) await exec(box, "git reset -q && git checkout -q -- . && git clean -qfd -e node_modules", { cwd: DIR, timeoutSec: 60 });
      const tools = makeTools({ boxId: box.id, repoDir: DIR, phase: "patch", reproPath, testCmd: cmds, deadline, onEvent: (t) => log(ctx, runId, "patch", t) });
      const a = await runAgent("patch", tools, patchPrompt(run.error, reproPath, attempt, run.lastOutput, run.inputs), { tokensLeft, maxSteps: MAX_STEPS.patch });
      await ctx.runMutation(internal.runs.patch, { id: runId, addTokens: a.tokens });
      const after = { ...run, attempt, tokens: run.tokens + a.tokens };
      if (a.stoppedForBudget) return finish(ctx, after, "not_fixed", MSG_BUDGET);

      // -N (intent to add) puts new, non-ignored files into the diff, so the guard and the PR see them too.
      const changed = (await exec(box, "git add -A -N && git diff --name-only HEAD", { cwd: DIR, timeoutSec: 30 })).output.split("\n").map((s) => s.trim()).filter(Boolean);
      const illegal = changed.filter((p) => !canWrite("patch", p, reproPath).ok);
      const reproAfter = await suite(box, env, deadline, cmds.one(reproPath));
      const suiteAfter = await suite(box, env, deadline);
      const fixed = changed.length > 0 && illegal.length === 0 && decideFix(run.baseline!, reproAfter, suiteAfter) === "fixed";
      await log(ctx, runId, "patch",
        `Repro test exit ${reproAfter.exitCode ?? "timeout"}, suite exit ${suiteAfter.exitCode ?? "timeout"} (${suiteAfter.failing.length} failing, baseline ${run.baseline!.failing.length}).` +
          (illegal.length ? ` Locked files changed: ${illegal.join(", ")}.` : "") + (changed.length === 0 ? " No source change." : ""));

      if (fixed) {
        const diff = (await exec(box, "git diff HEAD", { cwd: DIR, timeoutSec: 30 })).output.slice(0, MAX_DIFF);
        const files: { path: string; content: string }[] = [];
        let bytes = 0;
        for (const p of [run.reproPath!, ...changed]) {
          const out = (await exec(box, `cat -- '${p}'`, { cwd: DIR, timeoutSec: 30 })).output;
          const c = out === "" || out.endsWith("\n") ? out : out + "\n"; // exec output loses the final newline
          bytes += c.length;
          if (bytes > MAX_FILES_BYTES) break;
          files.push({ path: p, content: c });
        }
        const hidden = run.kind === "backtest" ? await hiddenTests(ctx, box, env, run, deadline) : {};
        await finish(ctx, after, "fixed", MSG_FIXED, { diff, files, greenLog: errorExcerpt(reproAfter.output + "\n" + suiteAfter.output, 40), ...hidden });
        if (run.kind !== "backtest") await ctx.scheduler.runAfter(0, internal.github.openPr, { runId });
        return;
      }
      const lastOutput = errorExcerpt(reproAfter.output + "\n" + suiteAfter.output, 60);
      if (attempt >= MAX_ATTEMPTS) return finish(ctx, after, "not_fixed", MSG_NOT_FIXED, { lastOutput });
      await ctx.runMutation(internal.runs.patch, { id: runId, lastOutput });
      await ctx.scheduler.runAfter(0, internal.pipeline.patch, { runId });
    }),
});
