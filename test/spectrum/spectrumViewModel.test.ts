import { describe, expect, test } from "@jest/globals";
import type { RenderContext } from "../../src/spectrum/chartRenderer";
import type { ProcessingOptions } from "../../src/analysis/fourier";
import type { ResidualLevel } from "../../src/analysis/residualLevels";
import type { VisualFormattingSettingsModel } from "../../src/settings";
import {
  createSpectrumRenderContext,
  deriveSpectrumRedrawModel,
  deriveSpectrumUpdateViewModel,
} from "../../src/spectrum/spectrumViewModel";
import type { ReadyVisualAnalysis } from "../../src/spectrum/spectrumViewModel";

const VALUES = Array.from({ length: 64 }, (_, index) => Math.sin((2 * Math.PI * index) / 8));
const BIN = { frequency: 0.125, period: 8, power: 2, isPeak: true, harmonicGroup: 0 };
const TIME = { label: "days", interval: 2, clock: "test", count: 64 };
const PROCESSING_OPTIONS: ProcessingOptions = {
  logTransform: true,
  detrendMode: "linear",
  detrendWindow: 14,
  welchSegmentLength: 32,
  welchOverlap: 0.5,
  minPeriod: 2,
  maxPeriod: 16,
};
const POLICY = {
  timeBasis: "calendar",
  duplicates: "reject",
  gaps: "reject",
  holidays: "",
  expectedIntervalMode: "auto",
  expectedInterval: 1,
  expectedUnit: "days",
  maxInterpolationGap: 3,
};

function readyAnalysis(overrides: Partial<ReadyVisualAnalysis> = {}): ReadyVisualAnalysis {
  return {
    kind: "ready",
    time: TIME,
    primary: [BIN],
    options: PROCESSING_OPTIONS,
    primaryValues: VALUES,
    primaryFilledSlots: VALUES.map(() => false),
    policy: POLICY,
    effectiveSegmentLength: 32,
    ...overrides,
  } as unknown as ReadyVisualAnalysis;
}

function spectrumSettings(overrides: { minPeriod?: number; maxPeriod?: number; logXAxis?: boolean } = {}):
  VisualFormattingSettingsModel["spectrumCard"] {
  return {
    minPeriod: { value: overrides.minPeriod ?? 2 },
    maxPeriod: { value: overrides.maxPeriod ?? 90 },
    calendarSuggestions: { value: true },
    zoomSlider: { value: true },
    logXAxis: { value: overrides.logXAxis ?? false },
  } as unknown as VisualFormattingSettingsModel["spectrumCard"];
}

function renderContext(overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    time: TIME,
    bins: [BIN],
    secondaryBins: [],
    primaryName: "Primary",
    secondaryName: "",
    width: 600,
    height: 400,
    settings: {
      minPeriod: { value: 2 },
      maxPeriod: { value: 10 },
      normalizePower: { value: true },
      colorHarmonics: { value: true },
    },
    ...overrides,
  } as unknown as RenderContext;
}

describe("spectrum view model", () => {
  test("derives stable inspector and cache keys from ready analysis", () => {
    const analysis = readyAnalysis();
    const settings = spectrumSettings();
    const first = deriveSpectrumUpdateViewModel(analysis, settings);
    const second = deriveSpectrumUpdateViewModel(analysis, settings);

    expect(first.originalKey).toBe(second.originalKey);
    expect(first.zoomConfigKey).toBe(second.zoomConfigKey);
    expect(first.frequencySpacing).toBe(1 / 64);
    expect(first.inspectorData.basis).toBe("log1p of nonnegative values; negatives clipped");

    const changedValues = deriveSpectrumUpdateViewModel(readyAnalysis({
      primaryValues: VALUES.map((value) => value + 1),
    }), settings);
    expect(changedValues.originalKey).not.toBe(first.originalKey);

    const changedZoom = deriveSpectrumUpdateViewModel(analysis, spectrumSettings({ minPeriod: 3 }));
    expect(changedZoom.zoomConfigKey).not.toBe(first.zoomConfigKey);
  });

  test("uses family and explicit zoom domains in redraw calculations", () => {
    const context = renderContext({
      familyView: { domain: [4, 8] } as RenderContext["familyView"],
    });
    const familyModel = deriveSpectrumRedrawModel(context, null);
    expect(familyModel.bounds).toEqual([4, 20]);
    expect(familyModel.domain).toEqual([4, 8]);
    expect(familyModel.canReset).toBe(true);

    const currentZoom: [number, number] = [6, 10];
    expect(deriveSpectrumRedrawModel(context, currentZoom).domain).toEqual(currentZoom);
  });

  test("builds residual comparison contexts without changing the original context", () => {
    const context = renderContext();
    const residualBins = [{ ...BIN, power: 3 }];
    const activeLevel = {
      values: VALUES,
      bins: residualBins,
      label: "Residual 1",
      frequencies: [0.125],
    } as unknown as ResidualLevel;

    const compared = createSpectrumRenderContext({
      context,
      measuredWidth: 80,
      measuredHeight: 40,
      activeLevel,
      isolated: false,
      compareOriginal: true,
    });
    expect(compared.width).toBe(120);
    expect(compared.height).toBe(80);
    expect(compared.bins).toBe(residualBins);
    expect(compared.secondaryBins).toBe(context.bins);
    expect(compared.primaryName).toBe("Residual 1");
    expect(compared.secondaryName).toBe("Original · Primary");
    expect(compared.settings.normalizePower?.value).toBe(false);
    expect(compared.comparisonSameScale).toBe(true);

    const isolated = createSpectrumRenderContext({
      context,
      measuredWidth: 600,
      measuredHeight: 400,
      activeLevel,
      isolated: true,
      compareOriginal: true,
    });
    expect(isolated.secondaryBins).toEqual([]);
    expect(isolated.secondaryName).toBe("");
    expect(context.settings.normalizePower?.value).toBe(true);

    const original = createSpectrumRenderContext({
      context,
      measuredWidth: 600,
      measuredHeight: 400,
      activeLevel: null,
      isolated: false,
      compareOriginal: false,
    });
    expect(original.bins).toBe(context.bins);
    expect(original.comparisonSameScale).toBeUndefined();
  });
});
