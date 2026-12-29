import { fitCycles } from "../../src/analysis/cycleFit";
import { foldCycle, profileLift, profileMean } from "../../src/analysis/cycleProfile";

describe("cycle profile", () => {
  it("folds observed and fitted values on the same slots without the fitted slope", () => {
    const values = Array.from({ length: 64 }, (_, i) =>
      10 + 0.2 * i + 3 * Math.cos(2 * Math.PI * i / 8));
    values[0] = NaN;
    const fit = fitCycles(values, 1, [1 / 8]);
    if (fit.ok === false) throw new Error(fit.message);
    const bins = foldCycle(values, 1, 1 / 8, fit, 8);
    expect(bins.map((b) => b.count)).toEqual([7, 8, 8, 8, 8, 8, 8, 8]);
    bins.forEach((bin, i) => {
      expect(bin.observed).toBeCloseTo(10 + 3 * Math.cos(2 * Math.PI * i / 8), 8);
      expect(bin.fitted).toBeCloseTo(bin.observed!, 8);
    });
  });

  it("leaves unobserved phases empty and rejects invalid parameters", () => {
    const values = Array.from({ length: 32 }, (_, i) => 4 + Math.cos(2 * Math.PI * i / 4));
    const fit = fitCycles(values, 1, [0.25]);
    if (fit.ok === false) throw new Error(fit.message);
    expect(foldCycle(values, 1, 0.25, fit, 8).filter((b) => b.count === 0)
      .every((b) => b.observed === null && b.fitted === null)).toBe(true);
    expect(foldCycle(values, 1, 0, fit)).toEqual([]);
  });

  it("reports sample spread, weighted mean and adjusted lift", () => {
    const values = Array.from({ length: 64 }, (_, i) => 10 + Math.cos(2 * Math.PI * i / 8) + (i % 3));
    const fit = fitCycles(values, 1, [1 / 8]);
    if (fit.ok === false) throw new Error(fit.message);
    const bins = foldCycle(values, 1, 1 / 8, fit, 8);
    expect(bins[0].sd).toBeGreaterThan(0);
    const adjusted = values.map((v, i) => v - fit.slope * i);
    expect(profileMean(bins)).toBeCloseTo(adjusted.reduce((a, b) => a + b, 0) / adjusted.length, 10);
    expect(profileLift(Math.log1p(15), Math.log1p(10), true)).toBeCloseTo(50, 8);
    expect(profileLift(1, 0, true)).toBeNull();
  });
});
