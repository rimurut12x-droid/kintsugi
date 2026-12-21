// Which test runner a repo uses, and how to run one file or the whole suite.
import { isTestPath } from "./guard";
import { pmCommands, type PM } from "./pm";

export type Runner = "vitest" | "jest" | "mocha" | "node";
type Pkg = { scripts?: Record<string, string>; devDependencies?: Record<string, string>; dependencies?: Record<string, string> } | null;

export function detectRunner(pkg: Pkg): Runner {
  const script = pkg?.scripts?.test ?? "";
  for (const r of ["vitest", "jest", "mocha"] as const) if (new RegExp(`\\b${r}\\b`).test(script)) return r;
  if (/node\s+--test/.test(script)) return "node";
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  for (const r of ["vitest", "jest", "mocha"] as const) if (r in deps) return r;
  return "node";
}

export function testCommands(runner: Runner, pm: PM): { one(path: string): string; all: string } {
  const one: Record<Runner, string> = { vitest: "npx vitest run", jest: "npx jest --ci", mocha: "npx mocha", node: "node --test" };
  return { one: (p) => `${one[runner]} '${p}'`, all: pmCommands(pm).run("test") };
}

export function reproPathFor(files: string[], runner: Runner, typescript: boolean): string {
  const ext = runner === "vitest" && typescript ? "ts" : "js";
  const tests = files.filter((f) => isTestPath(f) && !f.includes("node_modules/") && !f.includes("fixtures/"));
  const name = `kintsugi.repro.test.${ext}`;
  if (tests.length === 0) return name;
  const counts = new Map<string, number>();
  for (const t of tests) {
    const dir = t.includes("/") ? t.slice(0, t.lastIndexOf("/")) : "";
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  const dir = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
  return dir ? `${dir}/${name}` : name;
}
