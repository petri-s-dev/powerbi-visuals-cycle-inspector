import { fitCycles, selectedWave } from "../../src/analysis/cycleFit";
import { computeUniformSpectrum, transformSamples } from "../../src/analysis/fourier";

describe("joint cycle fitting", () => {
  const interval = 0.25;
  const frequencies = [0.125, 0.3];
  const signal = Array.from({ length: 512 }, (_, i) =>
    7 + 3 * Math.cos(2 * Math.PI * frequencies[0] * i * interval + 0.7)
      + 1.5 * Math.cos(2 * Math.PI * frequencies[1] * i * interval - 1.2));

  it("recovers joint amplitudes, phases and level within 1e-8", () => {
    const fit = fitCycles(signal, interval, frequencies);
    if (fit.ok === false) throw new Error(fit.message);
    expect(fit.intercept).toBeCloseTo(7, 8);
    expect(fit.components[0].amplitude).toBeCloseTo(3, 8);
    expect(fit.components[0].phase).toBeCloseTo(0.7, 8);
    expect(fit.components[1].amplitude).toBeCloseTo(1.5, 8);
    expect(fit.components[1].phase).toBeCloseTo(-1.2, 8);
    expect(fit.rSquared).toBeCloseTo(1, 10);
    expect(fit.rmse).toBeLessThan(1e-8);
    expect(fit.residual.every((v) => Math.abs(v - 7) < 1e-8)).toBe(true);
  });

  it("preserves excluded grid positions and does not mutate observations", () => {
    const values = signal.map((v, i) => i % 9 === 0 ? NaN : v);
    const fit = fitCycles(values, interval, frequencies);
    if (fit.ok === false) throw new Error(fit.message);
    expect(fit.components[0].phase).toBeCloseTo(0.7, 8);
    expect(fit.count).toBe(values.filter(Number.isFinite).length);
    expect(Number.isNaN(fit.residual[0])).toBe(true);
    expect(Number.isNaN(values[0])).toBe(true);
  });

  it("separates a linear trend from cycles and retains it in the residual", () => {
    const values = signal.map((v, i) => v + 0.4 * i * interval);
    const fit = fitCycles(values, interval, frequencies);
    if (fit.ok === false) throw new Error(fit.message);
    expect(fit.intercept).toBeCloseTo(7, 8);
    expect(fit.slope).toBeCloseTo(0.4, 8);
    expect(fit.components[0].phase).toBeCloseTo(0.7, 8);
    expect(fit.components[1].amplitude).toBeCloseTo(1.5, 8);
    expect(fit.cycleRSquared).toBeCloseTo(1, 8);
    fit.residual.forEach((v, i) => expect(v).toBeCloseTo(7 + 0.4 * i * interval, 8));
  });

  it("refits an exact weekly fundamental and overtone independently of FFT bins", () => {
    const values = Array.from({ length: 730 }, (_, i) =>
      20 + 0.02 * i + 4 * Math.cos(2 * Math.PI * i / 7 + 0.3) + 2 * Math.cos(4 * Math.PI * i / 7 - 0.8));
    const locked = fitCycles(values, 1, [1 / 7, 2 / 7]);
    const detected = fitCycles(values, 1, [18 / 128, 37 / 128]);
    if (locked.ok === false || detected.ok === false) throw new Error("Expected valid fits");
    expect(locked.components[0].phase).toBeCloseTo(0.3, 8);
    expect(locked.components[1].phase).toBeCloseTo(-0.8, 8);
    expect(locked.rmse).toBeLessThan(1e-8);
    expect(detected.rmse).toBeGreaterThan(0.5);
  });

  it("rejects indistinguishable, Nyquist and underspecified fits", () => {
    expect(fitCycles(signal, interval, [0.1, 0.100001]).ok).toBe(false);
    expect(fitCycles(signal, interval, [2]).ok).toBe(false);
    expect(fitCycles([1, 2, NaN, 3], 1, [0.1]).ok).toBe(false);
  });

  it("removes the fitted component before residual spectral processing", () => {
    const values = transformSamples(signal, false);
    const fit = fitCycles(values, interval, [frequencies[0]]);
    if (fit.ok === false) throw new Error(fit.message);
    const options = { logTransform: false, detrendWindow: 101, welchSegmentLength: 256,
      welchOverlap: 0.5, minPeriod: 0.5, maxPeriod: 30 };
    const original = computeUniformSpectrum(values, options, interval);
    const residual = computeUniformSpectrum(fit.residual, options, interval);
    const near = (bins: typeof original.bins, f: number) => bins.reduce((a, b) =>
      Math.abs(a.frequency - f) < Math.abs(b.frequency - f) ? a : b).power;
    expect(near(residual.bins, frequencies[0])).toBeLessThan(near(original.bins, frequencies[0]) * 0.01);
    expect(near(residual.bins, frequencies[1])).toBeGreaterThan(near(original.bins, frequencies[1]) * 0.8);
    expect(transformSamples([-1, 0, 3, NaN], true).slice(0, 3)).toEqual([0, 0, Math.log(4)]);
  });

  it("reconstructs only the fitted oscillations without level or trend and keeps excluded slots", () => {
    const single = Array.from({ length: 512 }, (_, i) =>
      1000 + 2 * i * interval + 3 * Math.cos(2 * Math.PI * frequencies[0] * i * interval + 0.7));
    const values = single.map((v, i) => i === 0 || i === single.length - 1 ? NaN : v);
    const fit = fitCycles(values, interval, [frequencies[0]]);
    if (fit.ok === false) throw new Error(fit.message);
    const wave = selectedWave(fit, interval, values.length);
    const expected = (i: number) => 3 * Math.cos(2 * Math.PI * frequencies[0] * i * interval + 0.7);
    expect(Number.isNaN(wave[0])).toBe(true);
    expect(Number.isNaN(wave[wave.length - 1])).toBe(true);
    for (let i = 1; i < wave.length - 1; i++) expect(wave[i]).toBeCloseTo(expected(i), 8);
    const options = { logTransform: false, detrendMode: "none" as const, detrendWindow: 101,
      welchSegmentLength: 128, welchOverlap: 0.5, minPeriod: 0.5, maxPeriod: 30 };
    const spectrum = computeUniformSpectrum(wave, options, interval);
    const near = (f: number) => spectrum.bins.reduce((a, b) =>
      Math.abs(a.frequency - f) < Math.abs(b.frequency - f) ? a : b).power;
    expect(near(frequencies[0])).toBeGreaterThan(near(frequencies[1]) * 100);
  });
});
