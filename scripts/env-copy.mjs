// Copy named keys between env files without ever printing a value.
// Usage: node scripts/env-copy.mjs SRC DEST NAME...
import fs from "node:fs";
const [src, dest, ...names] = process.argv.slice(2);
const parse = (t) => Object.fromEntries(t.split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const from = parse(fs.readFileSync(src, "utf8"));
const lines = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8").split("\n").filter(Boolean) : [];
for (const n of names) {
  if (!from[n]) { console.log(`${n}: missing`); continue; }
  const i = lines.findIndex((l) => l.startsWith(n + "="));
  const row = `${n}=${from[n]}`;
  if (i >= 0) lines[i] = row; else lines.push(row);
  console.log(`${n}: copied`);
}
fs.writeFileSync(dest, lines.join("\n") + "\n", { mode: 0o600 });
