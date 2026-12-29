import { effectiveWelchLength } from "../../src/analysis/fourier";
import { removedCycleLabel, repeatsRemovedCycle } from "../../src/analysis/residualHistory";
import type { RemovedCycle } from "../../src/analysis/residualHistory";
import { calendarCandidate } from "../../src/inspector/inspectorTime";
import type { TimeModel } from "../../src/analysis/timeModel";

const calendar: TimeModel = {
  label: "days", interval: 1, secondsPerUnit: 86400, basis: "timestamp", clock: "calendar", count: 730,
};

describe("calendar fit history", () => {
  it("uses the same effective radix-2 lengths as Welch", () => {
    expect(effectiveWelchLength(270, 730)).toBe(256);
    expect(effectiveWelchLength(364, 730)).toBe(256);
    expect(effectiveWelchLength(256, 100)).toBe(64);
  });

  it("offers fixed-day candidates only for calendar grids", () => {
    expect(calendarCandidate(128 / 18, calendar)).toBe(7);
    expect(calendarCandidate(128 / 18, { ...calendar, clock: "session" })).toBeNull();
    expect(calendarCandidate(128 / 18, { ...calendar, clock: "index" })).toBeNull();
  });

  it("tracks the fitted frequency and prevents repeating an actual subtraction", () => {
    const cycle: RemovedCycle = {
      frequency: 1 / 7, detectedFrequency: 18 / 128, basis: "calendar", calendarDays: 7,
    };
    expect(repeatsRemovedCycle([1 / 7], [cycle], 1)).toBe(true);
    expect(repeatsRemovedCycle([18 / 128], [cycle], 1)).toBe(false);
    expect(removedCycleLabel(cycle)).toMatch(/fixed 7 days.*fitted f=.*detected f=/);
  });
});
