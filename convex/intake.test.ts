import { createHmac } from "node:crypto";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-secret";

function hook(issueId: string, slug = "kintsugi-demo", action = "created") {
  const body = JSON.stringify({ action, data: { issue: { id: issueId, title: "TypeError: x", project: { slug } } } });
  const sig = createHmac("sha256", SECRET).update(body, "utf8").digest("hex");
  return { body, sig };
}

async function post(t: ReturnType<typeof convexTest>, h: { body: string; sig: string }, resource = "issue") {
  // convex-test serves convex/http.ts without the app httpPrefix; deployed it is /api/sentry.
  return t.fetch("/sentry", {
    method: "POST",
    headers: { "content-type": "application/json", "sentry-hook-resource": resource, "sentry-hook-signature": h.sig },
    body: h.body,
  });
}

const claims = (t: ReturnType<typeof convexTest>) => t.run((ctx) => ctx.db.query("intake").collect());

describe("POST /api/sentry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("SENTRY_CLIENT_SECRET", SECRET);
    vi.stubEnv("SENTRY_PROJECT", "kintsugi-demo");
    vi.stubEnv("KINTSUGI_DAILY_RUNS", "10");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("returns 401 for a bad signature and claims nothing", async () => {
    const t = convexTest(schema, modules);
    const h = hook("100");
    const res = await post(t, { body: h.body, sig: "0".repeat(64) });
    expect(res.status).toBe(401);
    expect(await claims(t)).toHaveLength(0);
  });

  it("claims a repeat delivery of the same issue once", async () => {
    const t = convexTest(schema, modules);
    const h = hook("101");
    expect((await post(t, h)).status).toBe(202);
    expect((await post(t, h)).status).toBe(200);
    expect((await claims(t)).map((c) => c.sentryIssueId)).toEqual(["101"]);
  });

  it("returns 202 for another project slug and claims nothing", async () => {
    const t = convexTest(schema, modules);
    expect((await post(t, hook("102", "someone-else"))).status).toBe(202);
    expect(await claims(t)).toHaveLength(0);
  });

  it("ignores non-issue resources and non-created actions", async () => {
    const t = convexTest(schema, modules);
    expect((await post(t, hook("103"), "event_alert")).status).toBe(202);
    expect((await post(t, hook("104", "kintsugi-demo", "resolved"))).status).toBe(202);
    expect(await claims(t)).toHaveLength(0);
  });

  it("refuses the 11th run in one UTC day with 429; backtest runs do not count", async () => {
    const t = convexTest(schema, modules);
    const err = { type: "TypeError", message: "x", frames: [] };
    await t.mutation(internal.runs.create, { kind: "backtest", repo: "a/b", sha: "abc", title: "t", error: err, bugId: "b1" });
    for (let i = 0; i < 10; i++) expect((await post(t, hook(`2${i}`))).status).toBe(202);
    expect((await post(t, hook("299"))).status).toBe(429);
    expect(await claims(t)).toHaveLength(10);
  });
});

describe("shaFromRelease", () => {
  it("reads kintsugi-demo@<sha> from a string, an object or the tags", async () => {
    const { shaFromRelease } = await import("./intake");
    expect(shaFromRelease({ release: "kintsugi-demo@abc1234" })).toBe("abc1234");
    expect(shaFromRelease({ release: { version: "kintsugi-demo@abc1234def" } })).toBe("abc1234def");
    expect(shaFromRelease({ release: null, tags: [{ key: "release", value: "kintsugi-demo@0123456" }] })).toBe("0123456");
  });
  it("refuses other releases and shell-unsafe text", async () => {
    const { shaFromRelease } = await import("./intake");
    expect(shaFromRelease({ release: "other@abc1234" })).toBeNull();
    expect(shaFromRelease({ release: "kintsugi-demo@abc1234;rm" })).toBeNull();
    expect(shaFromRelease({})).toBeNull();
  });
});

describe("inputsFromEvent", () => {
  it("returns the submitted form values as compact JSON", async () => {
    const { inputsFromEvent } = await import("./intake");
    const evt = { contexts: { inputs: { form: "split", people: "ana:0, bo:2, cy:1", who: "cy", type: "default" } } };
    expect(inputsFromEvent(evt)).toBe('{"form":"split","people":"ana:0, bo:2, cy:1","who":"cy"}');
  });
  it("returns undefined without inputs and caps long values", async () => {
    const { inputsFromEvent } = await import("./intake");
    expect(inputsFromEvent({ contexts: {} })).toBeUndefined();
    expect(inputsFromEvent({ contexts: { inputs: { x: "y".repeat(5000) } } })!.length).toBeLessThanOrEqual(2000);
  });
});
