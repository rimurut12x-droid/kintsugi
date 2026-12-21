import data from "../data/backtest.json";

type Row = { id: string; repo: string; title: string; verdict: string };
type Report = { status: "pending" } | {
  status: "done"; date: string; model: string; total: number; fixed: number; fixedWrong: number; notFixed: number;
  noRepro: number; infra: number; tokens: number; rows: Row[];
};

const pct = (n: number, d: number) => (d === 0 ? "0%" : `${Math.round((100 * n) / d)}%`);

export function Backtest() {
  const r = data as Report;
  return (
    <section className="section" id="backtest">
      <div className="section-head">
        <p className="eyebrow">Backtest</p>
        <h2>Measured on bugs real people already fixed</h2>
        <p className="muted">
          Each bug is replayed at the commit before its human fix. Kintsugi sees only the error. A fix counts only if the
          maintainers' own regression test, hidden from the agent, also passes.
        </p>
      </div>
      {r.status !== "done" ? (
        <p className="panel muted">The backtest has not run yet. Numbers appear here once it has, and not before.</p>
      ) : (
        <>
          <div className="stats">
            <div className="stat"><span className="stat-num">{pct(r.fixed, r.total)}</span><span className="stat-label">fixed, hidden test passes ({r.fixed}/{r.total})</span></div>
            <div className="stat"><span className="stat-num">{r.fixedWrong}</span><span className="stat-label">green but wrong (hidden test fails)</span></div>
            <div className="stat"><span className="stat-num">{r.notFixed + r.noRepro}</span><span className="stat-label">no PR opened</span></div>
            <div className="stat"><span className="stat-num">{r.infra}</span><span className="stat-label">infra errors, not scored</span></div>
          </div>
          <p className="small muted">Run {r.date} with {r.model}, {r.tokens.toLocaleString("en-US")} tokens in total.</p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Bug</th><th>Repo</th><th>Verdict</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.id} className={row.verdict === "fixed" ? "" : "is-miss"}>
                    <td>{row.title}</td><td className="mono">{row.repo}</td>
                    <td className={`v-${row.verdict}`}><i className="dot" /> {row.verdict.replace("_", " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
