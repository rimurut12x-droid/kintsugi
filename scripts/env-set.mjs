// Set named keys from .env.local into Convex env without printing values.
// Usage: node scripts/env-set.mjs [--prod] NAME...
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const args = process.argv.slice(2);
const prod = args[0] === "--prod" ? (args.shift(), ["--prod"]) : [];
const env = Object.fromEntries(fs.readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
for (const n of args) {
  if (!env[n]) { console.log(`${n}: missing`); continue; }
  execFileSync("npx", ["convex", "env", "set", ...prod, n, "--", env[n]], { stdio: ["ignore", "ignore", "inherit"] });
  console.log(`${n}: set`);
}
