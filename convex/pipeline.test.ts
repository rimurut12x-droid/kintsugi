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
  baseScript();
  cmds.length = 0;
  agentPlan = [];
  patched = false;
  fixWorks = true;
});
afterEach(() => vi.clearAllMocks());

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
});
