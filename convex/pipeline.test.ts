import { readFileSync } from "node:fs";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { MSG_BUDGET, MSG_NO_REPRO, MSG_NOT_FIXED } from "../core/verdict";

type R = { exitCode: number | null; output: string; timedOut: boolean };
const ok = (output = ""): R => ({ exitCode: 0, output, timedOut: false });
const fail = (output = ""): R => ({ exitCode: 1, output, timedOut: false });

let script: [RegExp, R | (() => R)][] = [];
const cmds: string[] = [];
vi.mock("./sandbox", () => ({
  openBox: vi.fn(async () => ({ id: "box-1" })),
  attachBox: vi.fn(async (id: string) => ({ id })),
  closeBox: vi.fn(async () => undefined),
  exec: vi.fn(async (_box: unknown, cmd: string) => {
    cmds.push(cmd);
    for (const [re, r] of script) if (re.test(cmd)) return typeof r === "function" ? r() : r;
    return ok();
  }),
}));
vi.mock("./telemetry", () => ({
  withSpan: async (_n: string, _a: unknown, fn: () => Promise<unknown>) => fn(),
  captureError: vi.fn(async () => "evt-123"),
  flush: async () => undefined,
}));
let agentPlan: { tokens: number; stoppedForBudget?: boolean }[] = [];
vi.mock("./agent", () => ({
  reproPrompt: () => "repro prompt",
  patchPrompt: () => "patch prompt",
  runAgent: vi.fn(async (phase: string) => {
    const next = agentPlan.shift() ?? { tokens: 1000 };
    if (phase === "patch" && !next.stoppedForBudget) patched = fixWorks;
    return { text: "done", tokens: next.tokens, stoppedForBudget: !!next.stoppedForBudget };
  }),
}));

const modules = import.meta.glob("./**/*.ts");
const RED = readFileSync(new URL("../core/fixtures/vitest-fail.txt", import.meta.url), "utf8");
const PKG = JSON.stringify({ name: "demo", type: "module", scripts: { test: "vitest run" }, devDependencies: { vitest: "1", typescript: "5" } });
const ERR = { type: "TypeError", message: "Cannot read properties of undefined (reading 'amount')", frames: [{ file: "src/split.ts", fn: "shareOf", line: 14 }] };
let patched = false;
let fixWorks = true;

