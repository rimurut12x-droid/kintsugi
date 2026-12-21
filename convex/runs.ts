import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { errorSigV, kindV, statusV, suiteV, verdictV } from "./schema";

const PUBLIC_FIELDS = (r: { files?: unknown; boxId?: unknown } & Record<string, unknown>) => {
  const { files: _f, boxId: _b, ...rest } = r;
  return rest;
};

export const recent = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("runs").withIndex("by_createdAt").order("desc").take(120);
    return rows
      .filter((r) => r.kind !== "backtest")
      .slice(0, 30)
      .map((r) => ({
        _id: r._id, kind: r.kind, title: r.title, repo: r.repo, sha: r.sha, status: r.status, verdict: r.verdict,
        attempt: r.attempt, tokens: r.tokens, prUrl: r.prUrl, createdAt: r.createdAt, startedAt: r.startedAt, finishedAt: r.finishedAt,
      }));
  },
});

export const get = query({
  // The id comes from the page URL, so accept any string and answer null for a bad one.
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("runs", args.id);
    if (!id) return null;
    const run = await ctx.db.get("runs", id);
    if (!run) return null;
    const events = await ctx.db.query("events").withIndex("by_run", (q) => q.eq("runId", id)).order("asc").take(500);
    return { run: PUBLIC_FIELDS(run) as typeof run, events };
  },
});

export const getInternal = internalQuery({
  args: { id: v.id("runs") },
  handler: (ctx, { id }) => ctx.db.get("runs", id),
});

export const create = internalMutation({
  args: {
    kind: kindV, repo: v.string(), sha: v.string(), title: v.string(), error: errorSigV,
    sentryIssueId: v.optional(v.string()), sentryEventId: v.optional(v.string()), bugId: v.optional(v.string()),
    inputs: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    return ctx.db.insert("runs", { ...a, status: "queued", attempt: 0, tokens: 0, createdAt: now, updatedAt: now });
  },
});

export const patch = internalMutation({
  args: {
    id: v.id("runs"),
    status: v.optional(statusV), verdict: v.optional(verdictV), message: v.optional(v.string()),
    attempt: v.optional(v.number()), addTokens: v.optional(v.number()), boxId: v.optional(v.string()),
    reproPath: v.optional(v.string()), baseline: v.optional(suiteV), prUrl: v.optional(v.string()),
    diff: v.optional(v.string()), files: v.optional(v.array(v.object({ path: v.string(), content: v.string() }))),
    redLog: v.optional(v.string()), greenLog: v.optional(v.string()), lastOutput: v.optional(v.string()), sentryEventId: v.optional(v.string()),
    hiddenPass: v.optional(v.boolean()), hiddenLog: v.optional(v.string()),
    started: v.optional(v.boolean()), finished: v.optional(v.boolean()),
  },
  handler: async (ctx, { id, addTokens, started, finished, ...rest }) => {
    const run = await ctx.db.get("runs", id);
    if (!run) return;
    const clean = Object.fromEntries(Object.entries(rest).filter(([, x]) => x !== undefined));
    const now = Date.now();
    await ctx.db.patch("runs", id, {
      ...clean,
      updatedAt: now,
      ...(addTokens ? { tokens: run.tokens + addTokens } : {}),
      ...(started ? { startedAt: now } : {}),
      ...(finished ? { finishedAt: now, status: "done" as const } : {}),
    });
  },
});
