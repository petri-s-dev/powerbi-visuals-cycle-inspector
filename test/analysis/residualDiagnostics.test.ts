import { fitCycles } from "../../src/analysis/cycleFit";
import { deviationRange, largestDeviations } from "../../src/analysis/residualDiagnostics";

describe("residual diagnostics", () => {
  it("ranks signed errors against the full fit while retaining trend in residuals", () => {
    const values = Array.from({ length: 100 }, (_, i) =>
      5 + 0.1 * i + 2 * Math.cos(2 * Math.PI * i / 7) + (i === 40 ? 8 : i === 60 ? -5 : 0));
    values[3] = NaN;
    const fit = fitCycles(values, 1, [1 / 7]);
    if (fit.ok === false) throw new Error(fit.message);
    const top = largestDeviations(values, fit);
    expect(top).toHaveLength(5);
    expect(top[0].index).toBe(40);
    expect(top[1].index).toBe(60);
    expect(top[0].rmseMultiple).toBeCloseTo((values[40] - fit.fitted[40]) / fit.rmse);
    expect(top[1].rmseMultiple).toBeLessThan(0);
    expect(top[0].residual - (fit.intercept + fit.slope * 40)).toBeCloseTo(top[0].error);
    expect(top.some((entry) => entry.index === 3)).toBe(false);
  });

  it("does not rank numerical roundoff in an exact fit", () => {
    const values = Array.from({ length: 80 }, (_, i) => 4 + Math.cos(2 * Math.PI * i / 7));
    const fit = fitCycles(values, 1, [1 / 7]);
    if (fit.ok === false) throw new Error(fit.message);
    expect(largestDeviations(values, fit)).toEqual([]);
  });

  it("excludes synthetic slots even when they have the largest errors", () => {
    const values = Array.from({ length: 100 }, (_, i) =>
      4 + Math.cos(2 * Math.PI * i / 7) + (i === 30 ? 50 : i === 60 ? 10 : 0));
    const fit = fitCycles(values, 1, [1 / 7]);
    if (fit.ok === false) throw new Error(fit.message);
    const filled = values.map((_, i) => i === 30);
    const ranked = largestDeviations(values, fit, 5, filled);
    expect(ranked[0].index).toBe(60);
    expect(ranked.some((entry) => entry.index === 30)).toBe(false);
  });

  it("centers inspection windows and clamps them at the timeline edges", () => {
    expect(deviationRange(50, 1, 100)).toEqual([43, 57]);
    expect(deviationRange(0, 1, 100)).toEqual([0, 14]);
    expect(deviationRange(99, 1, 100)).toEqual([85, 99]);
    expect(deviationRange(3, 2, 5)).toEqual([0, 8]);
  });
});
