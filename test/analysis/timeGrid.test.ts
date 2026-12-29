import { calendarCandidate, clampTimeRange, timeDate, weeklyPeakLabel } from "../../src/analysis/timeGrid";
import type { TimeModel } from "../../src/analysis/timeModel";

const calendar: TimeModel = { label: "days", interval: 1, secondsPerUnit: 86400,
  basis: "timestamp", clock: "calendar", count: 730, origin: "2024-01-01" };

describe("time grid", () => {
  it("clamps the viewport to the available span and minimum sample width", () => {
    expect(clampTimeRange(100, 30, 200, 1)).toEqual([100, 130]);
    expect(clampTimeRange(190, 30, 200, 1)).toEqual([170, 200]);
    expect(clampTimeRange(-5, 1, 200, 1)).toEqual([0, 2]);
    expect(clampTimeRange(10, 500, 200, 1)).toEqual([0, 200]);
  });

  it("suggests fixed-day fits only for calendar data with adequate sampling", () => {
    expect(calendarCandidate(128 / 18, calendar)).toBe(7);
    expect(calendarCandidate(32, calendar)).toBe(30.4375);
    expect(calendarCandidate(8, calendar)).toBeNull();
    expect(calendarCandidate(7, { ...calendar, clock: "session" })).toBeNull();
    expect(calendarCandidate(7, { ...calendar, clock: "index" })).toBeNull();
    expect(calendarCandidate(7, { ...calendar, interval: 7 })).toBeNull();
    expect(calendarCandidate(168, { ...calendar, label: "hours", secondsPerUnit: 3600, interval: 24 })).toBe(7);
  });

  it("maps the fundamental phase to a weekday relative to the calendar origin", () => {
    expect(weeklyPeakLabel(0, calendar.origin)).toBe("Monday");
    expect(weeklyPeakLabel(15.6 * Math.PI / 180, calendar.origin)).toBe("Sunday");
    expect(weeklyPeakLabel(null, calendar.origin)).toBeNull();
    expect(weeklyPeakLabel(0, "Index 0")).toBeNull();
  });

  it("formats calendar offsets and leaves session or index offsets relative", () => {
    expect(timeDate(1, calendar)?.toISOString()).toBe("2024-01-02T00:00:00.000Z");
    expect(timeDate(1, { ...calendar, clock: "session" })).toBeNull();
    expect(timeDate(1, { ...calendar, clock: "index" })).toBeNull();
  });
});
