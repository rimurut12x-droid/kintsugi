// Build the demo app (rimurut12x-droid/kintsugi-demo) at a pushed commit into public/demo/.
// The Sentry release is kintsugi-demo@<sha>, so Kintsugi reproduces errors against that exact commit.
// Usage: node scripts/sync-demo.mjs [sha]   (default: origin/main of the demo repo)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = "https://github.com/rimurut12x-droid/kintsugi-demo.git";
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "inherit"], ...opts }).toString().trim();

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
if (!env.DEMO_SENTRY_DSN) throw new Error("DEMO_SENTRY_DSN missing in .env.local");

const sha = process.argv[2] ?? run("git", ["ls-remote", REPO, "refs/heads/main"]).split(/\s+/)[0];
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`Not a full commit sha: ${sha}`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kintsugi-demo-"));
run("git", ["clone", "--quiet", REPO, dir]);
run("git", ["checkout", "--quiet", sha], { cwd: dir });
run("npm", ["ci", "--silent", "--no-audit", "--no-fund"], { cwd: dir });
run("npm", ["run", "build", "--silent"], { cwd: dir, env: { ...process.env, DEMO_SHA: sha, VITE_SENTRY_DSN: env.DEMO_SENTRY_DSN } });

fs.rmSync("public/demo", { recursive: true, force: true });
fs.mkdirSync("public", { recursive: true });
fs.cpSync(path.join(dir, "dist"), "public/demo", { recursive: true });
fs.writeFileSync("public/demo/RELEASE", `kintsugi-demo@${sha}\n`);
fs.rmSync(dir, { recursive: true, force: true });
console.log(`public/demo built from kintsugi-demo@${sha}`);
