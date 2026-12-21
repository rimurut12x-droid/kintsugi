# Backtest

Run on 2026-12-21 (UTC) with `deepseek/deepseek-v4-flash`. Bugs locked 2026-12-21T10:40:27Z.

Each bug is a merged bug-fix PR from a public library. It was kept only if the PR's own tests, run at the commit before the fix,
crash with an error thrown from source code, and pass once the fix is applied (`scripts/backtest/verify.ts`).
Kintsugi gets that error and the code at the commit before the fix. Nothing else: no PR title, no fix, no tests from the PR.

A bug counts as **fixed** only if Kintsugi's own repro test went red to green, no test that passed before fails,
**and** the maintainers' regression tests from the real fix, never shown to the agent, pass on Kintsugi's patch.

**5 of 12 fixed.** 0 went green on Kintsugi's test but failed the hidden test.
3 not fixed, 4 not reproduced (no PR would open for either), 0 infra errors. 1,731,567 tokens in total.

| Bug | Error | Verdict | v1 verdict | Attempts | Tokens | Run |
| --- | --- | --- | --- | --- | --- | --- |
| [eemeli/yaml#29](https://github.com/eemeli/yaml/pull/29) | `TypeError: Cannot read properties of null (reading 'value')` | not fixed | infra error | 3 | 245,301 | [open](https://strong-owl-337.convex.site/run/jh71d73r7p937eyq54ekh2nbqh8mha48) |
| [expressjs/express#5555](https://github.com/expressjs/express/pull/5555) | `TypeError: loc.toLowerCase is not a function` | not reproduced | not reproduced | 0 | 32,888 | [open](https://strong-owl-337.convex.site/run/jh70fwc3wbg18e21z9ep9nvwrs8mg6dg) |
| [expressjs/session#649](https://github.com/expressjs/session/pull/649) | `TypeError: Cannot set property data of #<Object> which has only a getter` | fixed | fixed | 1 | 83,215 | [open](https://strong-owl-337.convex.site/run/jh7bvywvrc7rars68h1zy0z18h8mgq2k) |
| [jprichardson/node-fs-extra#1060](https://github.com/jprichardson/node-fs-extra/pull/1060) | `Error: Cannot copy '/tmp/fs-extra/copy-symlink-same-target/target' to a subdirectory of itself, '/tmp/fs-extra/copy-symlink-same-target/targ` | fixed | not fixed | 1 | 120,262 | [open](https://strong-owl-337.convex.site/run/jh7fm4z3sh0cncspzw8t43fw8x8mgb6p) |
| [jprichardson/node-fs-extra#1064](https://github.com/jprichardson/node-fs-extra/pull/1064) | `Error: ENOENT: no such file or directory, stat '../target-1038'` | not fixed | not reproduced | 2 | 407,737 | [open](https://strong-owl-337.convex.site/run/jh76y6kh7aetxp02g9h3n6nmmh8mhs26) |
| [jprichardson/node-fs-extra#955](https://github.com/jprichardson/node-fs-extra/pull/955) | `TypeError: Cannot read properties of undefined (reading 'overwrite')` | not reproduced | not reproduced | 0 | 19,340 | [open](https://strong-owl-337.convex.site/run/jh78bhqvcetz3rx4xb6s3reg718mh0j2) |
| [micromatch/picomatch#144](https://github.com/micromatch/picomatch/pull/144) | `TypeError: output.startsWith is not a function` | not reproduced | not reproduced | 0 | 77,369 | [open](https://strong-owl-337.convex.site/run/jh75kya75hwsse2shkjyadwc298mh4fg) |
| [moment/luxon#138](https://github.com/moment/luxon/pull/138) | `TypeError: Cannot read properties of null (reading '1')` | not reproduced | not reproduced | 0 | 56,787 | [open](https://strong-owl-337.convex.site/run/jh73nja3246r2cdppgesv07kvn8mg1f1) |
| [nodeca/js-yaml#751](https://github.com/nodeca/js-yaml/pull/751) | `YAMLException: missing indentation for block scalar (2:1)` | not fixed | not fixed | 1 | 407,259 | [open](https://strong-owl-337.convex.site/run/jh70dgxg77sph7wgfqj3tyzav58mh4s0) |
| [winstonjs/winston#1961](https://github.com/winstonjs/winston/pull/1961) | `TypeError: Cannot destructure property 'message' of 'err' as it is undefined.` | fixed | fixed | 1 | 67,016 | [open](https://strong-owl-337.convex.site/run/jh773vwc3nfka7ytdg13d2147n8mh7qe) |
| [winstonjs/winston#2208](https://github.com/winstonjs/winston/pull/2208) | `TypeError: Cannot destructure property 'message' of 'err' as it is undefined.` | fixed | fixed | 1 | 95,764 | [open](https://strong-owl-337.convex.site/run/jh7ek21xmpex7v53mj8hf2djbs8mhcjf) |
| [yargs/yargs#1376](https://github.com/yargs/yargs/pull/1376) | `TypeError: config.hasOwnProperty is not a function` | fixed | green, but hidden test fails | 1 | 118,629 | [open](https://strong-owl-337.convex.site/run/jh74htzkck00rv2jbx2y900kjd8mgfbs) |

## Run history

**v1** (same 12 bugs, same model): 3 fixed, 1 green but wrong, 2 not fixed, 5 not reproduced, 1 infra errors.
Reading the v1 runs showed three pipeline faults. None is specific to a bug in this set:

- The check that a repro crashes in the same function as production compared names like `Foo.bar` and `bar` as different. It now compares base names.
- When the agent's repro test passed (for example, it caught the error itself), the agent was not told. `run_tests` now says the test must fail.
- Writes the agent was not allowed to make were refused silently. They are now logged on the run's timeline.

The table above is the run after those fixes (**v2**). v1 results are kept in `backtest/results-v1.json`.
