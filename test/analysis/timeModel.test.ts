import { describe, expect, test } from "@jest/globals";
import { prepareTimeSeries, PreparedSeries, TimeConfig } from "../../src/analysis/timeModel";
import { computeUniformSpectrum, ProcessingOptions } from "../../src/analysis/fourier";

const config: TimeConfig = {
  unit: "hours", intervalUnit: "minutes", sampleInterval: 30,
  customLabel: "ticks", customSeconds: 0,
};
const options: ProcessingOptions = {
  logTransform: false, detrendWindow: 31, welchSegmentLength: 128,
  welchOverlap: 0.5, minPeriod: 2, maxPeriod: 90,
};
const indexed = (): PreparedSeries[] => [{
  name: "Signal",
  observations: Array.from({ length: 256 }, (_, i) => ({
    position: i, value: 10 + Math.sin(2 * Math.PI * i / 12),
  })),
}];

describe("time model", () => {
  test("converts index intervals independently of display units", () => {
    const hours = prepareTimeSeries(indexed(), "index", config);
    const minutes = prepareTimeSeries(indexed(), "index", { ...config, unit: "minutes" });
    expect(hours.ready).toBe(true);
    expect(minutes.ready).toBe(true);
    if (hours.ready && minutes.ready) {
      expect(hours.time.interval).toBe(0.5);
      expect(minutes.time.interval).toBe(30);
      expect(hours.series[0].values).toEqual(minutes.series[0].values);
    }
  });

  test("preserves sub-day timestamps and sorts by position", () => {
    const points = indexed();
    points[0].observations.forEach((p) => { p.position = 1700000000000 + p.position * 1800000; });
    points[0].observations.reverse();
    const result = prepareTimeSeries(points, "timestamp", config);
    expect(result.ready).toBe(true);
    if (result.ready) expect(result.time.interval).toBe(0.5);
  });

  test("rejects duplicate indices, gaps and mismatched coverage", () => {
    const duplicate = indexed();
    duplicate[0].observations[2].position = 1;
    expect(prepareTimeSeries(duplicate, "index", config).ready).toBe(false);
    const gap = indexed();
    gap[0].observations.splice(4, 1);
    expect(prepareTimeSeries(gap, "index", config).ready).toBe(false);
    const mismatch = [...indexed(), ...indexed()];
    mismatch[1].observations.pop();
    expect(prepareTimeSeries(mismatch, "index", config).ready).toBe(false);
  });

  test("supports custom units without physical conversion for indices", () => {
    const custom = { ...config, unit: "custom", intervalUnit: "custom", sampleInterval: 2 };
    const result = prepareTimeSeries(indexed(), "index", custom);
    expect(result.ready).toBe(true);
    if (result.ready) {
      expect(result.time.label).toBe("ticks");
      expect(result.time.interval).toBe(2);
      expect(result.time.secondsPerUnit).toBeNull();
    }
    expect(prepareTimeSeries(indexed(), "timestamp", custom).ready).toBe(false);
  });

  test("rejects invalid intervals and supports sample units", () => {
    expect(prepareTimeSeries(indexed(), "index", { ...config, sampleInterval: 0 }).ready).toBe(false);
    const result = prepareTimeSeries(indexed(), "index", { ...config, unit: "samples" });
    expect(result.ready).toBe(true);
    if (result.ready) expect(result.time.interval).toBe(1);
  });

  test("rescales frequency, period and PSD density consistently", () => {
    const values = indexed()[0].observations.map((p) => p.value);
    const hours = computeUniformSpectrum(values, { ...options, minPeriod: 1, maxPeriod: 45 }, 0.5);
    const minutes = computeUniformSpectrum(values, { ...options, minPeriod: 60, maxPeriod: 2700 }, 30);
    expect(hours.bins.length).toBeGreaterThan(0);
    expect(minutes.bins.length).toBe(hours.bins.length);
    hours.bins.forEach((bin, i) => {
      expect(minutes.bins[i].period).toBeCloseTo(bin.period * 60, 8);
      expect(minutes.bins[i].frequency).toBeCloseTo(bin.frequency / 60, 8);
      expect(minutes.bins[i].power).toBeCloseTo(bin.power * 60, 8);
    });
  });
});
