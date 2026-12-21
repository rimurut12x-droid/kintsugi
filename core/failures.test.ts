import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { errorExcerpt, failingTests } from "./failures";

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

describe("failingTests", () => {
  it("reads vitest failures", () => expect(failingTests(fx("fail-vitest.txt"))).toEqual(["parses dates in UTC"]));
  it("reads jest failures", () => expect(failingTests(fx("fail-jest.txt"))).toEqual(["formats currency"]));
  it("reads node:test TAP failures", () => expect(failingTests(fx("fail-nodetest.txt"))).toEqual(["rejects empty slug"]));
  it("strips ANSI colour codes", () => expect(failingTests("\u001b[31m  × breaks on null\u001b[39m 3ms")).toEqual(["breaks on null"]));
  it("reads mocha failures", () => expect(failingTests("  1 passing\n  1 failing\n\n  1) slug\n       handles unicode:\n")).toEqual(["slug handles unicode"]));
  it("returns [] for clean output", () => expect(failingTests("all good")).toEqual([]));
  it("reads a vitest file that failed to load, so a patch that breaks an import is caught", () =>
    expect(failingTests(" FAIL  src/a.test.ts [ src/a.test.ts ]\nError: Failed to load url ./gone")).toEqual(["src/a.test.ts (file failed to run)"]));
  it("names the jest file whose suite failed to run", () =>
    expect(failingTests("FAIL test/a.test.js\n  ● Test suite failed to run\n\n    Cannot find module\nFAIL test/b.test.js\n  ● Test suite failed to run\n"))
      .toEqual(["test/a.test.js (file failed to run)", "test/b.test.js (file failed to run)"]));
});

describe("errorExcerpt", () => {
  it("keeps at most 30 lines and starts near the first error", () => {
    const out = [...Array.from({ length: 50 }, (_, i) => `noise ${i}`), "Error: boom", ...Array.from({ length: 50 }, (_, i) => `after ${i}`)].join("\n");
    const ex = errorExcerpt(out).split("\n");
    expect(ex.length).toBeLessThanOrEqual(30);
    expect(ex).toContain("Error: boom");
  });
  it("returns the tail when no error marker exists", () => {
    expect(errorExcerpt("a\nb\nc", 2)).toBe("b\nc");
  });
});
