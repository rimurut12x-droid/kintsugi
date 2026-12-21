// Phase A of the backtest: find small merged bug-fix PRs that change source and tests together.
// Phase B (scripts/backtest/verify.ts) replays each one in a sandbox before it is locked.
// Usage: npx tsx --env-file=.env.local scripts/backtest/find.ts [--crash] [out=backtest/candidates.json]
//   --crash: only PRs whose title names a crash (TypeError, "cannot read", throws, undefined...), scanning deeper.
import { readFileSync, writeFileSync } from "node:fs";
import { isTestPath } from "../../core/guard";

const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error("GITHUB_TOKEN is not set");
const CRASH = process.argv.includes("--crash");
const OUT = process.argv.slice(2).find((a) => a.endsWith(".json")) ?? "backtest/candidates.json";
const PER_REPO = CRASH ? 8 : 6;
const PAGES = CRASH ? 10 : 4;
const MAX_SRC_LINES = 60;
const FIXY = CRASH
  ? /\b(crash(es|ed|ing)?|TypeError|RangeError|ReferenceError|cannot read|is not a function|is not iterable|undefined|null|throws?|exception|uncaught)\b/i
  : /\b(fix(es|ed)?|crash(es)?|throws?|undefined|null|TypeError|RangeError|regression)\b/i;
const CODE = /\.[cm]?[jt]sx?$/;
const SKIP_DIRS = /(^|\/)(docs?|examples?|benchmarks?|scripts|\.github|types|typings|dist|build)\//;

async function gh<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
  return (await res.json()) as T;
}

type Pull = { number: number; html_url: string; title: string; merged_at: string | null; merge_commit_sha: string | null; base: { sha: string } };
type File = { filename: string; status: string; additions: number; deletions: number };
type Commit = { sha: string; parents: { sha: string }[] };

export type Candidate = {
  id: string; repo: string; pr: number; url: string; title: string;
  parentSha: string; fixSha: string; srcFiles: string[]; testFiles: string[]; srcLines: number;
};

async function main() {
  const repos = JSON.parse(readFileSync("backtest/repos.json", "utf8")) as string[];
  const merge = async (repo: string, sha: string) => {
    try {
      return await gh<Commit>(`/repos/${repo}/commits/${sha}`);
    } catch {
      return null; // merge commit no longer reachable (force-pushed or squashed away)
    }
  };
  const out: Candidate[] = [];
  const report: string[] = [];
  for (const repo of repos) {
    let seen = 0;
    const kept: Candidate[] = [];
    try {
      const pkg = await gh<{ content: string }>(`/repos/${repo}/contents/package.json`);
      if (JSON.parse(Buffer.from(pkg.content, "base64").toString("utf8")).workspaces) {
        report.push(`${repo}: skipped (workspaces)`);
        continue;
      }
      for (let page = 1; page <= PAGES && kept.length < PER_REPO; page++) {
        const pulls = await gh<Pull[]>(`/repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
        for (const p of pulls) {
          if (kept.length >= PER_REPO) break;
          if (!p.merged_at || !p.merge_commit_sha || !FIXY.test(p.title)) continue;
          seen++;
          const files = await gh<File[]>(`/repos/${repo}/pulls/${p.number}/files?per_page=100`);
          if (files.length > 10 || files.some((f) => /(^|\/)package(-lock)?\.json$|yarn\.lock|pnpm-lock/.test(f.filename))) continue;
          const tests = files.filter((f) => isTestPath(f.filename) && f.status !== "removed" && CODE.test(f.filename));
          const src = files.filter((f) => !isTestPath(f.filename) && CODE.test(f.filename) && !SKIP_DIRS.test(f.filename) && !/\.d\.ts$/.test(f.filename));
          const srcLines = src.reduce((n, f) => n + f.additions + f.deletions, 0);
          if (tests.length === 0 || src.length === 0 || srcLines >= MAX_SRC_LINES) continue;
          // Replay against the merge commit's first parent: the code exactly as it was before the fix landed.
          const parentSha = (await merge(repo, p.merge_commit_sha))?.parents[0]?.sha;
          if (!parentSha) continue;
          kept.push({
            id: `${repo.replace("/", "__")}__${p.number}`, repo, pr: p.number, url: p.html_url, title: p.title,
            parentSha, fixSha: p.merge_commit_sha, srcFiles: src.map((f) => f.filename), testFiles: tests.map((f) => f.filename), srcLines,
          });
        }
        if (pulls.length < 100) break;
      }
    } catch (e) {
      report.push(`${repo}: error ${(e as Error).message}`);
      continue;
    }
    out.push(...kept);
    report.push(`${repo}: ${seen} fix-titled merged PRs checked, kept ${kept.length}`);
  }
  writeFileSync(OUT, JSON.stringify({ foundAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"), candidates: out }, null, 2) + "\n");
  console.log(report.join("\n"));
  console.log(`${out.length} candidates`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
