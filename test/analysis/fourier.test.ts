import { describe, test, expect } from "@jest/globals";
import { computeUniformSpectrum, describePeak, detrendMovingAverage } from "../../src/analysis/fourier";
import type { ProcessingOptions } from "../../src/analysis/fourier";


interface TimePoint { date: Date; value: number }
const MS_PER_DAY = 86_400_000;

function computeWelchSpectrum(points: TimePoint[], options: ProcessingOptions) {
  return computeUniformSpectrum(points.map((p) => p.value), options, 1);
}

function makeDate(dayOffset: number): Date {
  return new Date(Date.UTC(2024, 0, 1) + dayOffset * MS_PER_DAY);
}

const DEFAULT_OPTIONS: ProcessingOptions = {
  logTransform: false,
  detrendWindow: 120,
  welchSegmentLength: 256,
  welchOverlap: 0.5,
  minPeriod: 2,
  maxPeriod: 180,
};

describe("fourier spectrum", () => {
  test("returns warning and empty bins when series has fewer than 8 days", () => {
    const shortSeries: TimePoint[] = [0, 1, 2, 3, 4].map((d) => ({
      date: makeDate(d),
      value: 10,
    }));

    const res = computeWelchSpectrum(shortSeries, DEFAULT_OPTIONS);
    expect(res.bins).toHaveLength(0);
    expect(res.sampleCount).toBe(5);
    expect(res.warnings[0]).toMatch(/at least 8 samples/i);
  });

  test("clamps the FFT window to the available sample count", () => {
    const points: TimePoint[] = Array.from({ length: 40 }, (_, d) => ({
      date: makeDate(d),
      value: Math.sin((2 * Math.PI * d) / 7) + 5,
    }));

    const res = computeWelchSpectrum(points, {
      ...DEFAULT_OPTIONS,
      welchSegmentLength: 256,
    });

    expect(res.effectiveSegmentLength).toBe(32);
    expect(
      res.warnings.some((w) => w.includes("adjusted FFT window to 32 samples")),
    ).toBe(true);
  });

  test("accurately detects a pure 7-day weekly cycle as the dominant peak", () => {
    const points: TimePoint[] = Array.from({ length: 512 }, (_, d) => ({
      date: makeDate(d),
      value: 100 + 25 * Math.sin((2 * Math.PI * d) / 7),
    }));

    const res = computeWelchSpectrum(points, {
      ...DEFAULT_OPTIONS,
      welchSegmentLength: 256,
      minPeriod: 2,
      maxPeriod: 60,
    });

    const topBin = [...res.bins].sort((a, b) => b.power - a.power)[0];
    expect(topBin.isPeak).toBe(true);
    // 256 / 37 = 6.9189d (closest FFT bin to 7.0d)
    expect(topBin.period).toBeCloseTo(7.0, 0);
  });

  test("detects multiple CRM cycles (7d weekly, ~30d monthly, ~91d quarterly)", () => {
    const points: TimePoint[] = Array.from({ length: 730 }, (_, d) => {
      const weekly = 15 * Math.sin((2 * Math.PI * d) / 7);
      const monthly = 20 * Math.sin((2 * Math.PI * d) / 30.44);
      const quarterly = 30 * Math.sin((2 * Math.PI * d) / 91.25);
      const trend = 0.05 * d;
      return {
        date: makeDate(d),
        value: 200 + trend + weekly + monthly + quarterly,
      };
    });

    const res = computeWelchSpectrum(points, {
      ...DEFAULT_OPTIONS,
      detrendWindow: 180,
      welchSegmentLength: 512,
      minPeriod: 2,
      maxPeriod: 150,
    });

    const peaks = res.bins.filter((b) => b.isPeak);
    const hasWeekly = peaks.some((p) => Math.abs(p.period - 7) < 0.5);
    const hasMonthly = peaks.some((p) => Math.abs(p.period - 30.44) < 2.5);
    const hasQuarterly = peaks.some((p) => Math.abs(p.period - 91.25) < 12);

    expect(hasWeekly).toBe(true);
    expect(hasMonthly).toBe(true);
    expect(hasQuarterly).toBe(true);
  });

  test("clusters harmonic overtones (T/2, T/3) into the fundamental harmonicGroup", () => {
    // 28-day fundamental + 14-day (2nd harmonic) + 9.33-day (3rd harmonic)
    const points: TimePoint[] = Array.from({ length: 512 }, (_, d) => ({
      date: makeDate(d),
      value:
        50 +
        20 * Math.sin((2 * Math.PI * d) / 28) +
        12 * Math.sin((2 * Math.PI * d) / 14) +
        8 * Math.sin((2 * Math.PI * d) / (28 / 3)),
    }));

    const res = computeWelchSpectrum(points, {
      ...DEFAULT_OPTIONS,
      welchSegmentLength: 256,
      minPeriod: 2,
      maxPeriod: 60,
    });

    const peaks = res.bins.filter((b) => b.isPeak);
    const fundPeak = peaks.find((p) => Math.abs(p.period - 28) < 1.5);
    const secondHarmonic = peaks.find((p) => Math.abs(p.period - 14) < 0.8);

    expect(fundPeak).toBeDefined();
    expect(secondHarmonic).toBeDefined();
    expect(secondHarmonic!.harmonicGroup).toBe(fundPeak!.harmonicGroup);
    expect(fundPeak!.harmonicOrder).toBe(1);
    expect(secondHarmonic!.harmonicOrder).toBe(2);
    expect(describePeak(fundPeak!)).toContain("Fundamental");
    expect(describePeak(secondHarmonic!)).toContain("overtone");
    expect(secondHarmonic!.fundamentalPeriod).toBeCloseTo(
      fundPeak!.period,
      1,
    );
  });

  test("handles logTransform safely even when negative or zero values exist", () => {
    const points: TimePoint[] = Array.from({ length: 64 }, (_, d) => ({
      date: makeDate(d),
      value: d % 7 === 0 ? 0 : -5 + 10 * Math.sin((2 * Math.PI * d) / 7),
    }));

    const res = computeWelchSpectrum(points, {
      ...DEFAULT_OPTIONS,
      logTransform: true,
      welchSegmentLength: 64,
    });

    expect(
      res.bins.every((b) => Number.isFinite(b.power) && b.power >= 0),
    ).toBe(true);
  });

  test("rejects variation erased by log clipping while retaining the signed-signal warning", () => {
    const samples = Array.from({ length: 64 }, (_, i) => -i - 1);
    const options = { ...DEFAULT_OPTIONS, logTransform: true, welchSegmentLength: 64 };
    const clipped = computeUniformSpectrum(samples, options, 1);
    expect(clipped.bins).toHaveLength(0);
    expect(clipped.warnings.join(" ")).toMatch(/constant after transformation/i);
    expect(clipped.warnings.join(" ")).toMatch(/disable.*signed signals/i);
    expect(computeUniformSpectrum(samples, { ...options, logTransform: false }, 1).bins.length).toBeGreaterThan(0);
  });

  test("uses exactly the configured rolling window for even and odd sizes", () => {
    const ramp = Array.from({ length: 40 }, (_, i) => i);
    const even = detrendMovingAverage(ramp, 14);
    const odd = detrendMovingAverage(ramp, 15);

    // Even windows center between the current and previous sample: left 7, right 6.
    for (let i = 7; i <= 40 - 1 - 6; i++) expect(even[i]).toBeCloseTo(0.5, 12);
    // Odd windows remain symmetric around each sample.
    for (let i = 7; i <= 40 - 1 - 7; i++) expect(odd[i]).toBeCloseTo(0, 12);
    // At the left edge, the even 14-sample window covers indices 0..6.
    expect(even[0]).toBeCloseTo(-3, 12);
  });

  test("rolling detrend ignores excluded slots while preserving them", () => {
    const result = detrendMovingAverage([0, 1, NaN, 3, 4, 5], 4);
    expect(Number.isNaN(result[2])).toBe(true);
    // At index 3 the 4-sample window covers indices 1..4, ignoring the NaN.
    expect(result[3]).toBeCloseTo(3 - 8 / 3, 12);
    expect(result[0]).toBeCloseTo(-0.5, 12);
  });

  test("accepts varying mixed-sign signals and rejects constant inputs", () => {
    const options = { ...DEFAULT_OPTIONS, logTransform: true, welchSegmentLength: 64 };
    const mixed = Array.from({ length: 64 }, (_, i) => Math.sin(2 * Math.PI * i / 8));
    expect(computeUniformSpectrum(mixed, options, 1).bins.length).toBeGreaterThan(0);
    const constant = computeUniformSpectrum(Array<number>(64).fill(3), options, 1);
    expect(constant.bins).toHaveLength(0);
    expect(constant.warnings.join(" ")).toMatch(/signal is constant/i);
  });
});
