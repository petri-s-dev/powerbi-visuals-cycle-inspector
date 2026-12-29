import { describe, expect, jest, test } from "@jest/globals";
import type * as d3 from "d3";
import {
  SpectrumAnalysisController,
  SpectrumAnalysisControllerOptions,
} from "../../src/spectrum/spectrumAnalysisController";
import type { ProcessingOptions } from "../../src/analysis/fourier";
import type { CycleAnalysisInput } from "../../src/analysis/cycleAnalysis";
import type { PreparationPolicy, SeriesDiagnostics } from "../../src/analysis/preparation";
import type { VisualFormattingSettingsModel } from "../../src/settings";
import type { RenderContext } from "../../src/spectrum/chartRenderer";
import type { CycleInspector } from "../../src/inspector/cycleInspector";
import type { PeakDrawer } from "../../src/spectrum/peakDrawer";
import type { FamilyNavigator } from "../../src/spectrum/familyNavigator";

const TIME = {
  label: "days",
  interval: 2,
  secondsPerUnit: 86400,
  basis: "timestamp" as const,
  clock: "index" as const,
  count: 64,
};
const VALUES = Array.from({ length: 64 }, (_, index) => Math.sin((2 * Math.PI * index) / 8));
const PROCESSING_OPTIONS: ProcessingOptions = {
  logTransform: true,
  detrendMode: "linear",
  detrendWindow: 14,
  welchSegmentLength: 32,
  welchOverlap: 0.5,
  minPeriod: 2,
  maxPeriod: 16,
};
const POLICY = {} as PreparationPolicy;
const DIAGNOSTICS = [] as SeriesDiagnostics[];

function originalData(): CycleAnalysisInput {
  return {
    values: VALUES,
    bins: [],
    filledSlots: VALUES.map(() => false),
    logTransform: true,
    time: TIME,
    policy: POLICY,
    segmentLength: 32,
    basis: "prepared values",
  } as unknown as CycleAnalysisInput;
}

function renderContext(): RenderContext {
  return {
    time: TIME,
    bins: [],
    secondaryBins: [],
    primaryName: "Primary",
    secondaryName: "",
    width: 600,
    height: 400,
    settings: { colorHarmonics: { value: true } },
  } as unknown as RenderContext;
}

function setup() {
  let context: RenderContext | null = renderContext();
  const root = {
    node: jest.fn(() => ({ clientWidth: 640, clientHeight: 420 })),
    style: jest.fn((property: string) => property === "width" ? "700px" : "480px"),
  } as unknown as d3.Selection<HTMLDivElement, unknown, null, undefined>;
  const inspector = { configure: jest.fn(), clear: jest.fn() } as unknown as CycleInspector;
  const peakDrawer = {
    setResidualActive: jest.fn(),
    setComparingOriginal: jest.fn(),
    update: jest.fn(),
  } as unknown as PeakDrawer;
  const familyNavigator = { clear: jest.fn() } as unknown as FamilyNavigator;
  const settings = {
    spectrumCard: {
      calendarSuggestions: { value: true },
      zoomSlider: { value: false },
    },
  } as unknown as VisualFormattingSettingsModel;
  const clearZoom = jest.fn();
  const redraw = jest.fn();
  const options: SpectrumAnalysisControllerOptions = {
    root,
    inspector,
    peakDrawer,
    familyNavigator,
    getContext: () => context,
    getSettings: () => settings,
    clearZoom,
    redraw,
  };
  const controller = new SpectrumAnalysisController(options);
  return {
    controller,
    inspector: inspector as unknown as { configure: jest.Mock; clear: jest.Mock },
    peakDrawer: peakDrawer as unknown as {
      setResidualActive: jest.Mock;
      setComparingOriginal: jest.Mock;
      update: jest.Mock;
    },
    familyNavigator: familyNavigator as unknown as { clear: jest.Mock },
    clearZoom,
    redraw,
    setContext: (next: RenderContext | null) => { context = next; },
  };
}

