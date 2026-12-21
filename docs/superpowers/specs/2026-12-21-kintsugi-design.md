# Kintsugi: design

Date: 2026-12-21 (UTC)
Event: Build Break week 2 (buildbreak.sh). Week 2 opens 2026-12-21 17:00 UTC and closes 2026-12-28 07:59 UTC.

## Intent

A production error arrives in Sentry. Kintsugi reproduces it in a Daytona sandbox as a failing test, lets an agent patch the code, and opens a pull request only when that test goes from red to green and the existing suite stays green. The repair is shown, not hidden: the PR carries the red run, the green run and the full log.

Kintsugi is the Japanese craft of mending broken pottery with gold so the crack stays visible. The name says what the product does: fix the break, and show the seam.

Why it can win: the pattern comes from winners we studied. Airlock (Fly.io, 1st) made the host's sandbox the whole product. Guardian (Agentware partner prize) proved each fix by re-running the tests. Build Break judges check that the partner stack is used for real. Here Sentry, Daytona and Mastra are each load-bearing, and Convex carries all state and the live view.

## Goals

- Sentry error in, verified PR (or an honest "could not reproduce" / "could not fix") out, with no human in the loop.
- Every step visible live: reproduce, patch attempt N, test runs, verdict.
- A backtest on real, already-fixed bugs from public repos, reporting a measured fix rate. The number is whatever the run produces. Nothing is claimed before it is measured.
- A live demo: a small demo app we own, deployed, that throws real errors into Sentry, which Kintsugi then fixes by PR on the demo app's public repo.

## Non-goals

- Not a general coding agent. Input is one error with a stack trace. Output is one PR.
- No auto-merge. A human merges.
- No support for monorepos, private repos or non-JS stacks in v1. Node/TypeScript repos with an npm test script only.
- No user accounts in v1. One configured project (the demo app) plus the backtest.

## Anti-goals (failure even if it "works")

- A PR whose test was green before the patch (that proves nothing). The reproduce step must show red first, or the run stops with "could not reproduce".
- A patch that edits or deletes tests to go green. Test files written by the reproduce step are locked; existing tests must not be modified by the patch.
- Any fabricated or rounded-up number in the README, video or site.
- Spending money beyond the existing OpenRouter balance (about $2.33 left on 2026-12-21). See Constraints.

## Constraints

- Public text: English only, times in UTC only.
- Build Break rules: app new since 2026-12-14, live URL, public GitHub repo, Convex plus at least one partner, `hackathon.md` build log in the Build Break skill format. One submission per week.
- Stack: Convex (state, actions, scheduler, crons, live queries, static hosting as in Theseus), Daytona (sandboxes), Sentry (error source via webhook or API, plus Sentry on Kintsugi itself), Mastra (agent loop). Partner use must be visible in code paths a judge can find.
- LLM: OpenRouter key from PinBump, copied into `.env.local` without printing. Balance is about $2.33. Use a cheap coding model (for example DeepSeek V3 or Qwen3 Coder via OpenRouter), not gpt-4.1. Hard cap per run on tokens and attempts. Fallback: a free Google AI Studio (Gemini) key the user pastes.
- No upfront capital: no paid tiers, no top-ups.
- Secrets only in `.env.local` and Convex env. Never in chat, commits or logs.
- Convex actions are capped at 10 minutes; reuse the time-budget and sweep pattern from Theseus (`core/budget.ts`, a cron that fails stuck runs).
- Commits via `/tmp/gc.sh`, GitHub owner `rimurut12x-droid`, push with a repo-scoped deploy key.

## How it works (decided)

1. **Intake.** A Sentry event for the demo project reaches Convex (Sentry internal integration webhook into a Convex HTTP action, or a Convex cron polling the Sentry API if webhooks are not available on the free plan). A run row is created with the error title, stack trace, release (commit SHA) and repo.
2. **Reproduce.** A Daytona sandbox clones the repo at that commit, installs, and runs the existing suite as a baseline. The agent writes one new test that should trigger the error from the stack trace. The run continues only if that test fails with an error matching the Sentry error (same exception type and a matching top in-repo frame). Otherwise: verdict "could not reproduce".
3. **Patch.** The agent edits non-test source files only, then the sandbox runs the new test and the full suite. Up to N attempts (default 3), each fed the previous failure output.
4. **Verdict.** Fixed (new test red then green, suite no worse than baseline), could not fix, could not reproduce, or infrastructure error (Sentry event ID attached).
5. **PR.** On "fixed", open a PR on the repo with the patch, the new test, and a body holding the red run, the green run and links back to the Kintsugi run page.
6. **Live page.** Convex live queries show the run timeline step by step, plus a list of past runs.

## Backtest (decided shape)

- Source: real bugs from public Node/TypeScript repos where a fix commit added or changed a test that fails on the parent commit and passes on the fix. Same "locked historical record" spirit as the Theseus backtest.
- For each bug: check out the parent commit, give Kintsugi only the error (message plus stack trace produced by running the fix's test on the parent), hide the fix, run the pipeline.
- Scoring: "fixed" counts only if the hidden test from the real fix also passes on Kintsugi's patch. Report fixed / could not fix / could not reproduce / infra, with every case listed in `docs/BACKTEST.md`.
- Size: as many bugs as the LLM budget allows, target 20 or more. The budget cap decides the size, not the result.

## Calls made after the builder check (author's calls, check them)

- **PR auth.** A deploy key can push but cannot open a PR. Kintsugi pushes a branch with the demo repo's deploy key and opens the PR through the GitHub REST API with a fine-grained personal access token scoped to the demo repo only (Pull requests: write, Contents: write). The user creates the token and pastes it into `.env.local` as `GITHUB_PR_TOKEN`. It is set in Convex env from there and never printed.
- **Cadence.** Kintsugi listens to Sentry for the demo project only, all week, with a daily cap on runs (default 10) and PRs only on the demo repo. Backtest runs are started by hand. No PR is ever opened on a repo we do not own.
- **Demo errors on demand.** The demo app ships with real bugs in its code. Its page has plain controls (for example "split the bill", "parse this date") whose normal use with certain inputs hits those bugs. Pressing them in the recording throws the real error into Sentry. No fake "throw" endpoint.

## Left to the builder

- Which bugs make up the backtest set, and how they are found.
- Exact OpenRouter model, token caps and attempt count, within the budget.
- Webhook versus polling for Sentry intake.
- The demo app (small, Node, with a few real bugs that throw in production).
- UI layout. Follow the clean Theseus and Canary style: light, one idea per section, real screenshots of real runs.
