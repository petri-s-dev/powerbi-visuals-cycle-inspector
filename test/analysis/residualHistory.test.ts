import { removedCycleLabel, repeatsRemovedCycle } from "../../src/analysis/residualHistory";
import type { RemovedCycle } from "../../src/analysis/residualHistory";

describe("residual history", () => {
  it("tracks the fitted frequency and prevents repeating an actual subtraction", () => {
    const cycle: RemovedCycle = {
      frequency: 1 / 7, detectedFrequency: 18 / 128, basis: "calendar", calendarDays: 7,
    };
    expect(repeatsRemovedCycle([1 / 7], [cycle], 1)).toBe(true);
    expect(repeatsRemovedCycle([18 / 128], [cycle], 1)).toBe(false);
    expect(removedCycleLabel(cycle)).toMatch(/fixed 7 days.*fitted f=.*detected f=/);
  });
});
