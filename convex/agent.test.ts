// @vitest-environment node
import { describe, expect, it } from "vitest";
import { patchPrompt, reproPrompt } from "./agent";

const err = { type: "TypeError", message: "x", frames: [{ file: "src/split.ts", fn: "shareOf", line: 18 }] };
const inputs = '{"people":"ana:0, bo:2, cy:1","who":"cy"}';

describe("prompts", () => {
  it("reproPrompt hands the agent the real inputs to use", () => {
    const p = reproPrompt(err, "TypeError: x", "test/kintsugi.repro.test.ts", inputs);
    expect(p).toContain(inputs);
    expect(p).toMatch(/use these exact values/i);
  });
  it("patchPrompt tells the agent to fix the general case, not the one input", () => {
    const p = patchPrompt(err, "test/kintsugi.repro.test.ts", 1, undefined, inputs);
    expect(p).toContain(inputs);
    expect(p).toMatch(/do not special-case/i);
  });
  it("prompts stay unchanged when there are no inputs", () => {
    expect(reproPrompt(err, "t", "r.test.ts")).not.toMatch(/exact values/);
  });
});
