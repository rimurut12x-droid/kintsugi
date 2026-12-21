import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const err = { type: "TypeError", message: "x", frames: [{ file: "src/a.ts", fn: "f", line: 1 }] };
const base = { repo: "rimurut12x-droid/kintsugi-demo", sha: "abc", title: "TypeError: x", error: err };

describe("runs", () => {
  it("get returns the run with its events in time order", async () => {
    const t = convexTest(schema, modules);
    const runId = await t.mutation(internal.runs.create, { kind: "manual", ...base });
    await t.mutation(internal.events.log, { runId, phase: "repro", text: "second" });
    await t.mutation(internal.events.log, { runId, phase: "baseline", text: "first".padEnd(5000, "x") });
    const got = await t.query(api.runs.get, { id: runId });
    expect(got?.run.status).toBe("queued");
    expect(got?.events.map((e) => e.text.slice(0, 6))).toEqual(["second", "firstx"]);
    expect(got?.events[1].text.length).toBeLessThanOrEqual(4000);
  });

  it("recent leaves out backtest runs", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runs.create, { kind: "manual", ...base });
    await t.mutation(internal.runs.create, { kind: "backtest", ...base, bugId: "b1" });
    const rows = await t.query(api.runs.recent, {});
    expect(rows.map((r) => r.kind)).toEqual(["manual"]);
  });

  it("get on a missing id returns null", async () => {
    const t = convexTest(schema, modules);
    const runId = await t.mutation(internal.runs.create, { kind: "manual", ...base });
    await t.run((ctx) => ctx.db.delete("runs", runId));
    expect(await t.query(api.runs.get, { id: runId })).toBeNull();
  });

  it("get on a malformed id from the URL returns null instead of throwing", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.runs.get, { id: "not-a-run-id" })).toBeNull();
  });

  it("recent carries what the run list shows", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runs.create, { kind: "sentry", ...base });
    const [row] = await t.query(api.runs.recent, {});
    expect(row).toMatchObject({ repo: base.repo, sha: "abc", attempt: 0, tokens: 0, kind: "sentry" });
    expect(row).not.toHaveProperty("files");
  });
});
