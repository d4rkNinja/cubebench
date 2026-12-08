import { describe, expect, it } from "vitest";
import {
  budgetsAreLongRun,
  DEFAULT_BUDGETS,
  isUnlimitedBudget,
  LONG_RUN_BUDGETS,
  STANDARD_BUDGETS,
} from "@/types/session";

describe("budget limits", () => {
  it("recognizes the 1,000 step allowance", () => {
    expect(budgetsAreLongRun(LONG_RUN_BUDGETS)).toBe(true);
    expect(budgetsAreLongRun(STANDARD_BUDGETS)).toBe(false);
    expect(isUnlimitedBudget(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(isUnlimitedBudget(200)).toBe(false);
  });

  it("defaults to the long run and requires every ceiling to be lifted", () => {
    expect(DEFAULT_BUDGETS.maxMoves).toBe(1_000);
    expect(DEFAULT_BUDGETS.maxRequests).toBe(1_000);
    expect(
      budgetsAreLongRun({ ...LONG_RUN_BUDGETS, maxCostUsd: 1 }),
    ).toBe(false);
    expect(
      budgetsAreLongRun({ ...LONG_RUN_BUDGETS, maxMoves: 999 }),
    ).toBe(false);
  });
});
