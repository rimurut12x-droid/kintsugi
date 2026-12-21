import { describe, expect, it } from "vitest";
import { prBody, prTitle } from "./prBody";

const run = {
  _id: "r1", title: "TypeError: Cannot read properties of undefined (reading 'amount')",
  error: { type: "TypeError", message: "Cannot read properties of undefined (reading 'amount')", frames: [{ file: "src/split.ts", fn: "shareOf", line: 14 }] },
  redLog: Array.from({ length: 60 }, (_, i) => `red ${i}`).join("\n"),
  greenLog: "✓ kintsugi.repro.test.ts",
  baseline: { exitCode: 0, failing: [], timedOut: false },
  reproPath: "test/kintsugi.repro.test.ts",
  sentryIssueId: "42", attempt: 2,
};

describe("prBody", () => {
  const body = prBody(run, { site: "https://k.example", sentryIssueUrl: "https://sentry.io/issues/42/" });
  it("shows red before and green after", () => {
    expect(body).toContain("### Red before");
    expect(body).toContain("### Green after");
    expect(body).toContain("red 59");
    expect(body).not.toContain("red 0\n");
  });
  it("links the run and the Sentry issue and asks for review", () => {
    expect(body).toContain("https://k.example/run/r1");
    expect(body).toContain("https://sentry.io/issues/42/");
    expect(body).toContain("Opened by Kintsugi. Review before merging.");
  });
  it("states the suite comparison", () => {
    expect(body).toMatch(/no test that passed before fails now/i);
  });
  it("a title under 72 chars that names the function", () => {
    const t = prTitle(run);
    expect(t.length).toBeLessThanOrEqual(72);
    expect(t).toContain("shareOf");
  });
  it("fences can not be broken by log content", () => {
    const b = prBody({ ...run, redLog: "```\nmalicious" }, { site: "https://k.example" });
    expect(b).toContain("````text\n```\nmalicious");
    expect(b).toMatch(/malicious\n````\n/);
  });
});
