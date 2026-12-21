// Phase B of the backtest: replay each candidate in a Daytona sandbox and lock the ones that behave like a production crash.
// Kept only if the fix PR's own tests, run at the parent commit, crash with an error thrown from source,
// and the same tests pass once the PR's source changes are applied.
// Usage: npx tsx --env-file=.env.local scripts/backtest/verify.ts [maxLocked=30]
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { closeBox, exec, openBox, type Box } from "../../convex/sandbox";
import { pickNode } from "../../core/node";
import { detectPM, pmCommands } from "../../core/pm";
import { crashFromOutput } from "../../core/replay";
import { detectRunner, testCommands } from "../../core/runner";
import type { ErrorSig } from "../../core/stack";
import type { Candidate } from "./find";

const DIR = "/home/daytona/repo";
const MAX = Number(process.argv[2] ?? 30);
const WORKERS = 4;
const LOG = "backtest/verify.log";

export type LockedBug = Candidate & { node: string; pm: string; runner: string; error: ErrorSig };

const say = (s: string) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${s}`;
  console.log(line);
  appendFileSync(LOG, line + "\n");
};

const prefix = (node: string) =>
  `export N_PREFIX=$HOME/.n PATH=$HOME/.n/bin:$PATH CI=1 FORCE_COLOR=0 NO_COLOR=1; (node -v | grep -q "^v${node}\\.") || npx -y n ${node} >/dev/null 2>&1;`;
const q = (paths: string[]) => paths.map((p) => `'${p}'`).join(" ");

async function replay(c: Candidate): Promise<LockedBug | string> {
  let box: Box | null = null;
  try {
    box = await openBox();
    const sh = (cmd: string, sec: number) => exec(box!, cmd, { cwd: DIR, timeoutSec: sec });
    const cl = await exec(box, `git clone --quiet https://github.com/${c.repo}.git ${DIR} && cd ${DIR} && git checkout --quiet ${c.parentSha}`, { timeoutSec: 240 });
    if (cl.exitCode !== 0) return `clone failed`;
    const top = (await sh("ls -a", 30)).output.split(/\s+/).filter(Boolean);
    const pkg = JSON.parse((await sh("cat package.json", 30)).output);
    const nv = (await sh("cat .nvmrc 2>/dev/null || cat .node-version 2>/dev/null || true", 30)).output.trim();
    const node = pickNode(nv || null, pkg?.engines?.node ?? null);
    const pm = detectPM(top);
    const runner = detectRunner(pkg);
    const inst = await sh(`${prefix(node)} ${pmCommands(pm).install} > /tmp/install.log 2>&1; echo exit=$?`, 360);
    if (!/exit=0/.test(inst.output)) return `install failed (${pm}, node ${node})`;
    const fetchFix = await sh(`git cat-file -e ${c.fixSha} 2>/dev/null || git fetch --quiet origin ${c.fixSha}`, 120);
    if (fetchFix.exitCode !== 0) return "fix commit not reachable";
    await sh(`git checkout --quiet ${c.fixSha} -- ${q(c.testFiles)}`, 60);
    const cmd = testCommands(runner, pm).one(c.testFiles.join("' '"));
    const red = await sh(`${prefix(node)} ${cmd} 2>&1`, 240);
    if (red.timedOut) return "tests timed out at parent";
    if (red.exitCode === 0) return "tests already pass at parent";
    const error = crashFromOutput(red.output);
    if (!error) return "fails at parent, but not with a crash from source";
    await sh(`git checkout --quiet ${c.fixSha} -- ${q(c.srcFiles)}`, 60);
    const green = await sh(`${prefix(node)} ${cmd} 2>&1`, 240);
    if (green.exitCode !== 0) return `still fails with the fix applied (exit ${green.exitCode})`;
    return { ...c, node, pm, runner, error };
  } catch (e) {
    return `infra: ${(e as Error).message.slice(0, 120)}`;
  } finally {
    if (box) await closeBox(box);
  }
}

// Round-robin across repos so one repo cannot fill the set.
function interleave(cs: Candidate[]): Candidate[] {
  const by = new Map<string, Candidate[]>();
  for (const c of cs) by.set(c.repo, [...(by.get(c.repo) ?? []), c]);
  const out: Candidate[] = [];
  for (let i = 0; out.length < cs.length; i++) for (const list of by.values()) if (list[i]) out.push(list[i]);
  return out;
}

async function main() {
  const { candidates } = JSON.parse(readFileSync("backtest/candidates.json", "utf8")) as { candidates: Candidate[] };
  const queue = interleave(candidates);
  const locked: LockedBug[] = [];
  const save = () =>
    writeFileSync("backtest/bugs.lock.json", JSON.stringify({ lockedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"), bugs: locked }, null, 2) + "\n");
  let next = 0;
  async function worker() {
    while (locked.length < MAX && next < queue.length) {
      const c = queue[next++];
      const r = await replay(c);
      if (typeof r === "string") say(`skip ${c.id}: ${r}`);
      else if (locked.length < MAX) {
        locked.push(r);
        save();
        say(`LOCK ${c.id}: ${r.error.type}: ${r.error.message.slice(0, 80)} (${locked.length}/${MAX})`);
      }
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));
  save();
  say(`done: ${locked.length} locked of ${next} replayed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
