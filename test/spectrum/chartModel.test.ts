import {
  ChartPowerOptions,
  FamilyHoverSpan,
  SpectrumDisplayConfig,
  computeChartGeometry,
  computeFamilyHoverSpan,
  normalizeBins,
  placePeakLabel,
  resolveChartDomain,
  resolveChartPower,
  resolveMarkerOptions,
  selectLabelPeaks,
} from "../../src/spectrum/chartModel";
import type { SpectrumBin } from "../../src/analysis/fourier";
import type { TimeModel } from "../../src/analysis/timeModel";
import type { FamilyView } from "../../src/spectrum/spectrumFamilies";

function bin(period: number, power = 1, extra: Partial<SpectrumBin> = {}): SpectrumBin {
  return { frequency: 1 / period, period, power, isPeak: false, harmonicGroup: -1, ...extra };
}

function settings(overrides: Partial<SpectrumDisplayConfig> = {}): SpectrumDisplayConfig {
  return {
    minPeriod: { value: 2 },
    maxPeriod: { value: 10 },
    colorHarmonics: { value: true },
    ...overrides,
  };
}

const time: TimeModel = {
  label: "days", interval: 2, secondsPerUnit: 86400,
  basis: "timestamp", clock: "calendar", count: 100, origin: "2024-01-01",
};

function resolvePower(
  bins: SpectrumBin[],
  secondaryBins: SpectrumBin[] = [],
  overrides: Partial<ChartPowerOptions> = {},
) {
  return resolveChartPower({
    bins,
    secondaryBins,
    shown: () => true,
    xMin: 2,
    xMax: 8,
    isNormalized: false,
    settings: settings(),
    comparisonSameScale: false,
    ...overrides,
  });
}

