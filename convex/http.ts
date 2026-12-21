import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { verifySentry } from "../core/sentrySig";

// App routes live under /api (see convex.config.ts); the static site owns the root.
const http = httpRouter();

type IssueHook = { action?: string; data?: { issue?: { id?: string; title?: string; project?: { slug?: string } } } };

http.route({
  path: "/sentry",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const body = await req.text();
    const ok = await verifySentry(body, req.headers.get("sentry-hook-signature") ?? "", process.env.SENTRY_CLIENT_SECRET ?? "");
    if (!ok) return new Response("bad signature", { status: 401 });

    let hook: IssueHook;
    try {
      hook = JSON.parse(body) as IssueHook;
    } catch {
      return new Response("bad json", { status: 400 });
    }
    const issue = hook.data?.issue;
    if (req.headers.get("sentry-hook-resource") !== "issue" || hook.action !== "created" || !issue?.id)
      return new Response("ignored", { status: 202 });
    if (issue.project?.slug !== process.env.SENTRY_PROJECT) return new Response("other project", { status: 202 });

    const title = issue.title ?? "Sentry issue";
    const r = await ctx.runMutation(internal.intake.claim, { issueId: String(issue.id), title });
    if (r === "dup") return new Response("already seen", { status: 200 });
    if (r === "capped") return new Response("daily cap reached", { status: 429 });
    await ctx.scheduler.runAfter(0, internal.intake.fromIssue, { issueId: String(issue.id), title });
    return new Response("accepted", { status: 202 });
  }),
});

export default http;
