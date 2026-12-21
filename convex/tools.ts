"use node";
// The four tools the agent gets. Every call runs inside the Daytona sandbox.
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { stageBudget } from "../core/budget";
import { errorExcerpt } from "../core/failures";
import { canWrite } from "../core/guard";
import { attachBox, exec } from "./sandbox";

export type ToolCtx = {
  boxId: string;
  repoDir: string;
  phase: "repro" | "patch";
  reproPath: string;
  testCmd: { one(path: string): string; all: string };
  deadline: number;
  onEvent(text: string): Promise<void>;
};

const SAFE_PATH = /^[A-Za-z0-9_@+=,.\/-]+$/;
const TEST_SEC = 240;
const MAX_OUT = 8000;

function pathError(p: string): string | null {
  if (!p || !SAFE_PATH.test(p) || p.startsWith("/") || p.split("/").includes("..")) return "path must be a plain relative path inside the repo";
  return null;
}

export function makeTools(c: ToolCtx) {
  const sh = async (cmd: string, sec: number) => exec(await attachBox(c.boxId), cmd, { cwd: c.repoDir, timeoutSec: sec });

  const list_files = createTool({
    id: "list_files",
    description: "List tracked files under a directory of the repo (max 300).",
    inputSchema: z.object({ dir: z.string().default(".") }),
    execute: async ({ dir }: { dir: string }) => {
      const d = dir === "" ? "." : dir;
      const bad = d === "." ? null : pathError(d);
      if (bad) return `REFUSED: ${bad}`;
      const r = await sh(`git ls-files -- '${d}' | head -300`, 30);
      return r.output;
    },
  });

  const read_file = createTool({
    id: "read_file",
    description: "Read a file of the repo, optionally a line range (max 400 lines).",
    inputSchema: z.object({ path: z.string(), from: z.number().int().min(1).optional(), to: z.number().int().min(1).optional() }),
    execute: async ({ path, from, to }: { path: string; from?: number; to?: number }) => {
      const bad = pathError(path);
      if (bad) return `REFUSED: ${bad}`;
      const a = from ?? 1;
      const b = Math.min(to ?? a + 399, a + 399);
      const r = await sh(`sed -n '${a},${b}p' -- '${path}'`, 30);
      return r.exitCode === 0 ? r.output : `ERROR: ${r.output.slice(0, 500)}`;
    },
  });

  const OUT_OF_SCOPE = "KINTSUGI_OUT_OF_SCOPE";

  const write_file = createTool({
    id: "write_file",
    description: "Replace the whole content of a file. Tests are locked in the patch phase.",
    inputSchema: z.object({ path: z.string(), content: z.string() }),
    execute: async ({ path, content }: { path: string; content: string }) => {
      const bad = pathError(path);
      const check = bad ? ({ ok: false, reason: bad } as const) : canWrite(c.phase, path, c.reproPath);
      if (!check.ok) {
        await c.onEvent(`refused write to ${path.slice(0, 120)}: ${check.reason}`);
        return `REFUSED: ${check.reason}`;
      }
      const body = content === "" || content.endsWith("\n") ? content : content + "\n"; // models often drop the final newline
      const b64 = Buffer.from(body, "utf8").toString("base64");
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
      // Gitignored paths (node_modules, dist) and paths through a symlink are out of scope: the final diff
      // cannot see them, so a write there could change what the tests run without showing up in the PR.
      const scope = `if git check-ignore -q -- '${path}' || [ "$(realpath -m -- '${path}')" != "$PWD/${path}" ]; then echo ${OUT_OF_SCOPE}; exit 3; fi`;
      const r = await sh(`${scope}; mkdir -p -- '${dir}' && printf '%s' '${b64}' | base64 -d > '${path}'`, 30);
      if (r.exitCode === 3 && r.output.includes(OUT_OF_SCOPE)) {
        const reason = "path is gitignored or goes through a symlink";
        await c.onEvent(`refused write to ${path.slice(0, 120)}: ${reason}`);
        return `REFUSED: ${reason}`;
      }
      await c.onEvent(`wrote ${path} (${content.split("\n").length} lines)`);
      return r.exitCode === 0 ? `ok: wrote ${path}` : `ERROR: ${r.output.slice(0, 500)}`;
    },
  });

  const run_tests = createTool({
    id: "run_tests",
    description: "Run the repro test alone ('repro') or the whole test suite ('suite'). Returns exit code and output.",
    inputSchema: z.object({ which: z.enum(["repro", "suite"]) }),
    execute: async ({ which }: { which: "repro" | "suite" }) => {
      const sec = stageBudget(TEST_SEC, c.deadline, Date.now());
      if (sec === 0) return { exitCode: null, output: "Not run: the time limit for this step was used up." };
      const cmd = which === "repro" ? c.testCmd.one(c.reproPath) : c.testCmd.all;
      const r = await sh(`${cmd} 2>&1`, sec);
      await c.onEvent(`ran ${which} tests: exit ${r.exitCode ?? "timeout"}`);
      const note =
        c.phase === "repro" && which === "repro" && r.exitCode === 0
          ? `The repro test passed, but it must fail with the production error. Call the code so the error is thrown and do not catch or assert on it. The file must be ${c.reproPath}.`
          : undefined;
      return { exitCode: r.exitCode, timedOut: r.timedOut, output: errorExcerpt(r.output, 120).slice(0, MAX_OUT), ...(note ? { note } : {}) };
    },
  });

  return { list_files, read_file, write_file, run_tests };
}
