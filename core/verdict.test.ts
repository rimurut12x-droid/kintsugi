import { describe, expect, it } from "vitest";
import { decideFix, decideRepro, type SuiteResult } from "./verdict";

const s = (exitCode: number | null, failing: string[] = [], timedOut = false): SuiteResult => ({ exitCode, failing, timedOut });

describe("decideRepro", () => {
  it("a repro test that passes is not a reproduction", () => {
    expect(decideRepro({ ...s(0), matched: true })).toBe("no_repro");
  });
  it("a failure with a different error is not a reproduction", () => {
    expect(decideRepro({ ...s(1, ["x"]), matched: false })).toBe("no_repro");
  });
  it("a timeout is not a reproduction", () => {
    expect(decideRepro({ ...s(null, [], true), matched: true })).toBe("no_repro");
  });
  it("a matching failure is a reproduction", () => {
    expect(decideRepro({ ...s(1, ["x"]), matched: true })).toBe("reproduced");
  });
});

describe("decideFix", () => {
  it("fixed when the repro is green and no new suite failures", () => {
    expect(decideFix(s(1, ["a"]), s(0), s(1, ["a"]))).toBe("fixed");
    expect(decideFix(s(0), s(0), s(0))).toBe("fixed");
  });
  it("not fixed when the suite gains a failure", () => {
    expect(decideFix(s(1, ["a"]), s(0), s(1, ["a", "b"]))).toBe("not_fixed");
    expect(decideFix(s(0), s(0), s(1, ["b"]))).toBe("not_fixed");
  });
  it("not fixed when the repro is still red", () => {
    expect(decideFix(s(0), s(1, ["r"]), s(0))).toBe("not_fixed");
  });
  it("not fixed on any timeout", () => {
    expect(decideFix(s(0), s(null, [], true), s(0))).toBe("not_fixed");
    expect(decideFix(s(0), s(0), s(null, [], true))).toBe("not_fixed");
  });
  it("unparseable red baseline: needs the same exit code, nothing more", () => {
    expect(decideFix(s(1, []), s(0), s(1, []))).toBe("fixed");
    expect(decideFix(s(1, []), s(0), s(2, []))).toBe("not_fixed");
  });
  it("suite red with unparseable failures after a green baseline is not fixed", () => {
    expect(decideFix(s(0), s(0), s(1, []))).toBe("not_fixed");
  });
});