describe("spectrum chart model", () => {
  it("normalizes powers to percentages without mutating input bins", () => {
    const bins = [bin(2, 10), bin(4, 20), bin(8, 5)];
    expect(normalizeBins(bins, false)).toBe(bins);
    expect(normalizeBins([], true)).toEqual([]);
    const normalized = normalizeBins(bins, true);
    expect(normalized.map((item) => item.power)).toEqual([50, 100, 25]);
    expect(bins[0].power).toBe(10);
    expect(normalizeBins([bin(2, 0), bin(4, 0)], true).map((item) => item.power)).toEqual([0, 0]);
  });

  it("fits chart geometry, margins and slider space to the measured size", () => {
    expect(computeChartGeometry(600, 400, false, 5, true)).toEqual({
      showSlider: true, sliderHeight: 20, sliderOffset: 28,
      margin: { top: 18, right: 20, bottom: 72, left: 56 },
      innerW: 524, innerH: 310,
    });
    expect(computeChartGeometry(240, 150, true, 1, true)).toEqual({
      showSlider: false, sliderHeight: 14, sliderOffset: 0,
      margin: { top: 30, right: 30, bottom: 36, left: 42 },
      innerW: 168, innerH: 84,
    });
    expect(computeChartGeometry(180, 100, false, 10, true)).toEqual({
      showSlider: false, sliderHeight: 14, sliderOffset: 0,
      margin: { top: 18, right: 10, bottom: 36, left: 30 },
      innerW: 140, innerH: 46,
    });
    expect(computeChartGeometry(100, 60, false, 5, false)).toMatchObject({
      showSlider: false, innerW: 60, innerH: 25,
    });
  });

  it("resolves configured period bounds and viewport priority", () => {
    expect(resolveChartDomain(time, settings(), null, undefined)).toEqual({
      bounds: [4, 20], xMin: 4, xMax: 20, currentDomain: [4, 20],
      useLogX: false, scaleMode: "linear", minSpan: 2,
    });
    expect(resolveChartDomain(
      time, settings(), [6, 10], { domain: [4, 8] } as unknown as FamilyView,
    )).toMatchObject({ bounds: [4, 20], xMin: 6, xMax: 10, currentDomain: [6, 10] });
    expect(resolveChartDomain(
      time, settings(), null, { domain: [4, 8] } as unknown as FamilyView,
    )).toMatchObject({ xMin: 4, xMax: 8, currentDomain: [4, 8] });
    expect(resolveChartDomain(
      time, settings({ logXAxis: { value: true } }), null, undefined,
    )).toMatchObject({ useLogX: true, scaleMode: "log" });
  });

  it("resolves power scale mode, references and normalized ranges", () => {
    const bins = [bin(2, 10), bin(4, 20)];
    expect(resolvePower(bins).mode).toBe("sqrt");
    expect(resolvePower(bins, [], {
      settings: settings({ powerScale: { value: { value: "linear" } } }),
    }).mode).toBe("linear");
    expect(resolvePower(bins, [], {
      settings: settings({ powerScale: { value: { value: "log" } } }),
    }).mode).toBe("log");
    expect(resolvePower(bins, [], {
      settings: settings({ powerScale: { value: { value: "bogus" } } }),
    }).mode).toBe("sqrt");

    const normalized = resolvePower(bins, [], { isNormalized: true });
    expect(normalized.reference).toBeCloseTo(105 / 1.15);
    expect(normalized.rightReference).toBeCloseTo(105 / 1.15);
    expect(normalized.yMax).toBeCloseTo(105);

    const normalizedLog = resolvePower(bins, [bin(2, 7)], {
      isNormalized: true,
      settings: settings({ powerScale: { value: { value: "log" } } }),
    });
    expect(normalizedLog.reference).toBe(20);
    expect(normalizedLog.rightReference).toBe(7);

    const capped = resolvePower([bin(2, 20, { isPeak: true }), bin(4, 5, { isPeak: true })], [], {
      settings: settings({
        maxPower: { value: 10 },
        powerScale: { value: { value: "linear" } },
      }),
    });
    expect(capped.reference).toBeCloseTo(10 / 1.15);
    expect(capped.yMax).toBeCloseTo(10);
    expect(capped.peaks.map((item) => item.period)).toEqual([4]);
  });

  it("collects hoverable indices and visible peaks for the mirrored viewport", () => {
    const bins = [
      bin(2, 10, { isPeak: true }),
      bin(4, 20, { isPeak: true, harmonicGroup: 0 }),
      bin(8, 5, { isPeak: true }),
    ];
    const result = resolvePower(bins);
    expect(result.reference).toBe(20);
    expect(result.yMax).toBe(20 * 1.15);
    expect(result.hoverableIndices).toEqual([0, 1, 2]);
    expect(result.peaks.map((item) => item.period)).toEqual([2, 4, 8]);
    expect(result.rightReference).toBe(1);

    const hidden = resolvePower(bins, [], { shown: (i) => i !== 1 });
    expect(hidden.reference).toBe(10);
    expect(hidden.hoverableIndices).toEqual([0, 2]);
    expect(hidden.peaks.map((item) => item.period)).toEqual([2, 8]);

    const rangeLimited = resolvePower(bins, [], { xMin: 3, xMax: 6 });
    expect(rangeLimited.hoverableIndices).toEqual([1]);
    expect(rangeLimited.peaks.map((item) => item.period)).toEqual([4]);
  });

  it("derives the right axis reference from visible or all secondary bins", () => {
    const bins = [bin(2, 10), bin(4, 20)];
    expect(resolvePower(bins, [bin(2, 3), bin(4, 7), bin(30, 100)]).rightReference).toBe(7);
    expect(resolvePower(bins, [bin(30, 100), bin(40, 50)]).rightReference).toBe(100);
    const shared = resolvePower(bins, [bin(2, 3), bin(4, 40)], { comparisonSameScale: true });
    expect(shared.reference).toBe(40);
    expect(shared.rightReference).toBe(40);
  });

  it("clamps marker options to readable defaults", () => {
    expect(resolveMarkerOptions(undefined)).toEqual({
      show: true, lift: 4, size: 9, area: Math.PI * 81 / 4,
    });
    expect(resolveMarkerOptions({ show: { value: false } }).show).toBe(false);
    expect(resolveMarkerOptions({ lift: { value: -5 }, size: { value: 2 } })).toEqual({
      show: true, lift: 0, size: 4, area: Math.PI * 16 / 4,
    });
    expect(resolveMarkerOptions({ lift: { value: 100 }, size: { value: 100 } })).toEqual({
      show: true, lift: 24, size: 16, area: Math.PI * 256 / 4,
    });
    expect(resolveMarkerOptions({ lift: { value: NaN }, size: { value: NaN } })).toEqual({
      show: true, lift: 4, size: 9, area: Math.PI * 81 / 4,
    });
  });

  it("selects the strongest peak labels as the viewport zooms in", () => {
    const peaks = [bin(2, 10), bin(4, 30), bin(6, 20), bin(8, 5)];
    expect(selectLabelPeaks(peaks, [0, 100], 0, 100).map((item) => item.power))
      .toEqual([30, 20]);
    expect(selectLabelPeaks(peaks, [0, 800], 0, 100).map((item) => item.power))
      .toEqual([30, 20, 10, 5]);
    const many = Array.from({ length: 7 }, (_, i) => bin(i + 1, i + 1));
    expect(selectLabelPeaks(many, [0, 10000], 0, 100)).toHaveLength(6);
  });

  it("places peak labels at the first free offset and clamps to plot edges", () => {
    expect(placePeakLabel({
      desiredX: 100, desiredY: 50, labelWidth: 40, innerW: 200, innerH: 100,
      placed: [], obstacles: [],
    })).toEqual({ x: 100, y: 50, left: 77, right: 123, top: 38, bottom: 53 });
    expect(placePeakLabel({
      desiredX: 100, desiredY: 50, labelWidth: 40, innerW: 200, innerH: 100,
      placed: [], obstacles: [{ left: 90, right: 110, top: 40, bottom: 60 }],
    })).toEqual({ x: 100, y: 36, left: 77, right: 123, top: 24, bottom: 39 });
    expect(placePeakLabel({
      desiredX: 0, desiredY: 0, labelWidth: 40, innerW: 200, innerH: 100,
      placed: [], obstacles: [],
    })).toEqual({ x: 24, y: 12, left: 1, right: 47, top: 0, bottom: 15 });
    expect(placePeakLabel({
      desiredX: 100, desiredY: 50, labelWidth: 40, innerW: 200, innerH: 100,
      placed: [{ left: 0, right: 200, top: -10, bottom: 110 }], obstacles: [],
    })).toBeNull();
  });

  it("measures a family's visible hover span across its bars", () => {
    const bins = [bin(2), bin(4), bin(8)];
    const owners = [
      bin(2, 1, { harmonicGroup: 0 }),
      bin(4, 1, { harmonicGroup: 1 }),
      bin(8, 1, { harmonicGroup: 0 }),
    ];
    const span = (
      familyId: number,
      xMin: number,
      xMax: number,
      shown: (index: number) => boolean,
    ): FamilyHoverSpan | null => computeFamilyHoverSpan(
      bins, owners, familyId, xMin, xMax, shown,
      (period) => period * 10, () => 10,
    );
    expect(span(0, 2, 8, () => true)).toEqual({ left: 15, right: 85 });
    expect(span(1, 2, 8, () => true)).toEqual({ left: 35, right: 45 });
    expect(span(0, 2, 6, () => true)).toEqual({ left: 15, right: 25 });
    expect(span(0, 2, 8, (i) => i !== 2)).toEqual({ left: 15, right: 25 });
    expect(span(0, 2, 8, (i) => i !== 0)).toEqual({ left: 75, right: 85 });
    expect(span(5, 2, 8, () => true)).toBeNull();
  });
});
