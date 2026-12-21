import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const frameV = v.object({ file: v.string(), fn: v.union(v.string(), v.null()), line: v.union(v.number(), v.null()) });
export const errorSigV = v.object({ type: v.string(), message: v.string(), frames: v.array(frameV) });
export const suiteV = v.object({ exitCode: v.union(v.number(), v.null()), failing: v.array(v.string()), timedOut: v.boolean() });
export const verdictV = v.union(v.literal("fixed"), v.literal("not_fixed"), v.literal("no_repro"), v.literal("infra"));
export const kindV = v.union(v.literal("sentry"), v.literal("backtest"), v.literal("manual"));
export const statusV = v.union(v.literal("queued"), v.literal("baseline"), v.literal("reproducing"), v.literal("patching"), v.literal("done"));
export const phaseV = v.union(v.literal("baseline"), v.literal("repro"), v.literal("patch"), v.literal("verdict"), v.literal("pr"));

export default defineSchema({
  runs: defineTable({
    kind: kindV,
    repo: v.string(),
    sha: v.string(),
    title: v.string(),
    error: errorSigV,
    sentryIssueId: v.optional(v.string()),
    hiddenPass: v.optional(v.boolean()), // backtest: did the maintainers' own tests pass after our fix?
    hiddenLog: v.optional(v.string()),
    inputs: v.optional(v.string()), // JSON of what the user submitted when it failed (Sentry context "inputs")
    sentryEventId: v.optional(v.string()),
    bugId: v.optional(v.string()),
    status: statusV,
    verdict: v.optional(verdictV),
    message: v.optional(v.string()),
    attempt: v.number(),
    tokens: v.number(),
    boxId: v.optional(v.string()),
    reproPath: v.optional(v.string()),
    baseline: v.optional(suiteV),
    prUrl: v.optional(v.string()),
    diff: v.optional(v.string()),
    files: v.optional(v.array(v.object({ path: v.string(), content: v.string() }))),
    redLog: v.optional(v.string()),
    greenLog: v.optional(v.string()),
    lastOutput: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_kind", ["kind", "createdAt"])
    .index("by_sentryIssue", ["sentryIssueId"])
    .index("by_status", ["status", "updatedAt"]),
  events: defineTable({ runId: v.id("runs"), t: v.number(), phase: phaseV, text: v.string() }).index("by_run", ["runId", "t"]),
  // One row per Sentry issue Kintsugi accepted: the dedupe key and the daily-cap ledger.
  intake: defineTable({
    sentryIssueId: v.string(),
    title: v.string(),
    createdAt: v.number(),
    runId: v.optional(v.id("runs")),
    note: v.optional(v.string()),
  })
    .index("by_issue", ["sentryIssueId"])
    .index("by_createdAt", ["createdAt"]),
  // Backtest: real bug-fix PRs locked by scripts/backtest/verify.ts. The agent only ever sees `error`.
  bugs: defineTable({
    bugId: v.string(),
    repo: v.string(),
    pr: v.number(),
    url: v.string(),
    title: v.string(),
    parentSha: v.string(),
    fixSha: v.string(),
    srcFiles: v.array(v.string()),
    testFiles: v.array(v.string()),
    error: errorSigV,
    lockedAt: v.string(),
    runId: v.optional(v.id("runs")),
  })
    .index("by_bugId", ["bugId"])
    .index("by_runId", ["runId"]),
});
