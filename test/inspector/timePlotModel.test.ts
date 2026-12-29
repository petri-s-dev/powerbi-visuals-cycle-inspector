import {
  computeTimePlotBounds,
  computeTimePlotLayout,
  computeTimePlotYDomain,
  downsampleTimeSeries,
  formatTimePlotDate,
  formatTimePlotPopover,
  initialTimePlotRange,
  isCalendarDateMode,
  parseTimePlotPopoverRange,
  sampleTimeSeries,
  timePlotWindow,
} from "../../src/inspector/timePlotModel";
import type { TimeModel } from "../../src/analysis/timeModel";

const calendar: TimeModel = {
  label: "days", interval: 1, secondsPerUnit: 86400,
  basis: "timestamp", clock: "calendar", count: 730, origin: "2024-01-01",
};

const indexed: TimeModel = {
  label: "samples", interval: 1, secondsPerUnit: null,
  basis: "index", clock: "index", count: 200,
};

describe("time plot model", () => {
  it("derives bounds and keeps the default window inside the timeline", () => {
    expect(computeTimePlotBounds(100, 1, 50)).toEqual({
      bounds: [0, 100], minSpan: 2, defaultRange: [50, 100],
    });
    expect(computeTimePlotBounds(100, 1, 0).defaultRange).toEqual([98, 100]);
    expect(computeTimePlotBounds(100, 1, 500).defaultRange).toEqual([0, 100]);
  });

  it("computes the y-domain from finite values, bands and references", () => {
    expect(computeTimePlotYDomain([[1, 3], [2, 4]], 2, {
      trend: null, bandRmse: null, empty: false,
    })).toEqual([1, 4]);
    expect(computeTimePlotYDomain([[100, 200], [1, 3]], 2, {
      trend: null, bandRmse: null, empty: false,
      residual: { reference: { intercept: 0, slope: 0 }, rmse: 0, showOriginal: false },
    })).toEqual([0, 3]);
    expect(computeTimePlotYDomain([[0, 2]], 2, {
      trend: { intercept: 0, slope: 1 }, bandRmse: 1, empty: false,
    })).toEqual([-2, 4]);
    expect(computeTimePlotYDomain([[0, 0]], 2, {
      trend: null, bandRmse: null, empty: false,
      residual: { reference: { intercept: 0, slope: 0 }, rmse: 2, showOriginal: false },
    })).toEqual([-4, 4]);
    expect(computeTimePlotYDomain([[NaN, NaN]], 2, {
      trend: null, bandRmse: null, empty: true,
    })).toEqual([-1, 1]);
    expect(computeTimePlotYDomain([[NaN, NaN]], 2, {
      trend: null, bandRmse: null, empty: false,
    })).toBeNull();
  });

  it("sizes the plot from measured pixels instead of a viewBox floor", () => {
    expect(computeTimePlotLayout(500, 400, true)).toEqual({
      width: 476, height: 400, left: 58, rightPad: 8, plotWidth: 410, plotHeight: 349,
      sliderHeight: 16, sliderOffset: 18, xTickCount: 4, yTickCount: 4,
    });
    expect(computeTimePlotLayout(200, 100, false)).toEqual({
      width: 176, height: 150, left: 38, rightPad: 4, plotWidth: 134, plotHeight: 117,
      sliderHeight: 16, sliderOffset: 0, xTickCount: 2, yTickCount: 4,
    });
    expect(computeTimePlotLayout(undefined, 0, false)).toMatchObject({
      width: 396, height: 150, left: 58, plotWidth: 330,
    });
  });

  it("resolves the opening viewport from defaults or a requested range", () => {
    expect(initialTimePlotRange(undefined, 100, 1, [50, 100])).toEqual([50, 100]);
    expect(initialTimePlotRange(null, 100, 1, [50, 100])).toEqual([0, 100]);
    expect(initialTimePlotRange([20, 40], 100, 1, [50, 100])).toEqual([20, 40]);
  });

  it("windows, samples and downsamples series while retaining extrema and gaps", () => {
    expect(timePlotWindow(100, [10, 40], 1)).toEqual({ first: 9, last: 41, stride: 1 });
    expect(timePlotWindow(2000, [0, 1999], 1)).toEqual({ first: 0, last: 1999, stride: 4 });
    expect(sampleTimeSeries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 2, 7, 2)).toEqual([
      { i: 2, v: 2 }, { i: 4, v: 4 }, { i: 6, v: 6 },
    ]);
    expect(downsampleTimeSeries([3, -1, 2, 5, 0, 4], 0, 5, 3)).toEqual([
      { i: 0, v: 3 }, { i: 1, v: -1 }, { i: 3, v: 5 }, { i: 4, v: 0 },
    ]);
    expect(downsampleTimeSeries([1, NaN, 3, 4], 0, 3, 2)).toEqual([
      { i: 0, v: 1 }, { i: 1, v: NaN }, { i: 2, v: 3 }, { i: 3, v: 4 },
    ]);
  });

  it("detects calendar date mode only for calendar clocks with origin and seconds", () => {
    expect(isCalendarDateMode(calendar)).toBe(true);
    expect(isCalendarDateMode({ ...calendar, clock: "session" })).toBe(false);
    expect(isCalendarDateMode({ ...calendar, origin: undefined })).toBe(false);
    expect(isCalendarDateMode({ ...calendar, secondsPerUnit: null })).toBe(false);
  });

  it("formats and parses the range dialog for numeric and calendar time", () => {
    expect(formatTimePlotPopover([10, 40], 1, indexed)).toEqual({ start: "10", span: "30" });
    expect(formatTimePlotPopover([10.26, 10.76], 0.5, indexed)).toEqual({ start: "10.3", span: "0.5" });
    expect(formatTimePlotPopover([0.123456, 0.133456], 0.01, indexed))
      .toEqual({ start: "0.1235", span: "0.01" });
    expect(formatTimePlotPopover([10, 15], 1, calendar)).toEqual({ start: "2024-01-11", span: "5" });

    expect(parseTimePlotPopoverRange("20", "30", [100, 150], indexed)).toEqual([20, 50]);
    expect(parseTimePlotPopoverRange("20", "bad", [100, 150], indexed)).toEqual([20, 70]);
    expect(parseTimePlotPopoverRange("bad", "25", [100, 150], indexed)).toEqual([100, 125]);
    expect(parseTimePlotPopoverRange("2024-01-11", "5", [0, 30], calendar)).toEqual([10, 15]);
    expect(parseTimePlotPopoverRange("bad", "5", [0, 30], calendar)).toEqual([0, 5]);
  });

  it("formats axis dates with time detail only for narrow calendar windows", () => {
    expect(formatTimePlotDate(1, calendar, [0, 365])).toBe("Jan 02, 2024");
    expect(formatTimePlotDate(1, calendar, [0, 1])).toBe("Jan 02 00:00");
    expect(formatTimePlotDate(1, indexed, [0, 100])).toBeNull();
  });
});
