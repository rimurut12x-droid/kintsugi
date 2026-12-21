# Hackathon log

- **Project:** Kintsugi
- **Event:** Build Break
- **What it does:** Turns a Sentry error into a failing test in a Daytona sandbox, lets a Mastra agent patch the source, and opens a PR only when that test goes red to green with no test that passed before now failing; scored on real fixed bugs against the maintainers' hidden tests.
- **Live app:** https://strong-owl-337.convex.site
- **Demo video:** https://youtu.be/Z_wUI9Ft_dw
- **Repo:** https://github.com/rimurut12x-droid/kintsugi
- **Frontend:** Convex static hosting
- **Convex deployment:** https://strong-owl-337.convex.cloud
- **Components:** @convex-dev/static-hosting
- **Partner stack:** convex, daytona, sentry, mastra
- **Convex features:** schema, indexes, queries, mutations, actions, internal functions, HTTP actions, scheduled functions, crons, realtime queries, registered component
- **Auth:** none
- **AI models:** deepseek/deepseek-v4-flash via OpenRouter
- **Started:** 2026-12-21T07:53:06Z
- **Last updated:** 2026-12-21T14:18:24Z

## Partner evidence

- **Convex:** runs, events, intake and bugs tables; realtime run list and run pages; scheduler chains the baseline, repro, patch and PR steps; signed Sentry webhook in an HTTP action; crons sweep stuck runs; static hosting serves the site and the demo app (`convex/schema.ts`, `convex/pipeline.ts`, `convex/http.ts`, `convex/crons.ts`, `convex/convex.config.ts`, `src/components/RunPage.tsx`)
- **Sentry:** issue webhook is the intake; event release names the commit and event context carries the user's inputs; server traces and error capture for Kintsugi itself; browser SDK on the demo app and the site (`convex/intake.ts`, `core/sentrySig.ts`, `convex/telemetry.ts`, `src/main.tsx`)
- **Daytona:** one sandbox per run for clone, install, baseline and every agent tool call; also used to replay 234 candidate bugs for the backtest (`convex/sandbox.ts`, `convex/tools.ts`, `scripts/backtest/verify.ts`)
- **Mastra:** repro agent and patch agent with list, read, write and run-tests tools and a write guard (`convex/agent.ts`, `convex/tools.ts`, `core/guard.ts`)

## Log

### 2026-12-21 - b644f9e
Wrote the design and implementation plan: Sentry error in, failing test, patch, PR only on a proven red-to-green, and a backtest on real fixed bugs scored with the maintainers' hidden tests (`docs/superpowers/specs/`, `docs/superpowers/plans/`).

### 2026-12-21 - 5323ee4
Pure core logic with tests: stack parsing and repro matching, write guard, verdict rules. Convex run schema with live queries and a stuck-run sweep; sandbox tools that refuse writes outside the allowed files (`core/`, `convex/schema.ts`, `convex/runs.ts`, `convex/tools.ts`).

### 2026-12-21 - 1d9b54e
Reproduce, patch and verdict pipeline on the Convex scheduler; verified PRs through the GitHub API; Sentry intake with HMAC signature check, per-issue dedupe and a daily cap (`convex/pipeline.ts`, `convex/github.ts`, `convex/http.ts`, `convex/intake.ts`).

### 2026-12-21 - bc0675d
Replays errors with the user's real inputs from the Sentry event, reads browser source-map frames, keeps final newlines in PR files, and adds live run pages. First live loop on the demo app: click, Sentry, run, PR in about a minute (`convex/agent.ts`, `core/stack.ts`, `scripts/sync-demo.mjs`, `src/components/RunPage.tsx`).

### 2026-12-21 - a3ede19
Backtest: searched 65 repos for merged bug-fix PRs, replayed 234 candidates in Daytona, and locked the 12 whose own tests crash from source code before the fix and pass after it. Backtest runs get only the error; after a fix, the maintainers' tests from the real PR are checked out and run (`scripts/backtest/`, `backtest/bugs.lock.json`, `convex/backtest.ts`).

### 2026-12-21 - 227f23a
v1 on production: 3 of 12 fixed, 1 green but wrong. Fixed three general pipeline faults found in the v1 runs (frame matching across receivers, telling the agent when its repro passes, logging refused writes), then re-ran all 12: 5 of 12 fixed, 0 green but wrong. Both runs are published (`docs/BACKTEST.md`, `backtest/results-v1.json`).

### 2026-12-21 - 5ff240a
Deployed to production with the site and demo app on Convex static hosting and the Sentry webhook pointed at production; a live demo error became a fixed run and a PR on the demo repo (`README.md`).

### 2026-12-21 - 7a49c39
Fixed the findings of a whole-branch review: the patch agent can no longer write gitignored paths (such as `node_modules`) or through symlinks, the repro commit holds only the repro file, new source files are guarded and carried in the PR, a test file that fails to load counts as a failure, and live runs start only from commits on the demo repo's `main` branch. Checked that none of the five backtest fixes wrote outside tracked source files (`convex/tools.ts`, `convex/pipeline.ts`, `core/failures.ts`, `convex/intake.ts`).