function baseScript() {
  script = [
    [/cat package\.json/, ok(PKG)],
    [/^.*ls -a/, ok(".\n..\npackage.json\npackage-lock.json\nsrc\ntest")],
    [/git ls-files/, ok("src/split.ts\ntest/split.test.ts\n")],
    [/cat -- 'test\/kintsugi\.repro\.test\.ts'/, ok("it('repro', () => {});\n")],
    [/kintsugi\.repro\.test\.ts'/, () => (patched ? ok(" ✓ kintsugi.repro.test.ts") : fail(RED))],
    [/git diff --name-only/, ok("src/split.ts\n")],
    [/git diff HEAD/, ok("diff --git a/src/split.ts b/src/split.ts\n-bad\n+good\n")],
    [/cat -- 'src\/split\.ts'/, ok("export const x = 1;")], // sandbox output drops the final newline
  ];
}

async function newRun(t: ReturnType<typeof convexTest>) {
  return t.mutation(internal.runs.create, { kind: "manual", repo: "rimurut12x-droid/kintsugi-demo", sha: "0123456789abcdef", title: "TypeError", error: ERR });
}
const get = (t: ReturnType<typeof convexTest>, id: Id<"runs">) => t.query(internal.runs.getInternal, { id });

beforeEach(() => {
  // Steps schedule the next step; fake timers stop those from running behind a test (or into the next one).
  vi.useFakeTimers();
  baseScript();
  cmds.length = 0;
  agentPlan = [];
  patched = false;
  fixWorks = true;
});
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("pipeline", () => {
  it("happy path: baseline, red repro, green patch → fixed", async () => {
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    expect((await get(t, id))?.baseline).toMatchObject({ exitCode: 0 });
    await t.action(internal.pipeline.reproduce, { runId: id });
    let run = await get(t, id);
    expect(run?.status).toBe("patching");
    expect(run?.reproPath).toBe("test/kintsugi.repro.test.ts");
    expect(run?.redLog).toContain("TypeError");
    await t.action(internal.pipeline.patch, { runId: id });
    run = await get(t, id);
    expect(run).toMatchObject({ status: "done", verdict: "fixed", attempt: 1 });
    expect(run?.diff).toContain("+good");
    expect(run?.files).toEqual([
      { path: "test/kintsugi.repro.test.ts", content: "it('repro', () => {});\n" },
      { path: "src/split.ts", content: "export const x = 1;\n" },
    ]);
    const sched = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(sched.map((s) => s.name)).toContain("github:openPr");
    const events = await t.run((ctx) => ctx.db.query("events").collect());
    expect(new Set(events.map((e) => e.phase))).toEqual(new Set(["baseline", "repro", "patch", "verdict"]));
    expect(run?.tokens).toBe(2000);
  });

  it("a repro test that already passes ends as no_repro and never patches", async () => {
    script.unshift([/kintsugi\.repro\.test\.ts'/, ok(" ✓ 1 passed")]);
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    await t.action(internal.pipeline.reproduce, { runId: id });
    expect(await get(t, id)).toMatchObject({ status: "done", verdict: "no_repro", message: MSG_NO_REPRO });
    const { runAgent } = await import("./agent");
    expect(vi.mocked(runAgent).mock.calls.map((c) => c[0])).toEqual(["repro"]);
  });

  it("three failed attempts end as not_fixed", async () => {
    fixWorks = false;
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    await t.action(internal.pipeline.reproduce, { runId: id });
    for (let i = 0; i < 3; i++) await t.action(internal.pipeline.patch, { runId: id });
    expect(await get(t, id)).toMatchObject({ status: "done", verdict: "not_fixed", message: MSG_NOT_FIXED, attempt: 3 });
  });

  it("running out of model budget stops cleanly with the budget message", async () => {
    agentPlan = [{ tokens: 1000 }, { tokens: 500000, stoppedForBudget: true }];
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    await t.action(internal.pipeline.reproduce, { runId: id });
    await t.action(internal.pipeline.patch, { runId: id });
    expect(await get(t, id)).toMatchObject({ status: "done", verdict: "not_fixed", message: MSG_BUDGET, attempt: 1 });
  });

  it("a patch that touches a test file is not counted as fixed", async () => {
    script.unshift([/git diff --name-only/, ok("src/split.ts\ntest/split.test.ts\n")]);
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    await t.action(internal.pipeline.reproduce, { runId: id });
    await t.action(internal.pipeline.patch, { runId: id });
    const run = await get(t, id);
    expect(run?.verdict).not.toBe("fixed");
  });

  it("freezes only the repro file, and a repro that changed source files is not a reproduction", async () => {
    script.unshift([/git status --porcelain --untracked-files=no/, ok(" M src/split.ts")]);
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    await t.action(internal.pipeline.reproduce, { runId: id });
    expect(cmds.some((c) => /git add -- 'test\/kintsugi\.repro\.test\.ts'/.test(c))).toBe(true);
    expect(cmds.some((c) => /git add -A(?! -N)/.test(c))).toBe(false);
    expect(await get(t, id)).toMatchObject({ status: "done", verdict: "no_repro" });
  });

  it("counts new untracked source files as changed, so the guard checks them and the PR carries them", async () => {
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    await t.action(internal.pipeline.reproduce, { runId: id });
    await t.action(internal.pipeline.patch, { runId: id });
    expect(cmds.find((c) => c.includes("git diff --name-only"))).toMatch(/git add -A -N && git diff --name-only HEAD/);
  });

  it("a retry drops the last attempt's new files too", async () => {
    fixWorks = false;
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    await t.action(internal.pipeline.reproduce, { runId: id });
    await t.action(internal.pipeline.patch, { runId: id });
    await t.action(internal.pipeline.patch, { runId: id });
    expect(cmds.some((c) => /^git reset -q && git checkout -q -- \. && git clean -qfd/.test(c))).toBe(true);
  });

  it("an install crash ends as infra with the Sentry event id and closes the box", async () => {
    script.unshift([/npm ci/, () => { throw new Error("sandbox died"); }]);
    const t = convexTest(schema, modules);
    const id = await newRun(t);
    await t.action(internal.pipeline.start, { runId: id });
    expect(await get(t, id)).toMatchObject({ status: "done", verdict: "infra", sentryEventId: "evt-123" });
    const { closeBox } = await import("./sandbox");
    expect(closeBox).toHaveBeenCalled();
  });

  it("refuses a repo or sha that is not plain", async () => {
    const t = convexTest(schema, modules);
    const id = await t.mutation(internal.runs.create, { kind: "manual", repo: "a/b; rm -rf /", sha: "x", title: "t", error: ERR });
    await t.action(internal.pipeline.start, { runId: id });
    expect((await get(t, id))?.verdict).toBe("infra");
    expect(cmds.some((c) => c.includes("rm -rf /"))).toBe(false);
  });

  describe("backtest runs", () => {
    const BUG = {
      id: "acme__lib__7", repo: "acme/lib", pr: 7, url: "https://github.com/acme/lib/pull/7", title: "fix: crash",
      parentSha: "0123456789abcdef0123456789abcdef01234567", fixSha: "fedcba9876543210fedcba9876543210fedcba98",
      srcFiles: ["src/split.ts"], testFiles: ["test/split.test.ts"], srcLines: 3, node: "22", pm: "npm", runner: "vitest", error: ERR,
    };
    async function backtestRun(t: ReturnType<typeof convexTest>) {
      await t.mutation(internal.backtest.importLock, { lockedAt: "2026-12-21T00:00:00Z", bugs: [BUG] });
      await t.mutation(internal.backtest.pump, {});
      const runs = await t.run((ctx) => ctx.db.query("runs").collect());
      return runs[0]._id;
    }
    async function drive(t: ReturnType<typeof convexTest>, id: Id<"runs">) {
      await t.action(internal.pipeline.start, { runId: id });
      await t.action(internal.pipeline.reproduce, { runId: id });
      await t.action(internal.pipeline.patch, { runId: id });
    }

    it("runs the maintainers' hidden tests after a fix and stores that they pass", async () => {
      const t = convexTest(schema, modules);
      script.unshift([/vitest run 'test\/split\.test\.ts'/, ok(" ✓ test/split.test.ts")]);
      const id = await backtestRun(t);
      await drive(t, id);
      const run = await get(t, id);
      expect(run).toMatchObject({ kind: "backtest", verdict: "fixed", hiddenPass: true, bugId: BUG.id });
      expect(cmds.some((c) => c.includes(`git checkout -q ${BUG.fixSha} -- 'test/split.test.ts'`))).toBe(true);
      const sched = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
      expect(sched.map((s) => s.name)).not.toContain("github:openPr");
      expect(sched.map((s) => s.name)).toContain("backtest:pump");
    });

    it("scores fixed_wrong when the hidden tests still fail", async () => {
      const t = convexTest(schema, modules);
      script.unshift([/vitest run 'test\/split\.test\.ts'/, fail("AssertionError: expected 1 to be 2")]);
      const id = await backtestRun(t);
      await drive(t, id);
      expect((await get(t, id))?.hiddenPass).toBe(false);
      const rows = await t.query(internal.backtest.rows, {});
      expect(rows[0].verdict).toBe("fixed_wrong");
    });

    it("pump keeps at most 5 backtest runs in flight and never re-runs a bug", async () => {
      const t = convexTest(schema, modules);
      const bugs = Array.from({ length: 7 }, (_, k) => ({ ...BUG, id: `b${k}` }));
      await t.mutation(internal.backtest.importLock, { lockedAt: "x", bugs });
      await t.mutation(internal.backtest.importLock, { lockedAt: "x", bugs });
      await t.mutation(internal.backtest.pump, {});
      await t.mutation(internal.backtest.pump, {});
      const runs = await t.run((ctx) => ctx.db.query("runs").collect());
      expect(runs).toHaveLength(5);
      expect(runs.every((r) => r.kind === "backtest" && r.sha === BUG.parentSha && r.inputs === undefined)).toBe(true);
    });

    it("reset frees every bug for a new run, but only when no backtest run is active", async () => {
      const t = convexTest(schema, modules);
      await t.mutation(internal.backtest.importLock, { lockedAt: "x", bugs: [BUG, { ...BUG, id: "b2" }] });
      await t.mutation(internal.backtest.pump, {});
      await expect(t.mutation(internal.backtest.reset, {})).rejects.toThrow(/still running/);
      await t.run(async (ctx) => {
        for (const r of await ctx.db.query("runs").collect()) await ctx.db.patch("runs", r._id, { status: "done" });
      });
      expect(await t.mutation(internal.backtest.reset, {})).toBe(2);
      const bugs = await t.run((ctx) => ctx.db.query("bugs").collect());
      expect(bugs.every((b) => b.runId === undefined)).toBe(true);
    });
  });
});
