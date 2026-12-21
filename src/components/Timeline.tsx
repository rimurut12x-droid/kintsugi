import { utcTime } from "../lib/format";

type Event = { _id: string; t: number; phase: string; text: string };

const PHASE_LABEL: Record<string, string> = { baseline: "Baseline", repro: "Repro", patch: "Patch", verdict: "Verdict", pr: "PR" };

export function Timeline({ events, busy }: { events: Event[]; busy: boolean }) {
  return (
    <div className="log">
      <div className="log-head">
        <span>Timeline (UTC)</span>
        <span>{events.length} {events.length === 1 ? "event" : "events"}</span>
      </div>
      <ol className="log-body">
        {events.map((e) => (
          <li key={e._id} className={`log-line ph-${e.phase}`}>
            <time>{utcTime(e.t)}</time>
            <b>{PHASE_LABEL[e.phase] ?? e.phase}</b>
            <span>{e.text}</span>
          </li>
        ))}
        {busy && <li className="log-line is-waiting"><time /><b /><span>Working…</span></li>}
      </ol>
    </div>
  );
}
