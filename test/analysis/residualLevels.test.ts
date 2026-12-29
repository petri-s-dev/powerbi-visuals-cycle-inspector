import { fitCycles } from "../../src/analysis/cycleFit";
import { cycleVarianceShares, MAX_RESIDUAL_LEVELS, signalVariation } from "../../src/analysis/residualLevels";

describe("residual level variance", () => {
  it("measures a secondary cycle against both the current and original signal", () => {
    const values = Array.from({ length: 420 }, (_, i) =>
      10 + 3 * Math.cos(2 * Math.PI * i / 7) + Math.cos(2 * Math.PI * i / 30));
    const first = fitCycles(values, 1, [1 / 7]);
    if (first.ok === false) throw new Error(first.message);
    const second = fitCycles(first.residual, 1, [1 / 30]);
    if (second.ok === false) throw new Error(second.message);
    const shares = cycleVarianceShares(first.residual, second, signalVariation(values));
    expect(shares.current!).toBeGreaterThan(0.99);
    expect(shares.original!).toBeGreaterThan(0.09);
    expect(shares.original!).toBeLessThan(0.11);
    expect(MAX_RESIDUAL_LEVELS).toBe(3);
  });

  it("ignores excluded slots and reports undefined shares for constant signals", () => {
    expect(signalVariation([1, NaN, 3])).toBeCloseTo(2);
    const values = Array(40).fill(5) as number[];
    const fit = fitCycles(values, 1, [1 / 7]);
    if (fit.ok === false) throw new Error(fit.message);
    expect(cycleVarianceShares(values, fit, 0)).toEqual({ current: null, original: null });
  });
});
