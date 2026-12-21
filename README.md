# Kintsugi

**Errors in. Proven fixes out.**

A crash lands in Sentry. Kintsugi reproduces it as a failing test in a Daytona sandbox, lets a Mastra agent patch the source, and opens a pull request only if that test went from red to green and no test that passed before now fails. Every step streams live from Convex.

- **Live app:** https://strong-owl-337.convex.site
- **Demo video:** https://youtu.be/Z_wUI9Ft_dw
- **Break the demo app:** https://strong-owl-337.convex.site/demo/index.html
- **Demo repo (where the PRs land):** https://github.com/rimurut12x-droid/kintsugi-demo
- **Backtest report:** [docs/BACKTEST.md](docs/BACKTEST.md)
- **Build log:** [hackathon.md](hackathon.md)
- Built for [Build Break](https://buildbreak.sh) week 2.

## How it works

1. **Error in.** The demo app (Tally, three small money helpers with three real bugs) reports a crash to Sentry. The event's release names the exact commit, and the user's real inputs ride along in the event context.
2. **Intake.** Sentry's issue webhook hits a Convex HTTP action. It checks the HMAC signature, drops duplicates, and applies a daily cap (10 runs per UTC day by default, `KINTSUGI_DAILY_RUNS`).
3. **Baseline.** A Daytona sandbox clones the repo at that commit, installs, and runs the whole test suite.
4. **Red test.** A repro agent writes one new test file that calls the code with the user's real inputs. The test must fail, its output must show the same error type, and its stack must pass through the same file and function as the innermost app frame of the production stack trace. A test that changes any tracked file does not count. Otherwise the run stops as *not reproduced* and nothing is changed.
5. **Patch.** A second agent may edit source files only. Tests, config, lockfiles, gitignored paths (such as `node_modules`) and paths through symlinks are refused. It gets up to 3 attempts and a token budget (`KINTSUGI_RUN_TOKENS`, 400,000 by default).
6. **Proven PR.** The repro test must pass and the suite must be no worse than the baseline (a test file that no longer loads counts as a new failure). Live runs only start from commits on the demo repo's `main` branch. Only then does Kintsugi open a PR with the patch and the new test, through the GitHub API.

| Verdict | Meaning |
|---|---|
| Fixed | The new test went red to green and no test that passed before fails. A PR is opened. |
| Not fixed | Reproduced, but no patch passed within 3 attempts or the budget. No PR. |
| Not reproduced | No test failed with the production error through the same function. No PR. |
| Infra error | Sandbox or provider failure. Never shown as fixed. |

## Does it work? The backtest

A green test written by the same agent that wrote the fix proves little. So Kintsugi was scored on bugs real maintainers already fixed, against **their** tests.

12 crash bugs from merged bug-fix PRs in public Node libraries (express, express-session, fs-extra, winston, yargs, js-yaml, yaml, picomatch, luxon) were kept only if the PR's own tests crash before the fix with an error thrown from source code and pass after it (234 candidates replayed). The list was locked in [`backtest/bugs.lock.json`](backtest/bugs.lock.json) before any scoring. Kintsugi got the error and the code at the commit before the fix. Nothing else: no PR title, no fix, no tests from the PR.

A bug counts as fixed only if Kintsugi's own gate passed **and** the maintainers' regression tests, never shown to the agent, pass on Kintsugi's patch.

Result on the production deployment (2026-12-21, UTC, `deepseek/deepseek-v4-flash`):

| | v1 | v2 |
|---|---|---|
| Fixed (hidden maintainer tests pass) | 3 | **5 of 12** |
| Green on Kintsugi's test, but hidden test fails | 1 | **0** |
| Not fixed | 2 | 3 |
| Not reproduced | 5 | 4 |
| Infra errors | 1 | 0 |

Between v1 and v2, three general pipeline faults were fixed, none specific to a bug in the set: frame matching compared `Foo.bar` and `bar` as different functions, the agent was not told when its repro test passed, and refused writes were not logged. v2 used 1,731,567 tokens. Every bug, verdict and run link: [docs/BACKTEST.md](docs/BACKTEST.md).

## Partners

| Partner | What it does in Kintsugi | Code |
|---|---|---|
| **Sentry** | The intake: the issue webhook starts every run, the release names the commit, and the event carries the inputs. Kintsugi also traces its own pipeline and captures its own errors. Browser SDK on the demo app and the site. | `convex/http.ts`, `convex/intake.ts`, `core/sentrySig.ts`, `convex/telemetry.ts` |
| **Daytona** | One clean, throwaway sandbox per run: clone, install, baseline, then every agent tool call runs inside it. | `convex/sandbox.ts`, `convex/pipeline.ts` |
| **Mastra** | Runs the repro agent and the patch agent with four tools (list, read, write, run tests) and a write guard. | `convex/agent.ts`, `convex/tools.ts`, `core/guard.ts` |
| **Convex** | Stores runs and events and streams them live; chains the long steps with the scheduler; verifies the webhook in an HTTP action; crons sweep stuck runs; hosts the site and the demo app with the static hosting component. | `convex/`, `src/` |

## Run it yourself

```bash
npm install
npx convex dev
```

Set these in the Convex dashboard: `OPENROUTER_API_KEY`, `DAYTONA_API_KEY`, `GITHUB_PR_TOKEN` (fine-grained, contents and pull requests on the target repo), `SENTRY_AUTH_TOKEN`, `SENTRY_CLIENT_SECRET`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_DSN`. Point a Sentry internal integration's issue webhook at `https://<deployment>.convex.site/api/sentry`.

```bash
npm test
node --env-file=.env.local scripts/sync-demo.mjs
npx @convex-dev/static-hosting upload --build --prod
```

## Limits

- Node projects only, and live runs target the demo repo only.
- A cheap model (`deepseek/deepseek-v4-flash` through OpenRouter) keeps each run to cents. A stronger model would likely fix more.
- The backtest is small (12 bugs) and only covers crashes with a stack trace, not wrong output.
- "Fixed" means the gate passed. It is still a PR for a human to review, not an auto-merge.

## License

MIT
