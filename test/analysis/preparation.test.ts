import { describe, expect, test } from "@jest/globals";
import { DEFAULT_POLICY, prepareTimeSeries, PreparationPolicy } from "../../src/analysis/preparation";
import { PreparedSeries, TimeConfig } from "../../src/analysis/timeModel";
import { computeUniformSpectrum } from "../../src/analysis/fourier";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const DAY = 86400000;
const config: TimeConfig = {
  unit: "days", intervalUnit: "days", sampleInterval: 1, customLabel: "ticks", customSeconds: 1,
};
const policy = (changes: Partial<PreparationPolicy> = {}): PreparationPolicy => ({ ...DEFAULT_POLICY, ...changes });
const indexed = (): PreparedSeries[] => [{
  name: "A", observations: Array.from({ length: 32 }, (_, i) => ({ position: i, value: i + 1 })),
}];
const options = { logTransform: false, detrendWindow: 5, welchSegmentLength: 8,
  welchOverlap: 0.5, minPeriod: 2, maxPeriod: 8 };

describe("preparation policies", () => {
  test.each([
    ["sum", 13], ["mean", 6.5], ["min", 5], ["max", 8],
  ] as const)("aggregates repeated positions with %s", (duplicates, expected) => {
    const data = indexed();
    data[0].observations.push({ position: 4, value: 8 });
    expect(prepareTimeSeries(data, "index", config).ready).toBe(false);
    const result = prepareTimeSeries(data, "index", config, "index", policy({ duplicates }));
    expect(result.ready).toBe(true);
    if (result.ready) {
      expect(result.series[0].values[4]).toBe(expected);
      expect(result.diagnostics[0].duplicateRows).toBe(1);
    }
  });

  test("reports gaps and applies zero fill or bounded interpolation", () => {
    const data = indexed();
    data[0].observations.splice(4, 2);
    const rejected = prepareTimeSeries(data, "index", config);
    expect(rejected.ready).toBe(false);
    if (!rejected.ready) expect(rejected.diagnostics?.[0].longestGap).toBe(2);
    const zero = prepareTimeSeries(data, "index", config, "index", policy({ gaps: "zero" }));
    const interp = prepareTimeSeries(data, "index", config, "index", policy({ gaps: "interpolate" }));
    expect(zero.ready).toBe(true);
    expect(interp.ready).toBe(true);
    if (zero.ready && interp.ready) {
      expect(zero.series[0].values.slice(4, 6)).toEqual([0, 0]);
      expect(interp.series[0].values.slice(4, 6)).toEqual([5, 6]);
      for (const result of [zero, interp]) {
        expect(result.series[0].filledSlots.flatMap((filled, i) => filled ? [i] : [])).toEqual([4, 5]);
        expect(result.series[0].filledSlots.filter(Boolean)).toHaveLength(result.diagnostics[0].filled);
      }
      expect(interp.diagnostics[0].filled).toBe(2);
    }
    expect(prepareTimeSeries(data, "index", config, "index",
      policy({ gaps: "interpolate", maxInterpolationGap: 1 })).ready).toBe(false);
  });

  test("requires at least eight observed samples", () => {
    const data: PreparedSeries[] = [{ name: "A", observations: [
      { position: 0, value: 1 }, { position: 1, value: NaN }, { position: 2, value: 3 },
      { position: 3, value: 4 }, { position: 4, value: 5 }, { position: 5, value: 6 },
    ] }];
    const result = prepareTimeSeries(data, "index", config);
    expect(result.ready).toBe(false);
    if (result.ready === false) expect(result.message).toBe("At least 8 observed samples per series are required.");
  });

  test("does not extrapolate edge gaps", () => {
    const data = [...indexed(), ...indexed()];
    data[1].observations[0].value = NaN;
    expect(prepareTimeSeries(data, "index", config, "index", policy({ gaps: "interpolate" })).ready).toBe(false);
  });

  test("excludes incomplete segments on a shared grid", () => {
    const data = [...indexed(), ...indexed()];
    data[1].observations[12].value = NaN;
    const result = prepareTimeSeries(data, "index", config, "index", policy({ gaps: "exclude" }));
    expect(result.ready).toBe(true);
    if (result.ready) {
      expect(result.series[0].values[12]).toBeNaN();
      expect(result.series[0].filledSlots.some(Boolean)).toBe(false);
      expect(result.diagnostics[0].missing).toBe(0);
      expect(result.diagnostics[1].missing).toBe(1);
      expect(result.diagnostics[0].excluded).toBe(1);
      const a = computeUniformSpectrum(result.series[0].values, options, 1);
      const b = computeUniformSpectrum(result.series[1].values, options, 1);
      expect(a.bins.length).toBeGreaterThan(0);
      expect(a.skippedSegments).toBeGreaterThan(0);
      expect(a.usedSegments).toBe(b.usedSegments);
    }
  });

  test("uses sessions across weekends and declared holidays", () => {
    const dates = ["2024-12-23", "2024-12-24", "2024-12-26", "2024-12-27",
      "2024-12-30", "2024-12-31", "2025-01-02", "2025-01-03"];
    const data = [{ name: "A", observations: dates.map((d, i) => ({ position: Date.parse(d), value: i })) }];
    const business = policy({ timeBasis: "business", holidays: "2024-12-25, 2025-01-01" });
    const result = prepareTimeSeries(data, "timestamp", config, "calendar", business);
    expect(result.ready).toBe(true);
    if (result.ready) {
      expect(result.time.clock).toBe("session");
      expect(result.time.origin).toBe("2024-12-23");
      expect(result.time.label).toBe("sessions");
      expect(result.time.secondsPerUnit).toBeNull();
      expect(result.time.count).toBe(8);
    }
    expect(prepareTimeSeries(data, "timestamp", config, "calendar", policy({ timeBasis: "business" })).ready).toBe(false);
    data[0].observations.push({ position: Date.parse("2024-12-28"), value: 1 });
    expect(prepareTimeSeries(data, "timestamp", config, "calendar", business).ready).toBe(false);
  });

  test("respects explicit timestamp intervals and rejects off-grid values", () => {
    const data = indexed();
    data[0].observations.forEach((p) => { p.position = Date.UTC(2024, 0, 1) + p.position * DAY; });
    data[0].observations.splice(3, 1);
    const result = prepareTimeSeries(data, "timestamp", config, "calendar",
      policy({ gaps: "zero", expectedIntervalMode: "manual", expectedInterval: 1 }));
    expect(result.ready).toBe(true);
    if (result.ready) {
      expect(result.diagnostics[0].missing).toBe(1);
      expect(result.time.origin).toBe("2024-01-01");
    }
    data[0].observations[4].position += 1000;
    expect(prepareTimeSeries(data, "timestamp", config, "calendar",
      policy({ gaps: "zero", expectedIntervalMode: "manual", expectedInterval: 1 })).ready).toBe(false);
  });

  test("uses Auto inference unless Manual is selected", () => {
    const data = indexed();
    data[0].observations.forEach((p) => { p.position = Date.UTC(2024, 0, 1) + p.position * DAY; });
    const auto = prepareTimeSeries(data, "timestamp", config, "calendar",
      policy({ expectedIntervalMode: "auto", expectedInterval: 30, expectedUnit: "minutes" }));
    expect(auto.ready).toBe(true);
    if (auto.ready) expect(auto.time.interval).toBe(1);

    const manual = prepareTimeSeries(data, "timestamp", config, "calendar",
      policy({ expectedIntervalMode: "manual", expectedInterval: 2 }));
    expect(manual.ready).toBe(false);
    expect(prepareTimeSeries(data, "timestamp", config, "calendar",
      policy({ expectedIntervalMode: "manual", expectedInterval: 0 })).ready).toBe(false);
  });

  test("keeps the timestamp interval override independent of display units", () => {
    const data = indexed();
    data[0].observations.forEach((p) => { p.position = 1700000000000 + p.position * 1800000; });
    const settings = policy({ expectedIntervalMode: "manual", expectedInterval: 30, expectedUnit: "minutes" });
    const hours = prepareTimeSeries(data, "timestamp", { ...config, unit: "hours" }, "elapsed", settings);
    const minutes = prepareTimeSeries(data, "timestamp", { ...config, unit: "minutes" }, "elapsed", settings);
    expect(hours.ready).toBe(true);
    expect(minutes.ready).toBe(true);
    if (hours.ready && minutes.ready) {
      expect(hours.time.interval).toBe(0.5);
      expect(minutes.time.interval).toBe(30);
      expect(hours.time.origin).toBe(new Date(1700000000000).toISOString());
      expect(hours.time.count).toBe(minutes.time.count);
    }
  });

  test("labels the first index as the fit origin", () => {
    const data = indexed();
    data[0].observations.forEach((p) => { p.position += 100; });
    const result = prepareTimeSeries(data, "index", config);
    if (result.ready === false) throw new Error(result.message);
    expect(result.time.origin).toBe("Index 100");
  });

  test("reports when no complete Welch segments remain", () => {
    const values = Array.from({ length: 32 }, (_, i) => i % 4 === 0 ? NaN : i);
    const result = computeUniformSpectrum(values, options, 1);
    expect(result.bins).toHaveLength(0);
    expect(result.skippedSegments).toBeGreaterThan(0);
    expect(result.warnings.join(" ")).toContain("No complete Welch segments");
  });

  test("rejects malformed holidays and excessive grids", () => {
    expect(prepareTimeSeries(indexed(), "index", config, "index",
      policy({ timeBasis: "business" })).ready).toBe(false);
    const data = indexed();
    data[0].observations[31].position = 200000;
    expect(prepareTimeSeries(data, "index", config).ready).toBe(false);
  });

  test("prepares the sparse CRM example with an explicit interval", () => {
    const rows = readFileSync(resolve(__dirname, "../../sample-crm.csv"), "utf8").trim().split(/\r?\n/).slice(1);
    const observations = rows.map((row) => {
      const [date, value] = row.split(",");
      return { position: Date.parse(date), value: Number(value) };
    });
    const result = prepareTimeSeries([{ name: "Leads", observations }], "timestamp", config, "calendar",
      policy({ gaps: "zero", expectedIntervalMode: "manual", expectedInterval: 1 }));
    expect(result.ready).toBe(true);
    if (result.ready) {
      expect(result.time.count).toBe(730);
      expect(result.diagnostics[0].filled).toBe(730 - observations.length);
    }
  });

  test("retains source row provenance only for unambiguous observations", () => {
    const observations = Array.from({ length: 32 }, (_, i) => ({
      position: i, value: i + 1, sourceIndex: 100 + i,
    }));
    const result = prepareTimeSeries([{ name: "A", observations }], "index", config);
    expect(result.ready).toBe(true);
    if (result.ready) {
      expect(result.series[0].sourceIndices[0]).toBe(100);
      expect(result.series[0].sourceIndices[31]).toBe(131);
      observations.push({ position: 4, value: 8, sourceIndex: 999 });
      const aggregated = prepareTimeSeries([{ name: "A", observations }], "index", config, "index",
        policy({ duplicates: "sum" }));
      expect(aggregated.ready).toBe(true);
      if (aggregated.ready) expect(aggregated.series[0].sourceIndices[4]).toBeNull();
    }
  });
});
