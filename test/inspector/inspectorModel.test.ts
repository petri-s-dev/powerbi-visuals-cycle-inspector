import type { CycleAnalysisInput } from "../../src/analysis/cycleAnalysis";
import type { SpectrumBin } from "../../src/analysis/fourier";
import type { TimeModel } from "../../src/analysis/timeModel";
import { DEFAULT_POLICY } from "../../src/analysis/preparation";
import {
  InspectorModel,
  INSPECTOR_SPLIT_MIN_HEIGHT,
  INSPECTOR_SPLIT_MIN_WIDTH,
  inspectorLayoutIsSplit,
} from "../../src/inspector/inspectorModel";

const time: TimeModel = {
  label: "days", interval: 1, secondsPerUnit: 86400, basis: "timestamp", clock: "calendar",
  count: 512, origin: "2024-01-01",
};

function peak(period: number, group: number, order: number, power = 10 / order): SpectrumBin {
  const frequency = 1 / period;
  return { frequency, period, power, isPeak: true, harmonicGroup: group,
    harmonicOrder: order, fundamentalPeriod: period * order };
}

function fixtureBins(): SpectrumBin[] {
  return [
    peak(128 / 18, 0, 1, 10), peak(128 / 37, 0, 2, 5),
    peak(32, 1, 1, 8), peak(16, 1, 2, 3),
    peak(20, 2, 1, 2), peak(12, 3, 1, 1),
  ];
}

function fixtureAnalysis(overrides: Partial<CycleAnalysisInput> = {}): CycleAnalysisInput {
  const values = Array.from({ length: 512 }, (_, i) => 10 + 0.01 * i +
    3 * Math.cos(2 * Math.PI * i / 7 + 0.3) + Math.cos(4 * Math.PI * i / 7));
  return {
    values,
    bins: fixtureBins(),
    time,
    basis: "prepared values",
    logTransform: false,
    policy: DEFAULT_POLICY,
    segmentLength: 128,
    level: 0,
    originalVariation: 1000,
    ...overrides,
  };
}

function selectionFixture(peakCount: number): CycleAnalysisInput {
  const bins = Array.from({ length: peakCount }, (_, i) => peak(100 / (i + 1), i, 1, 20 - i));
  return {
    values: Array.from({ length: 128 }, () => 0),
    bins,
    time: { ...time, count: 128 },
    basis: "prepared values",
    logTransform: false,
    policy: DEFAULT_POLICY,
    segmentLength: 32,
  };
}

