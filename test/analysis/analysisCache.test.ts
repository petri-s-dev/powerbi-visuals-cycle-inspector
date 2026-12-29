import { describe, expect, jest, test } from "@jest/globals";
import type powerbi from "powerbi-visuals-api";
import { AnalysisCache, dataViewFingerprint } from "../../src/analysis/analysisCache";
import type { VisualFormattingSettingsModel } from "../../src/settings";
import type { AnalysisResult } from "../../src/analysis/visualAnalysis";

function settings(): VisualFormattingSettingsModel {
  const item = (value: string) => ({ value: { value } });
  const value = <T>(v: T) => ({ value: v });
  return {
    timeCard: { inputType: item("auto"), timestampMode: item("auto"), unit: item("days"), sampleInterval: value(1),
      intervalUnit: item("days"), customLabel: value("units"), customSeconds: value(1) },
    preparationCard: { timeBasis: item("calendar"), duplicates: item("reject"), gaps: item("reject"),
      holidays: value(""), expectedIntervalMode: item("auto"), expectedInterval: value(1), expectedUnit: item("days"), maxInterpolationGap: value(3) },
    processingCard: { logTransform: value(false), detrendMode: item("linear"), detrendWindow: value(14),
      welchSegmentLength: value(64), welchSegmentLengthAuto: value(false), welchOverlap: value(0.5) },
    spectrumCard: { minPeriod: value(2), maxPeriod: value(40) },
  } as unknown as VisualFormattingSettingsModel;
}

function view(): powerbi.DataView {
  const positions = Array.from({ length: 8 }, (_, i) => i);
  return {
    metadata: { columns: [] },
    categorical: {
      categories: [{ source: { displayName: "Sample", roles: { timeOrIndex: true } }, values: positions }],
      values: [{ source: { displayName: "Signal", isMeasure: false }, values: positions.map((i) => i + 1) }],
    },
  } as unknown as powerbi.DataView;
}

function copyView(input: powerbi.DataView): powerbi.DataView {
  return JSON.parse(JSON.stringify(input)) as powerbi.DataView;
}

const ready = { kind: "ready", timeModel: {}, primarySourceIndices: [0, 1] } as unknown as AnalysisResult;
const blocked = { kind: "blocked" } as unknown as AnalysisResult;
const nonDataUpdate = { isDataUpdate: false, allowIdentityReuse: true };
const dataUpdate = { isDataUpdate: true, allowIdentityReuse: false };

function harness(initial: AnalysisResult = ready) {
  const cache = new AnalysisCache<string[]>();
  const analyze = jest.fn(() => initial);
  const createSelectionIds = jest.fn((result: AnalysisResult) => result.kind === "ready" ? ["selection"] : []);
  return { cache, analyze, createSelectionIds };
}

describe("analysis cache", () => {
  test("reuses analysis and selection IDs for resize and equivalent DataViews", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    cache.resolve(copyView(input), model, nonDataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(createSelectionIds).toHaveBeenCalledTimes(1);
  });

  test("recomputes processing when Auto Welch mode changes", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    model.processingCard.welchSegmentLengthAuto.value = true;
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(createSelectionIds).toHaveBeenCalledTimes(1);
  });

  test("invalidates analysis and refreshes selection IDs for a data update", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    const changed = copyView(input);
    changed.categorical!.values![0].values[0] = 99;
    cache.resolve(changed, model, dataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(createSelectionIds).toHaveBeenCalledTimes(2);
  });

  test("recomputes processing changes without rebuilding unchanged source identities", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    model.processingCard.welchSegmentLength.value = 128;
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(createSelectionIds).toHaveBeenCalledTimes(1);
  });

  test("invalidates source identities when preparation inputs change", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    model.preparationCard.holidays.value = "2024-01-01";
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(createSelectionIds).toHaveBeenCalledTimes(2);
  });

  test("invalidates analysis when the timestamp interval mode changes", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    model.preparationCard.expectedIntervalMode.value.value = "manual";
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(2);
  });

  test("creates selection IDs when a blocked analysis becomes ready", () => {
    const { cache, analyze, createSelectionIds } = harness(blocked);
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    analyze.mockReturnValue(ready);
    model.processingCard.welchSegmentLength.value = 128;
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(createSelectionIds).toHaveBeenCalledTimes(2);
  });

  test("detects changed data even in a non-data update", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds);
    const changed = copyView(input);
    changed.categorical!.values![0].values[0] = 99;
    cache.resolve(changed, model, nonDataUpdate, analyze, createSelectionIds);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(createSelectionIds).toHaveBeenCalledTimes(2);
  });

  test("bypasses caching for an unserializable host object", () => {
    const { cache, analyze, createSelectionIds } = harness();
    const model = settings();
    const input = view();
    const circular: { self?: unknown } = {};
    circular.self = circular;
    (input.metadata as unknown as { dataReduction: unknown }).dataReduction = circular;
    expect(() => cache.resolve(input, model, nonDataUpdate, analyze, createSelectionIds)).not.toThrow();
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(createSelectionIds).toHaveBeenCalledTimes(1);
  });

  test("keeps invalid numeric values distinct in the data fingerprint", () => {
    const input = view();
    const nan = copyView(input);
    const infinity = copyView(input);
    const nullValue = copyView(input);
    nan.categorical!.values![0].values[0] = NaN;
    infinity.categorical!.values![0].values[0] = Infinity;
    nullValue.categorical!.values![0].values[0] = null;
    expect(new Set([
      dataViewFingerprint(input), dataViewFingerprint(nan),
      dataViewFingerprint(infinity), dataViewFingerprint(nullValue),
    ]).size).toBe(4);
  });
});
