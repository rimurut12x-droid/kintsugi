import { describe, expect, it } from "vitest";
import { ACTION_BUDGET_MS, stageBudget } from "./budget";

describe("stageBudget", () => {
  const start = 1_000_000;
  const deadline = start + ACTION_BUDGET_MS;

  it("keeps the whole action under the 10 minute Convex limit", () => {
    expect(ACTION_BUDGET_MS).toBeLessThanOrEqual(9 * 60 * 1000);
  });
  it("gives a stage its full timeout when there is time left", () => {
    expect(stageBudget(300, deadline, start)).toBe(300);
  });
  it("shrinks a long stage to the time left, minus a safety margin", () => {
    // 600 s test stage after 5 minutes used: 4 minutes left, minus 30 s margin.
    expect(stageBudget(600, deadline, start + 5 * 60 * 1000)).toBe(4 * 60 - 30);
  });
  it("returns 0 when too little time is left to run a stage", () => {
    expect(stageBudget(600, deadline, deadline - 40 * 1000)).toBe(0);
    expect(stageBudget(600, deadline, deadline + 1000)).toBe(0);
  });
});
