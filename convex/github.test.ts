import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const ERR = { type: "TypeError", message: "x", frames: [{ file: "src/split.ts", fn: "shareOf", line: 14 }] };
let calls: { method: string; url: string; body?: unknown }[] = [];
let refFails = 0;

function stubFetch() {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (url.endsWith("/git/ref/heads/main")) return json({ object: { sha: "base" } });
    if (url.endsWith("/git/blobs")) return json({ sha: "blob1" }, 201);
    if (url.endsWith("/git/trees")) return json({ sha: "tree1" }, 201);
    if (url.endsWith("/git/commits")) return json({ sha: "commit1" }, 201);
    if (url.endsWith("/git/refs")) {
      if (refFails > 0) { refFails--; return json({ message: "Reference already exists" }, 422); }
      return json({ ref: body.ref }, 201);
    }
    if (url.endsWith("/pulls")) return json({ html_url: "https://github.com/rimurut12x-droid/kintsugi-demo/pull/7" }, 201);
    if (url.endsWith("/repos/rimurut12x-droid/kintsugi-demo")) return json({ default_branch: "main" });
    return json({}, 404);
  }));
}

async function fixedRun(t: ReturnType<typeof convexTest>, repo = "rimurut12x-droid/kintsugi-demo") {
  return t.run((ctx) => ctx.db.insert("runs", {
    kind: "sentry", repo, sha: "0123456", title: "TypeError: x", error: ERR, status: "done", verdict: "fixed",
    attempt: 1, tokens: 10, createdAt: 1, updatedAt: 1, reproPath: "test/kintsugi.repro.test.ts",
    files: [{ path: "src/split.ts", content: "fixed" }, { path: "test/kintsugi.repro.test.ts", content: "repro" }],
    redLog: "red", greenLog: "green", baseline: { exitCode: 0, failing: [], timedOut: false },
  }));
}

beforeEach(() => {
  calls = [];
  refFails = 0;
  process.env.GITHUB_PR_TOKEN = "test-token";
  stubFetch();
});
afterEach(() => vi.unstubAllGlobals());

describe("openPr", () => {
  it("creates blobs, tree, commit, branch and PR in order, then stores the PR url", async () => {
    const t = convexTest(schema, modules);
    const id = await fixedRun(t);
    await t.action(internal.github.openPr, { runId: id });
    const seq = calls.map((c) => `${c.method} ${c.url.replace("https://api.github.com/repos/rimurut12x-droid/kintsugi-demo", "")}`);
    expect(seq).toEqual([
      "GET ", "GET /git/ref/heads/main", "POST /git/blobs", "POST /git/blobs", "POST /git/trees", "POST /git/commits", "POST /git/refs", "POST /pulls",
    ]);
    expect((calls[5].body as { parents: string[] }).parents).toEqual(["base"]);
    expect((await t.run((ctx) => ctx.db.get("runs", id)))?.prUrl).toBe("https://github.com/rimurut12x-droid/kintsugi-demo/pull/7");
  });
  it("never calls GitHub for a repo we do not own", async () => {
    const t = convexTest(schema, modules);
    const id = await fixedRun(t, "someone/else");
    await t.action(internal.github.openPr, { runId: id });
    expect(calls).toHaveLength(0);
    expect((await t.run((ctx) => ctx.db.get("runs", id)))?.prUrl).toBeUndefined();
  });
  it("retries the branch once with a -2 suffix when it already exists", async () => {
    refFails = 1;
    const t = convexTest(schema, modules);
    const id = await fixedRun(t);
    await t.action(internal.github.openPr, { runId: id });
    const refs = calls.filter((c) => c.url.endsWith("/git/refs")).map((c) => (c.body as { ref: string }).ref);
    expect(refs).toEqual([`refs/heads/kintsugi/${id}`, `refs/heads/kintsugi/${id}-2`]);
    expect((await t.run((ctx) => ctx.db.get("runs", id)))?.prUrl).toContain("/pull/7");
  });
  it("does nothing for a run that is not fixed", async () => {
    const t = convexTest(schema, modules);
    const id = await fixedRun(t);
    await t.run((ctx) => ctx.db.patch("runs", id, { verdict: "not_fixed" }));
    await t.action(internal.github.openPr, { runId: id });
    expect(calls).toHaveLength(0);
  });
});
