import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { fromSentryEvent } from "../core/stack";

// Kintsugi only ever opens PRs against its own demo repo; the Sentry project maps to it.
export const DEMO_REPO = "rimurut12x-droid/kintsugi-demo";
const SHA = /^[0-9a-f]{7,40}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function dailyCap(): number {
  const n = Number(process.env.KINTSUGI_DAILY_RUNS ?? "10");
  return Number.isFinite(n) && n >= 0 ? n : 10;
}

// Atomic dedupe + daily cap. Backtest runs never count; manual runs do.
export const claim = internalMutation({
  args: { issueId: v.string(), title: v.string() },
  handler: async (ctx, { issueId, title }): Promise<"dup" | "capped" | "ok"> => {
    const seen = await ctx.db.query("intake").withIndex("by_issue", (q) => q.eq("sentryIssueId", issueId)).first();
    if (seen) return "dup";
    const now = Date.now();
    const midnight = now - (now % DAY_MS);
    const claimed = await ctx.db.query("intake").withIndex("by_createdAt", (q) => q.gte("createdAt", midnight)).collect();
    const manual = await ctx.db.query("runs").withIndex("by_kind", (q) => q.eq("kind", "manual").gte("createdAt", midnight)).collect();
    if (claimed.length + manual.length >= dailyCap()) return "capped";
    await ctx.db.insert("intake", { sentryIssueId: issueId, title: title.slice(0, 200), createdAt: now });
    return "ok";
  },
});

export const note = internalMutation({
  args: { issueId: v.string(), runId: v.optional(v.id("runs")), note: v.optional(v.string()) },
  handler: async (ctx, { issueId, runId, note }) => {
    const row = await ctx.db.query("intake").withIndex("by_issue", (q) => q.eq("sentryIssueId", issueId)).first();
    if (row) await ctx.db.patch("intake", row._id, { runId, note });
  },
});

export function shaFromRelease(evt: unknown): string | null {
  const e = evt as { release?: string | { version?: string } | null; tags?: { key: string; value: string }[] } | null;
  const raw =
    (typeof e?.release === "string" ? e.release : e?.release?.version) ?? e?.tags?.find((t) => t.key === "release")?.value ?? "";
  const m = /^kintsugi-demo@([0-9a-f]{7,40})$/.exec(raw.trim());
  return m && SHA.test(m[1]) ? m[1] : null;
}

// The page attaches what the user submitted as Sentry context "inputs"; Sentry adds a "type" key.
export function inputsFromEvent(evt: unknown): string | undefined {
  const raw = (evt as { contexts?: { inputs?: Record<string, unknown> } } | null)?.contexts?.inputs;
  if (!raw || typeof raw !== "object") return undefined;
  const { type: _type, ...rest } = raw;
  const json = JSON.stringify(rest);
  return json === "{}" ? undefined : json.slice(0, 2000);
}

function sentryHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${process.env.SENTRY_AUTH_TOKEN ?? ""}` };
}

export const fromIssue = internalAction({
  args: { issueId: v.string(), title: v.string() },
  handler: async (ctx, { issueId, title }) => {
    const org = process.env.SENTRY_ORG;
    if (!org || !process.env.SENTRY_AUTH_TOKEN) {
      await ctx.runMutation(internal.intake.note, { issueId, note: "SENTRY_ORG or SENTRY_AUTH_TOKEN not set." });
      return;
    }
    const res = await fetch(
      `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/issues/${encodeURIComponent(issueId)}/events/latest/`,
      { headers: sentryHeaders() },
    );
    if (!res.ok) {
      await ctx.runMutation(internal.intake.note, { issueId, note: `Sentry latest event: HTTP ${res.status}.` });
      return;
    }
    const evt = (await res.json()) as { eventID?: string; id?: string };
    const error = fromSentryEvent(evt);
    const sha = shaFromRelease(evt);
    if (!error || !sha) {
      await ctx.runMutation(internal.intake.note, {
        issueId,
        note: !error ? "Event has no exception with a stack." : "Event release is not kintsugi-demo@<sha>.",
      });
      return;
    }
    // The demo DSN is public, so anyone can send an event with any release. Only run commits that are on the
    // demo repo's main branch; GitHub can also serve a fork's commit by sha, and that code must never run.
    const cmp = await fetch(`https://api.github.com/repos/${DEMO_REPO}/compare/${sha}...main`, {
      headers: { Authorization: `Bearer ${process.env.GITHUB_PR_TOKEN ?? ""}`, Accept: "application/vnd.github+json", "User-Agent": "kintsugi" },
    });
    const status = cmp.ok ? ((await cmp.json()) as { status?: string }).status : undefined;
    if (status !== "ahead" && status !== "identical") {
      await ctx.runMutation(internal.intake.note, { issueId, note: `Release ${sha.slice(0, 7)} is not on the demo repo's main branch.` });
      return;
    }
    const runId = await ctx.runMutation(internal.runs.create, {
      kind: "sentry",
      repo: DEMO_REPO,
      sha,
      title: title.slice(0, 200),
      error,
      sentryIssueId: issueId,
      sentryEventId: evt.eventID ?? evt.id,
      inputs: inputsFromEvent(evt),
    });
    await ctx.runMutation(internal.intake.note, { issueId, runId });
    await ctx.scheduler.runAfter(0, internal.pipeline.start, { runId });
  },
});

// Fallback when the Sentry plan has no internal-integration webhooks: list fresh unresolved issues.
export const poll = internalAction({
  args: {},
  handler: async (ctx) => {
    const { SENTRY_ORG: org, SENTRY_PROJECT: project, SENTRY_AUTH_TOKEN: token, SENTRY_CLIENT_SECRET: secret } = process.env;
    if (!org || !project || !token || secret) return; // webhook configured, or nothing to poll with
    const res = await fetch(
      `https://sentry.io/api/0/projects/${encodeURIComponent(org)}/${encodeURIComponent(project)}/issues/?query=is:unresolved&statsPeriod=24h`,
      { headers: sentryHeaders() },
    );
    if (!res.ok) return;
    const issues = (await res.json()) as { id: string; title: string; firstSeen: string }[];
    const since = Date.now() - 10 * 60 * 1000;
    for (const i of issues) {
      if (Date.parse(i.firstSeen) < since) continue;
      const r = await ctx.runMutation(internal.intake.claim, { issueId: i.id, title: i.title });
      if (r === "ok") await ctx.scheduler.runAfter(0, internal.intake.fromIssue, { issueId: i.id, title: i.title });
    }
  },
});
