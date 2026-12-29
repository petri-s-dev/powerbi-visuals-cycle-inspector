import { combinedFamilies, defaultCombinedSelection, familyWaves, fitFrequency, MAX_COMPONENTS } from "../../src/analysis/combinedCycles";
import { fitCycles } from "../../src/analysis/cycleFit";
import type { SpectrumBin } from "../../src/analysis/fourier";
import type { TimeModel } from "../../src/analysis/timeModel";

const time: TimeModel = {
  label: "days", interval: 1, secondsPerUnit: 86400, basis: "timestamp", clock: "calendar",
  count: 730, origin: "2024-01-01",
};

function peak(period: number, group: number, order: number, power: number): SpectrumBin {
  return { period, frequency: 1 / period, power, isPeak: true, harmonicGroup: group,
    harmonicOrder: order, fundamentalPeriod: period * order };
}

describe("combined cycle selection", () => {
  it("ranks families, suggests calendar locks and bounds the default selection", () => {
    const bins = [peak(128 / 18, 0, 1, 10), peak(128 / 36, 0, 2, 5),
      peak(32, 1, 1, 8), peak(16, 1, 2, 3), peak(20, 2, 1, 2), peak(12, 3, 1, 1)];
    const families = combinedFamilies(bins, time);
    expect(families.map((f) => f.id)).toEqual([0, 1, 2, 3]);
    expect(families[0].lockDays).toBe(7);
    expect(families[1].lockDays).toBe(30.4375);
    expect(defaultCombinedSelection(families, time).size).toBe(5);
    const many = combinedFamilies(Array.from({ length: 20 }, (_, i) => peak(100 / (i + 1), 0, i + 1, 20 - i)), time);
    expect(defaultCombinedSelection(many, time).size).toBe(MAX_COMPONENTS);
  });

  it("locks harmonics to the same fixed period while preserving detected frequencies by default", () => {
    const overtone = peak(128 / 36, 0, 2, 5);
    expect(fitFrequency(overtone, undefined, time)).toBe(overtone.frequency);
    expect(fitFrequency(overtone, 7, time)).toBeCloseTo(2 / 7, 12);
  });

  it("sums family waves to the fitted oscillations without the trend or level", () => {
    const peaks = [peak(7, 0, 1, 2), peak(3.5, 0, 2, 1), peak(30.4375, 1, 1, 2)];
    const frequencies = peaks.map((p) => p.frequency);
    const values = Array.from({ length: 200 }, (_, i) => 4 + 0.02 * i +
      frequencies.reduce((sum, f, j) => sum + (j + 1) * Math.cos(2 * Math.PI * f * i + j), 0));
    const fit = fitCycles(values, 1, frequencies);
    if (fit.ok === false) throw new Error(fit.message);
    const waves = familyWaves(fit.components, peaks, 1, values.length);
    expect(waves.map((w) => w.id)).toEqual([0, 1]);
    values.forEach((_, i) => expect(waves.reduce((sum, w) => sum + w.values[i], 0) +
      fit.intercept + fit.slope * i).toBeCloseTo(fit.fitted[i], 8));
  });
});

