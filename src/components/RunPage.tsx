import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { duration, shortSha, STATUS_LABEL, utcDateTime, VERDICT_LABEL, verdictClass, type Verdict } from "../lib/format";
import { Nav } from "./Hero";
import { Timeline } from "./Timeline";

function Diff({ text }: { text: string }) {
  return (
    <pre className="diff">
      {text.split("\n").map((line, i) => {
        const cls = line.startsWith("+++") || line.startsWith("---") ? "d-file"
          : line.startsWith("+") ? "d-add" : line.startsWith("-") ? "d-del" : line.startsWith("@@") ? "d-hunk" : "";
        return <span key={i} className={cls}>{line + "\n"}</span>;
      })}
    </pre>
  );
}

function Log({ title, tone, text }: { title: string; tone: "red" | "green"; text?: string }) {
  return (
    <div className={`proof proof-${tone}`}>
      <h4><i className="dot" /> {title}</h4>
      <pre className="excerpt">{text ?? "Not run yet."}</pre>
    </div>
  );
}

function prettyInputs(json?: string): [string, string][] {
  if (!json) return [];
  try {
    return Object.entries(JSON.parse(json) as Record<string, unknown>).map(([k, v]) => [k, String(v)]);
  } catch {
    return [];
  }
}

export function RunPage({ id }: { id: string }) {
  const data = useQuery(api.runs.get, { id });
  return (
    <>
      <header className="hero"><Nav /></header>
      <main className="run-page">
        {data === undefined ? (
          <p className="muted">Loading…</p>
        ) : data === null ? (
          <div className="panel">
            <h2>Run not found</h2>
            <p className="muted">This link does not match a run. <a href="/#runs">See recent runs</a>.</p>
          </div>
        ) : (
          <RunBody run={data.run} events={data.events} />
        )}
      </main>
    </>
  );
}

type RunData = NonNullable<ReturnType<typeof useQuery<typeof api.runs.get>>>;

function RunBody({ run, events }: RunData) {
  const busy = run.status !== "done";
  const cls = verdictClass(run.status, run.verdict as Verdict);
  const inputs = prettyInputs(run.inputs);
  const top = run.error.frames.find((f) => /\.\w+$/.test(f.file) && !/^[<[]/.test(f.file));
  return (
    <article className="run">
      <div className="run-head">
        <div>
          <p className="eyebrow">{run.kind} run · {utcDateTime(run.createdAt)}</p>
          <h1 className="run-h1">{run.error.type}: {run.error.message}</h1>
          <p className="muted mono small">
            <a href={`https://github.com/${run.repo}/tree/${run.sha}`}>{run.repo}@{shortSha(run.sha)}</a>
            {top ? ` · thrown in ${top.fn ?? "?"} (${top.file}:${top.line ?? "?"})` : ""}
          </p>
        </div>
        <span className={`verdict ${cls}`}>
          <i className="dot" />
          {busy ? STATUS_LABEL[run.status] : VERDICT_LABEL[run.verdict ?? "infra"]}
        </span>
      </div>

      {run.message && <p className="run-message">{run.message}</p>}

      <dl className="facts">
        <div><dt>Attempts</dt><dd>{run.attempt}</dd></div>
        <div><dt>Tokens</dt><dd>{run.tokens.toLocaleString("en-US")}</dd></div>
        <div><dt>Time</dt><dd>{duration(run.startedAt, run.finishedAt) || (busy ? "running" : "-")}</dd></div>
        <div><dt>Pull request</dt><dd>{run.prUrl ? <a href={run.prUrl}>#{run.prUrl.split("/").pop()}</a> : busy ? "pending" : "none"}</dd></div>
      </dl>

      {inputs.length > 0 && (
        <div>
          <h3 className="h3">What the user submitted</h3>
          <dl className="inputs mono">
            {inputs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </div>
      )}

      <Timeline events={events} busy={busy} />

      <div>
        <h3 className="h3">The proof</h3>
        <div className="proofs">
          <Log title="Red before the patch" tone="red" text={run.redLog} />
          <Log title="Green after the patch" tone="green" text={run.greenLog} />
        </div>
      </div>

      {run.diff && (
        <div>
          <h3 className="h3">The patch</h3>
          <Diff text={run.diff} />
        </div>
      )}
    </article>
  );
}
