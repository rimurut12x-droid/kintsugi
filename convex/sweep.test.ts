import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";
import { MSG_INFRA } from "../core/verdict";

const modules = import.meta.glob("./**/*.ts");
const MIN = 60 * 1000;
const err = { type: "TypeError", message: "x", frames: [] };

async function stuck(t: ReturnType<typeof convexTest>, mins: number, status: "patching" | "done" = "patching") {
  return t.run((ctx) =>
    ctx.db.insert("runs", {
      kind: "manual", repo: "o/r", sha: "s", title: "t", error: err, status, attempt: 1, tokens: 0,
      createdAt: Date.now() - 60 * MIN, updatedAt: Date.now() - mins * MIN,
    }),
  );
}

describe("sweep", () => {
  it("stops a run with no progress for 21 minutes", async () => {
    const t = convexTest(schema, modules);
    const id = await stuck(t, 21);
    await t.mutation(internal.events.sweep, {});
    expect(await t.run((ctx) => ctx.db.get("runs", id))).toMatchObject({ status: "done", verdict: "infra", message: MSG_INFRA });
  });
  it("leaves a run that moved 19 minutes ago alone", async () => {
    const t = convexTest(schema, modules);
    const id = await stuck(t, 19);
    await t.mutation(internal.events.sweep, {});
    expect((await t.run((ctx) => ctx.db.get("runs", id)))?.status).toBe("patching");
  });
  it("does not touch finished runs", async () => {
    const t = convexTest(schema, modules);
    const id = await stuck(t, 120, "done");
    await t.mutation(internal.events.sweep, {});
    expect((await t.run((ctx) => ctx.db.get("runs", id)))?.verdict).toBeUndefined();
  });
});
