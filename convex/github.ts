"use node";
// Opens the PR through the GitHub Git Data API. No git credentials ever enter the sandbox.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { prBody, prTitle } from "../core/prBody";
import { captureError } from "./telemetry";

export const ALLOWED_REPO = "rimurut12x-droid/kintsugi-demo";
const API = "https://api.github.com/repos/";

async function gh<T>(path: string, method = "GET", body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_PR_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "kintsugi",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as T };
}

function must<T>(r: { status: number; json: T }, what: string): T {
  if (r.status >= 300) throw new Error(`GitHub ${what} failed with ${r.status}: ${JSON.stringify(r.json).slice(0, 200)}`);
  return r.json;
}

export const openPr = internalAction({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.runQuery(internal.runs.getInternal, { id: runId });
    if (!run || run.verdict !== "fixed" || run.prUrl || !run.files?.length) return;
    if (run.repo !== ALLOWED_REPO) {
      await ctx.runMutation(internal.events.log, { runId, phase: "pr", text: `No PR: ${run.repo} is not a repo Kintsugi may write to.` });
      return;
    }
    try {
      const r = run.repo;
      const repo = must(await gh<{ default_branch: string }>(r), "repo");
      const base = must(await gh<{ object: { sha: string } }>(`${r}/git/ref/heads/${repo.default_branch}`), "base ref").object.sha;
      const tree = [];
      for (const f of run.files) {
        const blob = must(await gh<{ sha: string }>(`${r}/git/blobs`, "POST", { content: Buffer.from(f.content).toString("base64"), encoding: "base64" }), "blob");
        tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
      }
      const t = must(await gh<{ sha: string }>(`${r}/git/trees`, "POST", { base_tree: base, tree }), "tree");
      const message = `${prTitle(run)}\n\nAdds a test that reproduces the production error and the source fix that makes it pass.`;
      const commit = must(await gh<{ sha: string }>(`${r}/git/commits`, "POST", { message, tree: t.sha, parents: [base] }), "commit");
      let branch = `kintsugi/${runId}`;
      let ref = await gh(`${r}/git/refs`, "POST", { ref: `refs/heads/${branch}`, sha: commit.sha });
      if (ref.status === 422) {
        branch = `${branch}-2`;
        ref = await gh(`${r}/git/refs`, "POST", { ref: `refs/heads/${branch}`, sha: commit.sha });
      }
      must(ref, "branch");
      const site = process.env.KINTSUGI_SITE_URL ?? process.env.CONVEX_SITE_URL ?? "";
      const org = process.env.SENTRY_ORG;
      const sentryIssueUrl = run.sentryIssueId && org ? `https://${org}.sentry.io/issues/${run.sentryIssueId}/` : undefined;
      const pr = must(await gh<{ html_url: string }>(`${r}/pulls`, "POST", {
        title: prTitle(run), head: branch, base: repo.default_branch, body: prBody(run, { site, sentryIssueUrl }),
      }), "pull request");
      await ctx.runMutation(internal.runs.patch, { id: runId, prUrl: pr.html_url });
      await ctx.runMutation(internal.events.log, { runId, phase: "pr", text: `Opened ${pr.html_url}` });
    } catch (e) {
      await captureError(e);
      await ctx.runMutation(internal.events.log, { runId, phase: "pr", text: `Could not open the PR: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500) });
    }
  },
});
