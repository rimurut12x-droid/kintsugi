const PARTNERS = [
  ["Sentry", "The intake. An issue webhook starts every run, and the event's release names the exact commit. Kintsugi also traces its own pipeline in Sentry."],
  ["Daytona", "A clean, throwaway sandbox per run: clone at that commit, install, run the suite, then let the agents read, write and test inside it."],
  ["Mastra", "Runs the two agents (repro, then patch) with four tools: list, read, write and run tests. Writes outside the allowed files are refused."],
  ["Convex", "Holds every run and event, streams them to this page live, chains the long steps with the scheduler, verifies the webhook, and hosts this site."],
] as const;

export function Partners() {
  return (
    <section className="section" id="partners">
      <div className="section-head">
        <p className="eyebrow">Built with</p>
        <h2>Load-bearing partners</h2>
      </div>
      <ul className="partners">
        {PARTNERS.map(([name, role]) => (
          <li key={name}><strong>{name}</strong><span>{role}</span></li>
        ))}
      </ul>
    </section>
  );
}
