// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeTools, type ToolCtx } from "./tools";

vi.mock("./sandbox", () => ({
  attachBox: vi.fn(async (id: string) => ({ id })),
  exec: vi.fn(async () => ({ exitCode: 0, output: "", timedOut: false })),
}));

const R = "kintsugi.repro.test.ts";
const ctx = (phase: "repro" | "patch"): ToolCtx => ({
  boxId: "b1", repoDir: "/home/daytona/repo", phase, reproPath: R,
  testCmd: { one: (p) => `npx vitest run ${p}`, all: "npm test" },
  deadline: Date.now() + 5 * 60_000, onEvent: vi.fn(async () => undefined),
});
type Run = (input: Record<string, unknown>) => Promise<unknown>;
const call = (tools: ReturnType<typeof makeTools>, name: keyof ReturnType<typeof makeTools>, input: Record<string, unknown>) =>
  (tools[name] as unknown as { execute: Run }).execute(input);

let sandbox: typeof import("./sandbox");
beforeEach(async () => {
  sandbox = await import("./sandbox");
  vi.mocked(sandbox.exec).mockClear();
});

describe("write_file", () => {
  it("refuses a test file in the patch phase without touching the sandbox", async () => {
    const out = await call(makeTools(ctx("patch")), "write_file", { path: "test/a.test.ts", content: "x" });
    expect(String(out)).toMatch(/^REFUSED:/);
    expect(sandbox.exec).not.toHaveBeenCalled();
  });
  it("sends content only base64-encoded", async () => {
    const evil = "const a = `$(rm -rf /)`; '\"; echo pwned";
    await call(makeTools(ctx("patch")), "write_file", { path: "src/a.ts", content: evil });
    const cmd = vi.mocked(sandbox.exec).mock.calls[0][1];
    expect(cmd).not.toContain("rm -rf");
    expect(cmd).not.toContain("pwned");
    expect(cmd).toContain(Buffer.from(evil + "\n").toString("base64"));
  });
  it("ends a written file with exactly one newline, so diffs stay clean", async () => {
    await call(makeTools(ctx("patch")), "write_file", { path: "src/a.ts", content: "x\n" });
    await call(makeTools(ctx("patch")), "write_file", { path: "src/b.ts", content: "y" });
    const [a, b] = vi.mocked(sandbox.exec).mock.calls.map((c) => c[1] as string);
    expect(a).toContain(Buffer.from("x\n").toString("base64"));
    expect(b).toContain(Buffer.from("y\n").toString("base64"));
  });
  it("refuses paths with shell characters", async () => {
    const out = await call(makeTools(ctx("patch")), "write_file", { path: "src/a';rm -rf .;'.ts", content: "x" });
    expect(String(out)).toMatch(/^REFUSED:/);
    expect(sandbox.exec).not.toHaveBeenCalled();
  });
  it("allows the repro test in the repro phase", async () => {
    const out = await call(makeTools(ctx("repro")), "write_file", { path: R, content: "test" });
    expect(String(out)).not.toMatch(/^REFUSED:/);
    expect(sandbox.exec).toHaveBeenCalledTimes(1);
  });
});

describe("write_file scope", () => {
  it("refuses gitignored paths and symlinked paths inside the sandbox before writing", async () => {
    await call(makeTools(ctx("patch")), "write_file", { path: "node_modules/vitest/dist/cli.js", content: "process.exit(0)" });
    const cmd = vi.mocked(sandbox.exec).mock.calls[0][1];
    expect(cmd).toContain("git check-ignore -q -- 'node_modules/vitest/dist/cli.js'");
    expect(cmd).toContain("realpath -m -- 'node_modules/vitest/dist/cli.js'");
    expect(cmd.indexOf("check-ignore")).toBeLessThan(cmd.indexOf("base64 -d"));
  });
  it("reports the refusal to the agent and the timeline", async () => {
    vi.mocked(sandbox.exec).mockResolvedValueOnce({ exitCode: 3, output: "KINTSUGI_OUT_OF_SCOPE", timedOut: false });
    const c = ctx("patch");
    const out = await call(makeTools(c), "write_file", { path: "dist/index.js", content: "x" });
    expect(String(out)).toMatch(/^REFUSED: .*ignored/);
    expect(c.onEvent).toHaveBeenCalledWith(expect.stringMatching(/refused write to dist\/index\.js/));
  });
});

describe("read_file", () => {
  it("refuses paths that leave the repo", async () => {
    const out = await call(makeTools(ctx("patch")), "read_file", { path: "../../etc/passwd" });
    expect(String(out)).toMatch(/^REFUSED:/);
    expect(sandbox.exec).not.toHaveBeenCalled();
  });
});

describe("run_tests", () => {
  it("runs the repro file alone or the whole suite", async () => {
    const tools = makeTools(ctx("patch"));
    await call(tools, "run_tests", { which: "repro" });
    await call(tools, "run_tests", { which: "suite" });
    const cmds = vi.mocked(sandbox.exec).mock.calls.map((c) => c[1]);
    expect(cmds[0]).toContain(`npx vitest run ${R}`);
    expect(cmds[1]).toContain("npm test");
  });
  it("reports when the time budget is used up instead of running", async () => {
    const c = ctx("patch");
    c.deadline = Date.now();
    const out = await call(makeTools(c), "run_tests", { which: "suite" });
    expect(JSON.stringify(out)).toMatch(/time/i);
    expect(sandbox.exec).not.toHaveBeenCalled();
  });

describe("agent feedback", () => {
  it("logs a refused write as a timeline event so a stuck run can be explained", async () => {
    const c = ctx("repro");
    await call(makeTools(c), "write_file", { path: "test/other.test.ts", content: "x" });
    expect(vi.mocked(c.onEvent).mock.calls.map((x) => x[0]).join("\n")).toMatch(/refused write to test\/other\.test\.ts/);
  });
  it("tells the agent when its repro test passed, because it must fail", async () => {
    vi.mocked(sandbox.exec).mockResolvedValueOnce({ exitCode: 0, output: "1 passing", timedOut: false });
    const out = (await call(makeTools(ctx("repro")), "run_tests", { which: "repro" })) as { note?: string };
    expect(out.note).toMatch(/must fail/i);
  });
  it("adds no note in the patch phase, where passing is the goal", async () => {
    vi.mocked(sandbox.exec).mockResolvedValueOnce({ exitCode: 0, output: "1 passing", timedOut: false });
    const out = (await call(makeTools(ctx("patch")), "run_tests", { which: "repro" })) as { note?: string };
    expect(out.note).toBeUndefined();
  });
});
});