describe("spectrum analysis controller", () => {
  test("keeps inspector input aligned with the active level", () => {
    const { controller, inspector } = setup();
    controller.configureInspector();
    expect(inspector.configure).not.toHaveBeenCalled();

    controller.setSourceSelectionIds([{ key: "row-0" } as never]);
    controller.setOriginal(originalData(), "original");
    controller.configureInspector();
    expect(inspector.configure).toHaveBeenCalledWith(
      expect.objectContaining({
        values: VALUES,
        bins: [],
        level: 0,
        isolated: false,
        removedCycles: undefined,
      }),
      {
        selectionIds: [{ key: "row-0" }],
        calendarSuggestions: true,
        showZoomSlider: false,
        viewportWidth: 640,
        viewportHeight: 420,
      },
    );
  });

  test("rejects analysis without prepared inputs and analyzes selected waves", () => {
    const { controller, peakDrawer, inspector, clearZoom, familyNavigator, redraw } = setup();
    expect(controller.analyzeLevel(VALUES, "residual", "Peak", [0.125], [])).toBe(
      "The prepared signal is unavailable.",
    );
    expect(peakDrawer.setResidualActive).not.toHaveBeenCalled();
    expect(redraw).not.toHaveBeenCalled();

    controller.setInputs(PROCESSING_OPTIONS, { diagnostics: DIAGNOSTICS, policy: POLICY });
    controller.setOriginal(originalData(), "original");
    expect(controller.analyzeLevel(VALUES, "residual", "Peak", [0.125], [])).toBeNull();
    expect(controller.levels).toHaveLength(1);
    expect(controller.activeLevel?.frequencies).toEqual([0.125]);
    expect(inspector.configure).toHaveBeenCalled();
    expect(clearZoom).toHaveBeenCalledTimes(1);
    expect(familyNavigator.clear).toHaveBeenCalledTimes(1);
    expect(peakDrawer.setComparingOriginal).toHaveBeenCalledWith(false);
    expect(peakDrawer.setResidualActive).toHaveBeenCalledWith(
      true,
      expect.stringContaining("Residual 1"),
      [0.125],
      "log1p of nonnegative values",
      1,
      [],
      "residual",
    );
    expect(peakDrawer.update).toHaveBeenCalledWith(
      expect.any(Array),
      TIME,
      DIAGNOSTICS,
      POLICY,
    );
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test("toggles comparison and restores or steps back through levels", () => {
    const { controller, peakDrawer, clearZoom, familyNavigator, redraw } = setup();
    controller.setInputs(PROCESSING_OPTIONS, { diagnostics: DIAGNOSTICS, policy: POLICY });
    controller.setOriginal(originalData(), "original");
    expect(controller.analyzeLevel(VALUES, "residual", "Peak", [0.125], [])).toBeNull();
    peakDrawer.setResidualActive.mockClear();
    peakDrawer.update.mockClear();
    clearZoom.mockClear();
    familyNavigator.clear.mockClear();
    redraw.mockClear();

    controller.toggleCompareOriginal();
    expect(controller.compareOriginal).toBe(true);
    expect(peakDrawer.setComparingOriginal).toHaveBeenCalledWith(true);
    expect(redraw).toHaveBeenCalledTimes(1);

    controller.restoreOriginal();
    expect(controller.levels).toHaveLength(0);
    expect(controller.compareOriginal).toBe(false);
    expect(peakDrawer.setComparingOriginal).toHaveBeenCalledWith(false);
    expect(clearZoom).toHaveBeenCalledTimes(1);
    expect(familyNavigator.clear).toHaveBeenCalledTimes(1);
    expect(peakDrawer.setResidualActive).toHaveBeenCalledWith(
      false,
      undefined,
      undefined,
      "log1p of nonnegative values",
      0,
      undefined,
    );
    expect(peakDrawer.update).toHaveBeenCalledWith(
      expect.any(Array),
      TIME,
      DIAGNOSTICS,
      POLICY,
    );
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  test("syncs drawer state for the active level and clears metadata", () => {
    const { controller, peakDrawer } = setup();
    controller.setInputs(PROCESSING_OPTIONS, { diagnostics: DIAGNOSTICS, policy: POLICY });
    controller.setOriginal(originalData(), "original");
    expect(controller.analyzeLevel(VALUES, "residual", "Peak", [0.125], [])).toBeNull();
    peakDrawer.setResidualActive.mockClear();
    peakDrawer.setComparingOriginal.mockClear();
    peakDrawer.update.mockClear();

    controller.showActiveLevel([], TIME);
    expect(peakDrawer.setResidualActive).toHaveBeenCalledWith(
      true,
      expect.stringContaining("Residual 1"),
      [0.125],
      "log1p of nonnegative values",
      1,
      [],
      "residual",
    );
    expect(peakDrawer.setComparingOriginal).toHaveBeenCalledWith(false);
    expect(peakDrawer.update).toHaveBeenCalledWith(
      controller.activeLevel?.bins,
      TIME,
      DIAGNOSTICS,
      POLICY,
    );

    controller.clear();
    peakDrawer.update.mockClear();
    controller.showActiveLevel([], TIME);
    expect(controller.originalAnalysis).toBeNull();
    expect(controller.activeLevel).toBeNull();
    expect(peakDrawer.update).not.toHaveBeenCalled();
  });
});