describe("inspector model", () => {
  it("applies family and combined entry presets without a scope switch", () => {
    const model = new InspectorModel();
    model.configure(fixtureAnalysis());
    expect(model.openFamily(0)).toBe(true);
    expect(model.view).toBe("profile");
    expect(model.timeMode).toBe("signal");
    expect(model.canShowProfile).toBe(true);
    expect(model.selectedPeaks().map((bin) => bin.harmonicGroup)).toEqual([0, 0]);
    expect(model.selectedCount).toBe(2);

    expect(model.openCombined()).toBe(true);
    expect(model.view).toBe("time");
    expect(model.selectedCount).toBeGreaterThan(2);
    expect(model.selectedFamilyIds().length).toBeGreaterThan(1);
    expect(model.canShowProfile).toBe(false);
    expect(model.setView("profile")).toBe(false);
    expect(model.view).toBe("time");
    expect(model.profileUnavailableReason()).toMatch(/one family/i);

    model.setTimeMode("residual");
    expect(model.timeMode).toBe("residual");
  });

  it("enforces the component limit and preserves a custom combined selection", () => {
    const model = new InspectorModel();
    model.configure(selectionFixture(15));
    expect(model.openCombined()).toBe(true);
    expect(model.selectedCount).toBe(3);

    model.clearSelection();
    expect(model.selectedCount).toBe(0);
    const firstKey = String(model.allFamilies[0].peaks[0].frequency);
    expect(model.setPeakSelected(firstKey, true)).toBe(true);
    expect(model.openCombined()).toBe(true);
    expect(model.selectedCount).toBe(1);

    for (const family of model.allFamilies) {
      const keys = family.peaks.map((bin) => String(bin.frequency)).filter((key) => key !== firstKey);
      for (const key of keys) {
        if (model.selectedCount < 12) model.setPeakSelected(key, true);
      }
    }
    expect(model.selectedCount).toBe(12);
    const extra = String(model.allFamilies[12].peaks[0].frequency);
    expect(model.setPeakSelected(extra, true)).toBe(false);
    expect(model.selectionMessage).toBe("The fit is limited to 12 components.");

    model.clearSelection();
    expect(model.setFamilySelected(0, true)).toBe(true);
    expect(model.selectedCount).toBe(1);
  });

  it("rejects a family toggle that would exceed the component limit", () => {
    const model = new InspectorModel();
    const bins = [
      ...Array.from({ length: 12 }, (_, i) => peak(100 / (i + 1), 0, 1, 10)),
      peak(8, 1, 1, 5), peak(4, 1, 2, 2),
    ];
    model.configure(fixtureAnalysis({ bins, values: Array.from({ length: 32 }, () => 0), segmentLength: undefined }));
    model.openCombined();
    model.clearSelection();
    model.setFamilySelected(0, true);
    expect(model.selectedCount).toBe(12);
    expect(model.setFamilySelected(1, true)).toBe(false);
    expect(model.selectedCount).toBe(12);
    expect(model.selectionMessage).toMatch(/limited to 12/i);
  });

  it("applies one refinement toggle to unlocked peaks and lets family locks override it", () => {
    const model = new InspectorModel();
    model.configure(fixtureAnalysis(), { calendarSuggestions: true });
    model.openFamily(0);
    expect(model.refine).toBe(true);
    const refined = model.resolvedFit();
    if (refined.fit.ok === false) throw new Error(refined.fit.message);
    expect(refined.provenance.map((cycle) => cycle.basis)).toEqual(["refined", "refined"]);
    expect(model.profileFrequency()).toBeCloseTo(1 / 7, 5);

    model.setRefine(false);
    const detected = model.resolvedFit();
    if (detected.fit.ok === false) throw new Error(detected.fit.message);
    expect(detected.fit.components[0].frequency).toBeCloseTo(18 / 128, 12);
    expect(detected.provenance.map((cycle) => cycle.basis)).toEqual(["detected", "detected"]);

    model.setRefine(true);
    expect(model.toggleSuggestedLock(0)).toBe(true);
    expect(model.isSuggestedLocked(0)).toBe(true);
    expect(model.selectionLabel()).toBe("family 1 (7 days)");
    const locked = model.resolvedFit();
    if (locked.fit.ok === false) throw new Error(locked.fit.message);
    expect(locked.fit.components[0].frequency).toBeCloseTo(1 / 7, 12);
    expect(locked.fit.components[1].frequency).toBeCloseTo(2 / 7, 12);
    expect(locked.provenance[0]).toMatchObject({ basis: "calendar", calendarDays: 7 });
    expect(locked.provenance[1]).toMatchObject({ basis: "calendar", calendarDays: 7 });

    expect(model.toggleSuggestedLock(0)).toBe(true);
    expect(model.isSuggestedLocked(0)).toBe(false);
    expect(model.lockedDays(0)).toBeNull();
  });

  it("guards residual subtraction for depth and repeated frequencies while isolation stays available", () => {
    const removed = [{ frequency: 18 / 128, detectedFrequency: 18 / 128, basis: "detected" as const }];
    const model = new InspectorModel();
    model.configure(fixtureAnalysis({ removedCycles: removed }));
    model.openFamily(0);
    model.setRefine(false);
    const residual = model.actionState("residual");
    expect(residual.allowed).toBe(false);
    expect(residual.reason).toMatch(/already subtracted/i);
    expect(model.actionState("isolated").allowed).toBe(true);
    expect(model.analysisRequest("residual").ok).toBe(false);

    model.configure(fixtureAnalysis({ level: 3 }));
    model.openFamily(0);
    const depth = model.actionState("residual");
    expect(depth.allowed).toBe(false);
    expect(depth.reason).toMatch(/maximum of three/i);
    const isolated = model.analysisRequest("isolated");
    expect(isolated.ok).toBe(true);
    if (!isolated.ok) throw new Error("Expected isolation request");
    expect(isolated.request.mode).toBe("isolated");
    expect(isolated.request.values.length).toBe(512);
    expect(isolated.request.frequencies.length).toBe(2);
    expect(isolated.request.cycles).toHaveLength(2);
  });

  it("resets selection, locks and analysis state when inputs change but keeps them for option updates", () => {
    const model = new InspectorModel();
    const data = fixtureAnalysis();
    expect(model.configure(data)).toBe(true);
    model.openFamily(0);
    model.setRefine(false);
    model.toggleSuggestedLock(0);
    expect(model.configure(data, { showZoomSlider: false })).toBe(false);
    expect(model.selectedCount).toBe(2);
    expect(model.isSuggestedLocked(0)).toBe(true);
    expect(model.refine).toBe(false);

    expect(model.configure(fixtureAnalysis({ level: 1 }))).toBe(true);
    expect(model.selectedCount).toBe(0);
    expect(model.canShowProfile).toBe(false);
    expect(model.refine).toBe(true);
    expect(model.lockedDays(0)).toBeNull();
    expect(model.profileUnavailableReason()).toMatch(/at least one peak/i);
  });

  it("clears calendar locks when calendar suggestions are disabled", () => {
    const model = new InspectorModel();
    const data = fixtureAnalysis();
    model.configure(data, { calendarSuggestions: true });
    model.openFamily(0);
    model.toggleSuggestedLock(0);
    expect(model.lockedDays(0)).toBe(7);
    model.configure(data, { calendarSuggestions: false });
    expect(model.lockedDays(0)).toBeNull();
    expect(model.suggestedDays(0)).toBeNull();
    expect(model.toggleSuggestedLock(0)).toBe(false);
  });

  it("reports action errors and keeps guards based on the refined fit", () => {
    const model = new InspectorModel();
    model.configure(fixtureAnalysis());
    model.openFamily(0);
    expect(model.analysisRequest("residual").ok).toBe(true);
    model.setAnalysisError("Host rejected analysis");
    expect(model.analysisError).toBe("Host rejected analysis");
    model.setRefine(false);
    expect(model.analysisError).toBe("");
    model.setAnalysisError("Host rejected analysis");
    model.toggleSuggestedLock(0);
    expect(model.analysisError).toBe("");
    model.setAnalysisError("Host rejected analysis");
    model.toggleSuggestedLock(0);
    expect(model.analysisError).toBe("");
    model.selectDeviation(30);
    expect(model.selectedDeviation).toBe(30);
    model.setTimeMode("signal");
    expect(model.selectedDeviation).toBeNull();
  });

  it("uses the side rail only when the container is both wide and tall", () => {
    expect(inspectorLayoutIsSplit({ viewportWidth: INSPECTOR_SPLIT_MIN_WIDTH, viewportHeight: INSPECTOR_SPLIT_MIN_HEIGHT })).toBe(true);
    expect(inspectorLayoutIsSplit({ viewportWidth: INSPECTOR_SPLIT_MIN_WIDTH - 1, viewportHeight: 900 })).toBe(false);
    expect(inspectorLayoutIsSplit({ viewportWidth: 1200, viewportHeight: INSPECTOR_SPLIT_MIN_HEIGHT - 1 })).toBe(false);
    expect(inspectorLayoutIsSplit({})).toBe(false);
  });
});
