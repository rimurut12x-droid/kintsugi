import { describe, expect, it } from "vitest";
import { score, scoredVerdict } from "./backtest";

describe("scoredVerdict", () => {
  it("is fixed only when the pipeline fixed it and the hidden tests pass", () => {
    expect(scoredVerdict("fixed", true)).toBe("fixed");
    expect(scoredVerdict("fixed", false)).toBe("fixed_wrong");
  });
  it("keeps the pipeline verdict when no PR would have opened", () => {
    expect(scoredVerdict("not_fixed", undefined)).toBe("not_fixed");
    expect(scoredVerdict("no_repro", undefined)).toBe("no_repro");
    expect(scoredVerdict("infra", undefined)).toBe("infra");
  });
  it("treats a fixed run whose hidden tests never ran as infra, not as fixed", () => {
    expect(scoredVerdict("fixed", undefined)).toBe("infra");
  });
});

describe("score", () => {
  it("counts each verdict, and a fixed_wrong row is not fixed", () => {
    const rows = ["fixed", "fixed", "fixed_wrong", "not_fixed", "no_repro", "infra"].map((verdict) => ({ verdict }));
    expect(score(rows)).toEqual({ total: 6, fixed: 2, fixedWrong: 1, notFixed: 1, noRepro: 1, infra: 1 });
  });
  it("scores an empty set as zeros", () => {
    expect(score([])).toEqual({ total: 0, fixed: 0, fixedWrong: 0, notFixed: 0, noRepro: 0, infra: 0 });
  });
});
