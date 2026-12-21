"use node";
// The Mastra agent. One call per phase; the token budget is enforced step by step.
import { Agent } from "@mastra/core/agent";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { ErrorSig } from "../core/stack";
import type { makeTools } from "./tools";

export type AgentResult = { text: string; tokens: number; stoppedForBudget: boolean };

const RULES = `You work inside a checked-out repository through four tools: list_files, read_file, write_file, run_tests.
Paths are relative to the repository root. write_file replaces the whole file, so always send the complete new content.
Be economical: read only the files the stack trace points to and what they import.`;

export const INSTRUCTIONS = {
  repro: `${RULES}
Your job: write ONE test file that reproduces a production error exactly.
- You may only write the repro test file named in the task. Every other write is refused.
- The test must call the real code path from the stack trace and must FAIL with the same error type, thrown from the same function.
- Do not assert on the error and do not catch it: let it be thrown, so the test fails with it.
- If the task gives the inputs the user submitted, use these exact values in the test: the bug may only show with them.
- Use the repository's own test runner and import style (look at an existing test first).
- Run run_tests with which="repro" and check the output shows the error. Then stop and reply "done".`,
  patch: `${RULES}
Your job: fix the source code so the repro test passes, without breaking other tests.
- Tests, package files and config files are locked. Fix the source code only.
- Make the smallest correct change at the root cause, not a try/catch that hides the error.
- After editing, run run_tests with which="repro", then which="suite". Stop when both pass, and reply with one sentence on the fix.`,
} as const;

export function reproPrompt(error: ErrorSig, title: string, reproPath: string, inputs?: string): string {
  const frames = error.frames.slice(0, 8).map((f) => `  at ${f.fn ?? "<anonymous>"} (${f.file}:${f.line ?? "?"})`).join("\n");
  const given = inputs ? `\n\nThe user submitted these inputs when it failed. Use these exact values in the test:\n${inputs}` : "";
  return `Production error:\n${error.type}: ${error.message}\n${frames}\n\nSentry title: ${title}${given}\nWrite the repro test at: ${reproPath}`;
}

export function patchPrompt(error: ErrorSig, reproPath: string, attempt: number, lastOutput?: string, inputs?: string): string {
  const prev = lastOutput ? `\n\nYour previous attempt did not pass. Test output:\n${lastOutput.slice(0, 4000)}` : "";
  const given = inputs
    ? `\n\nThe user's real inputs were:\n${inputs}\nMake the code correct for inputs like these in general. Do not special-case these values.`
    : "";
  return `Attempt ${attempt}. The repro test ${reproPath} fails with:\n${error.type}: ${error.message}\nat ${error.frames[0]?.fn ?? "?"} (${error.frames[0]?.file ?? "?"})${given}${prev}`;
}

function usageTokens(u: unknown): number {
  const x = u as { totalTokens?: number; inputTokens?: number; outputTokens?: number } | undefined;
  return x?.totalTokens ?? (x?.inputTokens ?? 0) + (x?.outputTokens ?? 0);
}

export async function runAgent(
  phase: "repro" | "patch",
  tools: ReturnType<typeof makeTools>,
  prompt: string,
  budget: { tokensLeft: number; maxSteps: number },
): Promise<AgentResult> {
  const openrouter = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY! });
  const agent = new Agent({
    id: `kintsugi-${phase}`,
    name: `kintsugi-${phase}`,
    instructions: INSTRUCTIONS[phase],
    model: openrouter(process.env.KINTSUGI_MODEL ?? "deepseek/deepseek-v4-flash"),
    tools,
  });
  const abort = new AbortController();
  let used = 0;
  let overBudget = false;
  try {
    const r = await agent.generate(prompt, {
      maxSteps: budget.maxSteps,
      abortSignal: abort.signal,
      onStepFinish: (step: unknown) => {
        used += usageTokens((step as { usage?: unknown }).usage);
        if (used >= budget.tokensLeft) {
          overBudget = true;
          abort.abort();
        }
      },
    });
    return { text: r.text ?? "", tokens: Math.max(used, usageTokens(r.usage)), stoppedForBudget: overBudget };
  } catch (e) {
    if (overBudget) return { text: "", tokens: used, stoppedForBudget: true };
    throw e;
  }
}
