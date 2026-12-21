import { describe, expect, it } from "vitest";
import { canWrite, isTestPath, REPRO_TEST } from "./guard";

const R = REPRO_TEST;

describe("isTestPath", () => {
  it.each(["a.test.ts", "src/a.spec.js", "src/__tests__/a.ts", "test/a.js", "tests/x/y.ts", "lib/a.test.mjs"])("%s is a test", (p) => {
    expect(isTestPath(p)).toBe(true);
  });
  it.each(["src/a.ts", "lib/testing.js", "src/contest.ts"])("%s is not a test", (p) => {
    expect(isTestPath(p)).toBe(false);
  });
});

describe("canWrite", () => {
  it("repro phase allows only the repro test", () => {
    expect(canWrite("repro", R, R).ok).toBe(true);
    expect(canWrite("repro", "src/a.ts", R).ok).toBe(false);
  });
  it("patch phase allows source files", () => {
    expect(canWrite("patch", "src/a.ts", R).ok).toBe(true);
    expect(canWrite("patch", "lib/split.js", R).ok).toBe(true);
  });
  it.each([R, "test/x.test.ts", "src/__tests__/a.ts", "package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock",
    "vitest.config.ts", "jest.config.js", ".github/workflows/ci.yml", "../etc/passwd", "/etc/passwd", "src/../../x.ts", ".env", ""])(
    "patch phase refuses %s", (p) => {
      const r = canWrite("patch", p, R);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    });
  it("repro path under a test dir is still allowed in repro phase", () => {
    expect(canWrite("repro", "test/kintsugi.repro.test.ts", "test/kintsugi.repro.test.ts").ok).toBe(true);
  });
});
