import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { ago, shortSha, STATUS_LABEL, VERDICT_LABEL, verdictClass, type Verdict } from "../lib/format";

function useNow(ms = 5000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function RunList() {
  const runs = useQuery(api.runs.recent);
  const now = useNow();
  return (
    <section className="section" id="runs">
      <div className="section-head">
        <p className="eyebrow">Live</p>
        <h2>Recent runs</h2>
        <p className="muted">
          Every error from the <a href="/demo/index.html">demo app</a> lands here within seconds. Open one to watch it
          move from red to green.
        </p>
      </div>
      {runs === undefined ? (
        <p className="muted">Loading…</p>
      ) : runs.length === 0 ? (
        <p className="muted">No runs yet. Break the demo app to start one.</p>
      ) : (
        <ul className="runs">
          {runs.map((r) => {
            const cls = verdictClass(r.status, r.verdict as Verdict);
            return (
              <li key={r._id}>
                <a className="run-row" href={`/run/${r._id}`}>
                  <span className={`run-state ${cls}`}>
                    <i className="dot" />
                    {r.status === "done" ? VERDICT_LABEL[r.verdict ?? "infra"] : STATUS_LABEL[r.status]}
                  </span>
                  <span className="run-title">{r.title}</span>
                  <span className="run-meta mono">
                    {r.repo.split("/")[1]}@{shortSha(r.sha)} · {r.kind}
                    {r.attempt > 0 ? ` · attempt ${r.attempt}` : ""}
                  </span>
                  <span className="run-when">{ago(r.createdAt, now)}</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
