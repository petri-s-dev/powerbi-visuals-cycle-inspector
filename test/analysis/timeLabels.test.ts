import { cycleRangeLabel, shortTimeUnit, timeQuantity } from "../../src/analysis/timeLabels";
import type { TimeModel } from "../../src/analysis/timeModel";

const hourly: TimeModel = {
  label: "hours", interval: 1, secondsPerUnit: 3600, basis: "timestamp", clock: "elapsed", count: 730,
};

describe("time labels", () => {
  it("uses singular forms for known units and preserves custom labels", () => {
    expect(timeQuantity(1, "days")).toBe("1 day");
    expect(timeQuantity(2, "days")).toBe("2 days");
    expect(timeQuantity(1, "ticks")).toBe("1 ticks");
    expect(shortTimeUnit("Days")).toBe("d");
    expect(shortTimeUnit("ticks")).toBe("ticks");
  });

  it("converts sample ranges using the grid interval", () => {
    expect(cycleRangeLabel(2, 168, hourly)).toBe("Search range · 2 hours to 7 days");
    expect(cycleRangeLabel(1, 90, { ...hourly, label: "samples", secondsPerUnit: null, clock: "index" }))
      .toBe("Search range · 1 sample to 90 samples");
    expect(cycleRangeLabel(2, 90, { ...hourly, label: "sessions", secondsPerUnit: null, clock: "session" }))
      .toBe("Search range · 2 sessions to 90 sessions");
  });
});
