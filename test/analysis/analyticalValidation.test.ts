import { computeUniformSpectrum } from "../../src/analysis/fourier";
import { fitCycles } from "../../src/analysis/cycleFit";
import { refineFamily } from "../../src/analysis/frequencyRefinement";
import type { SpectrumBin } from "../../src/analysis/fourier";

const options = { logTransform: false, detrendWindow: 14, welchSegmentLength: 128,
  welchOverlap: 0.5, minPeriod: 2, maxPeriod: 120 };

function peak(frequency: number, order = 1): SpectrumBin {
  return { frequency, period: 1 / frequency, power: 1, isPeak: true, harmonicGroup: 0, harmonicOrder: order };
}

describe("analytical validation", () => {
  it("preserves long cycles better with linear detrending than a short rolling window", () => {
    const values = Array.from({ length: 2048 }, (_, i) => 20 + 0.01 * i + Math.cos(2 * Math.PI * i / 90));
    const power = (mode: "linear" | "rolling" | "none") => {
      const result = computeUniformSpectrum(values, { ...options, detrendMode: mode }, 1);
      return result.bins.reduce((sum, bin) => sum + bin.power, 0);
    };
    expect(power("linear")).toBeGreaterThan(power("rolling") * 50);
  });

  it("retains excluded slots during linear detrending and warns about limited support", () => {
    const values = Array.from({ length: 128 }, (_, i) => i === 12 ? NaN : Math.cos(2 * Math.PI * i / 30));
    const result = computeUniformSpectrum(values, { ...options, detrendMode: "linear" }, 1);
    expect(result.usedSegments).toBe(0);
    expect(result.skippedSegments).toBe(1);
    const clean = computeUniformSpectrum(values.map((v) => Number.isFinite(v) ? v : 0),
      { ...options, detrendMode: "linear" }, 1);
    expect(clean.warnings.join(" ")).toMatch(/fewer than three/i);
    expect(clean.warnings.join(" ")).toMatch(/fewer than two cycles/i);
  });

  it("refines an off-bin fundamental and its harmonic on a long timeline", () => {
    const values = Array.from({ length: 1024 }, (_, i) =>
      10 + 0.01 * i + 3 * Math.cos(2 * Math.PI * i / 7 + 0.3) + Math.cos(4 * Math.PI * i / 7));
    const fit = refineFamily(values, 1, [peak(18 / 128), peak(37 / 128, 2)], 128);
    if (fit.ok === false) throw new Error(fit.message);
    expect(fit.rmse).toBeLessThan(0.01);
    expect(fit.components[0].frequency).toBeCloseTo(1 / 7, 5);
    expect(fit.components[1].frequency).toBeCloseTo(2 / 7, 5);
  });

  it("refines off-bin frequencies on long timelines without missing the main lobe", () => {
    const cases = [
      { count: 9600, segment: 32, bin: 9, offset: 0.15, phase: 0.4 },
      { count: 11200, segment: 32, bin: 9, offset: -0.15, phase: 0.4 },
      { count: 14400, segment: 32, bin: 12, offset: 0.45, phase: 0.4 },
    ];
    for (const { count, segment, bin, offset, phase } of cases) {
      const detected = bin / segment;
      const trueFrequency = detected + offset / segment;
      const values = Array.from({ length: count }, (_, i) =>
        10 + 3 * Math.cos(2 * Math.PI * trueFrequency * i + phase));
      const fit = refineFamily(values, 1, [peak(detected)], segment);
      if (fit.ok === false) throw new Error(fit.message);
      expect(Math.abs(fit.components[0].frequency - trueFrequency)).toBeLessThan(1e-4 / segment);
      expect(fit.rmse).toBeLessThan(1e-4);
    }
  });

  it("refines a family when only an overtone is selected", () => {
    const values = Array.from({ length: 1024 }, (_, i) =>
      10 + 2 * Math.cos(4 * Math.PI * i / 7 + 0.5));
    const fit = refineFamily(values, 1, [peak(37 / 128, 2)], 128);
    if (fit.ok === false) throw new Error(fit.message);
    expect(fit.rmse).toBeLessThan(0.01);
    expect(fit.components[0].frequency).toBeCloseTo(2 / 7, 5);
  });

  it("keeps the detected fit when harmonic bounds do not overlap", () => {
    const values = Array.from({ length: 128 }, (_, i) => Math.cos(2 * Math.PI * i / 7));
    const fit = refineFamily(values, 1, [peak(18 / 128), peak(45 / 128, 2)], 128);
    if (fit.ok === false) throw new Error(fit.message);
    expect(fit.components[0].frequency).toBe(18 / 128);
  });

  it("improves a noisy off-bin fit without changing the detected peak", () => {
    let seed = 41;
    const values = Array.from({ length: 768 }, (_, i) => {
      seed = (seed * 16807) % 2147483647;
      return 12 + 0.02 * i + 2 * Math.cos(2 * Math.PI * i / 30 + 0.4) + (seed / 2147483647 - 0.5) * 0.3;
    });
    const detected = peak(4 / 128);
    const fit = refineFamily(values, 1, [detected], 128);
    if (fit.ok === false) throw new Error(fit.message);
    expect(Math.abs(fit.components[0].frequency - 1 / 30)).toBeLessThan(0.0001);
    expect(fit.rmse).toBeLessThan(0.15);
    expect(detected.frequency).toBe(4 / 128);
  });

  it("removes an off-bin cycle from the residual spectrum when subtraction uses the refined fit", () => {
    // Guards the inspector's residual re-analysis: unlocked fits pass refined component
    // frequencies into fitCycles before recomputing the spectrum. Fitting at the raw detected
    // FFT bin leaves off-bin cycle energy in the residual, making re-run spectra look unchanged.
    const values = Array.from({ length: 512 }, (_, i) => 10 + 3 * Math.cos(2 * Math.PI * i / 7 + 0.4));
    const opts = { ...options, detrendMode: "linear" as const, detrendWindow: 101, welchSegmentLength: 128, minPeriod: 2, maxPeriod: 60 };
    const original = computeUniformSpectrum(values, opts, 1);
    const detected = original.bins.reduce((a, b) => a.power > b.power ? a : b);
    expect(Math.abs(detected.frequency - 1 / 7)).toBeGreaterThan(0.001);

    const refinedFit = refineFamily(values, 1, [{ ...detected, harmonicOrder: 1, harmonicGroup: 0, isPeak: true }], 128);
    const binFit = fitCycles(values, 1, [detected.frequency]);
    if (refinedFit.ok === false || binFit.ok === false) throw new Error("Expected valid fits");

    const powerNear = (bins: SpectrumBin[], frequency: number) =>
      bins.reduce((best, bin) => Math.abs(bin.frequency - frequency) < Math.abs(best.frequency - frequency) ? bin : best).power;
    const originalPower = powerNear(original.bins, 1 / 7);
    const binResidualPower = powerNear(computeUniformSpectrum(binFit.residual, opts, 1).bins, 1 / 7);
    const refinedResidualPower = powerNear(computeUniformSpectrum(refinedFit.residual, opts, 1).bins, 1 / 7);

    expect(binResidualPower).toBeGreaterThan(originalPower * 0.2);
    expect(refinedResidualPower).toBeLessThan(originalPower * 0.02);
    expect(refinedResidualPower).toBeLessThan(binResidualPower * 0.1);
  });
});
