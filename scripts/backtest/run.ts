// Load the locked bugs into Convex and start the backtest (5 runs in flight; each finished run starts the next).
// Usage: npx tsx scripts/backtest/run.ts [--prod]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const lock = JSON.parse(readFileSync("backtest/bugs.lock.json", "utf8")) as { lockedAt: string; bugs: unknown[] };
const prod = process.argv.includes("--prod") ? ["--prod"] : [];
const run = (fn: string, args: object) => execFileSync("npx", ["convex", "run", ...prod, fn, JSON.stringify(args)], { env: { ...process.env, PATH: "/usr/local/bin:/usr/bin:/bin" }, stdio: "inherit" });

run("backtest:importLock", { lockedAt: lock.lockedAt, bugs: lock.bugs });
run("backtest:pump", {});
console.log(`Imported ${lock.bugs.length} locked bugs (locked ${lock.lockedAt}) and started the backtest.`);
