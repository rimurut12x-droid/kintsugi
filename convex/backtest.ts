import { v } from "convex/values";
import { score, scoredVerdict, type PipelineVerdict } from "../core/backtest";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, query, type QueryCtx } from "./_generated/server";
import { errorSigV } from "./schema";

const IN_FLIGHT = 5;

const lockedBugV = v.object({
  id: v.string(), repo: v.string(), pr: v.number(), url: v.string(), title: v.string(),
  parentSha: v.string(), fixSha: v.string(), srcFiles: v.array(v.string()), testFiles: v.array(v.string()),
  srcLines: v.number(), node: v.string(), pm: v.string(), runner: v.string(), error: errorSigV,
});

export const importLock = internalMutation({
  args: { lockedAt: v.string(), bugs: v.array(lockedBugV) },
  handler: async (ctx, { lockedAt, bugs }) => {
    for (const b of bugs) {
      const seen = await ctx.db.query("bugs").withIndex("by_bugId", (q) => q.eq("bugId", b.id)).unique();
      if (seen) continue;
      await ctx.db.insert("bugs", {
        bugId: b.id, repo: b.repo, pr: b.pr, url: b.url, title: b.title, parentSha: b.parentSha, fixSha: b.fixSha,
        srcFiles: b.srcFiles, testFiles: b.testFiles, error: b.error, lockedAt,
      });
    }
  },
});

// Start bugs until IN_FLIGHT backtest runs are active. Each finished backtest run calls this again.
export const pump = internalMutation({
  args: {},
  handler: async (ctx) => {
    const runs = await ctx.db.query("runs").withIndex("by_kind", (q) => q.eq("kind", "backtest")).take(500);
    let active = runs.filter((r) => r.status !== "done").length;
    if (active >= IN_FLIGHT) return;
    const waiting = (await ctx.db.query("bugs").take(500)).filter((b) => !b.runId).sort((a, b) => a.bugId.localeCompare(b.bugId));
    for (const b of waiting) {
      if (active >= IN_FLIGHT) break;
      const now = Date.now();
      // The agent gets the error and nothing else: no PR title, no fix, no hidden tests.
      const runId = await ctx.db.insert("runs", {
        kind: "backtest", repo: b.repo, sha: b.parentSha, title: `${b.error.type}: ${b.error.message}`.slice(0, 200),
        error: b.error, bugId: b.bugId, status: "queued", attempt: 0, tokens: 0, createdAt: now, updatedAt: now,
      });
      await ctx.db.patch("bugs", b._id, { runId });
      await ctx.scheduler.runAfter(0, internal.pipeline.start, { runId });
      active++;
    }
  },
});

// Free every bug for a fresh run (a new backtest version). Old runs stay in the runs table.
export const reset = internalMutation({
  args: {},
  handler: async (ctx) => {
    const runs = await ctx.db.query("runs").withIndex("by_kind", (q) => q.eq("kind", "backtest")).take(500);
    if (runs.some((r) => r.status !== "done")) throw new Error("A backtest run is still running.");
    const bugs = (await ctx.db.query("bugs").take(500)).filter((b) => b.runId);
    for (const b of bugs) await ctx.db.patch("bugs", b._id, { runId: undefined });
    return bugs.length;
  },
});

export const bugForRun = internalQuery({
  args: { runId: v.id("runs") },
  handler: (ctx, { runId }) => ctx.db.query("bugs").withIndex("by_runId", (q) => q.eq("runId", runId)).unique(),
});

type RowVerdict = ReturnType<typeof scoredVerdict> | "pending";

async function load(ctx: QueryCtx) {
  const bugs = await ctx.db.query("bugs").take(200);
  bugs.sort((a, b) => a.bugId.localeCompare(b.bugId));
  return Promise.all(
    bugs.map(async (b: Doc<"bugs">) => {
      const run = b.runId ? await ctx.db.get("runs", b.runId) : null;
      const verdict: RowVerdict =
        !run || run.status !== "done" ? "pending" : scoredVerdict((run.verdict ?? "infra") as PipelineVerdict, run.hiddenPass);
      return {
        id: b.bugId, repo: b.repo, url: b.url, title: b.title, error: `${b.error.type}: ${b.error.message}`.slice(0, 140),
        verdict, runId: b.runId, tokens: run?.tokens ?? 0, attempts: run?.attempt ?? 0,
      };
    }),
  );
}

export const rows = internalQuery({ args: {}, handler: (ctx) => load(ctx) });

export const summary = query({
  args: {},
  handler: async (ctx) => {
    const all = await load(ctx);
    const done = all.filter((r) => r.verdict !== "pending");
    return { ...score(done), pending: all.length - done.length, tokens: all.reduce((n, r) => n + r.tokens, 0) };
  },
});
