import { CycleFitCache, CycleFitRequest, resolveCycleFit } from "../../src/analysis/cycleFitResolver";
import type { SpectrumBin } from "../../src/analysis/fourier";
import type { TimeModel } from "../../src/analysis/timeModel";

const time: TimeModel = {
  label: "days", interval: 1, secondsPerUnit: 86400, basis: "timestamp", clock: "calendar",
  count: 1024, origin: "2024-01-01",
};

function peak(frequency: number, group = 0, order = 1): SpectrumBin {
  return { frequency, period: 1 / frequency, power: 1, isPeak: true, harmonicGroup: group,
    harmonicOrder: order, fundamentalPeriod: (1 / frequency) * order };
}

const offBinValues = Array.from({ length: 1024 }, (_, i) =>
  10 + 0.01 * i + 3 * Math.cos(2 * Math.PI * i / 7 + 0.3) + Math.cos(4 * Math.PI * i / 7));
const offBinPeaks = [peak(18 / 128), peak(37 / 128, 0, 2)];

function request(overrides: Partial<CycleFitRequest> = {}): CycleFitRequest {
  return {
    values: offBinValues,
    time,
    segmentLength: 128,
    peaks: offBinPeaks,
    locks: new Map(),
    refine: true,
    ...overrides,
  };
}

describe("cycle fit resolver", () => {
  it("refines unlocked families and records refined provenance", () => {
    const resolved = resolveCycleFit(request());
    if (resolved.fit.ok === false) throw new Error(resolved.fit.message);
    expect(resolved.fit.components[0].frequency).toBeCloseTo(1 / 7, 5);
    expect(resolved.fit.components[1].frequency).toBeCloseTo(2 / 7, 5);
    expect(resolved.provenance.map((cycle) => cycle.basis)).toEqual(["refined", "refined"]);
    expect(resolved.provenance[0].detectedFrequency).toBe(18 / 128);
    resolved.provenance.forEach((cycle, index) => {
      expect(cycle.frequency).toBe(resolved.fit.ok && resolved.fit.components[index].frequency);
      expect(cycle.calendarDays).toBeUndefined();
    });
  });

  it("keeps detected frequencies and provenance when refinement is off", () => {
    const resolved = resolveCycleFit(request({ refine: false }));
    if (resolved.fit.ok === false) throw new Error(resolved.fit.message);
    expect(resolved.fit.components.map((component) => component.frequency)).toEqual([18 / 128, 37 / 128]);
    expect(resolved.provenance.map((cycle) => cycle.basis)).toEqual(["detected", "detected"]);
  });

  it("lets calendar locks override refinement per family", () => {
    const values = Array.from({ length: 1024 }, (_, i) =>
      3 * Math.cos(2 * Math.PI * i / 7 + 0.2) + 2 * Math.cos(2 * Math.PI * i / 32));
    const peaks = [peak(18 / 128, 0), peak(4 / 128, 1)];
    const resolved = resolveCycleFit({
      values, time, segmentLength: 128, peaks, refine: true, locks: new Map([[1, 32]]),
    });
    if (resolved.fit.ok === false) throw new Error(resolved.fit.message);
    expect(resolved.fit.components[0].frequency).toBeCloseTo(1 / 7, 5);
    expect(resolved.fit.components[1].frequency).toBeCloseTo(1 / 32, 12);
    expect(resolved.provenance[0].basis).toBe("refined");
    expect(resolved.provenance[1]).toMatchObject({ basis: "calendar", calendarDays: 32 });
  });

  it("memoizes complete resolutions by analysis, selection, locks and refine mode", () => {
    const cache = new CycleFitCache();
    const base = request();
    const first = cache.resolve(base);
    expect(cache.resolve(request())).toBe(first);

    const subset = cache.resolve(request({ peaks: offBinPeaks.slice(0, 1) }));
    expect(subset).not.toBe(first);
    const locked = cache.resolve(request({ locks: new Map([[0, 7]]) }));
    expect(locked).not.toBe(first);
    const detected = cache.resolve(request({ refine: false }));
    expect(detected).not.toBe(first);

    cache.clear();
    expect(cache.resolve(base)).not.toBe(first);
  });

  it("returns a fit failure for an empty selection without provenance", () => {
    const resolved = resolveCycleFit(request({ peaks: [] }));
    expect(resolved.fit.ok).toBe(false);
    expect(resolved.provenance).toEqual([]);
  });
});
