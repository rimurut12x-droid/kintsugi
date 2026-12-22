export function Nav() {
  return (
    <nav className="nav">
      <a className="wordmark" href="/">
        <span className="mark" aria-hidden />
        Kintsugi
      </a>
      <div className="nav-links">
        <a href="/#runs">Runs</a>
        <a href="/#backtest">Backtest</a>
        <a href="https://github.com/rimurut12x-droid/kintsugi">GitHub</a>
      </div>
    </nav>
  );
}

const STEPS = [
  ["Error in", "Sentry reports a crash from the live app, tagged with the exact commit it ran."],
  ["Red test", "An agent in a Daytona sandbox writes a test that throws the same error with the user's real inputs."],
  ["Patch", "A second agent edits the source only. Tests, config and lockfiles are locked."],
  ["Proven PR", "A PR opens only if that test turns green and no test that passed before fails."],
] as const;

export function Hero() {
  return (
    <header className="hero">
      <Nav />
      <div className="hero-body" id="top">
        <h1>Errors in. Proven fixes out.</h1>
        <p className="lede">
          Kintsugi turns a Sentry error into a failing test, patches the code in a Daytona sandbox, and opens a PR only
          when that test goes from red to green.
        </p>
        <div className="hero-actions">
          <a className="btn btn-primary" href="/demo/index.html">Try it: break the demo app</a>
          <a className="btn btn-ghost" href="#runs">Watch recent runs</a>
          <a className="btn btn-ghost" href="https://youtu.be/Z_wUI9Ft_dw" target="_blank" rel="noreferrer">Watch the demo video</a>
        </div>
      </div>
      <ol className="steps">
        {STEPS.map(([name, text], i) => (
          <li key={name}>
            <span className="step-n">{String(i + 1).padStart(2, "0")}</span>
            <strong>{name}</strong>
            <span className="muted">{text}</span>
          </li>
        ))}
      </ol>
    </header>
  );
}
