import { describe, expect, test } from "@jest/globals";
import type { CycleAnalysisInput } from "../../src/analysis/cycleAnalysis";
import { computeUniformSpectrum } from "../../src/analysis/fourier";
import type { ProcessingOptions } from "../../src/analysis/fourier";
import type { RemovedCycle } from "../../src/analysis/residualHistory";
import { SpectrumSession } from "../../src/spectrum/spectrumSession";
import type { SpectrumSessionAnalysisInput } from "../../src/spectrum/spectrumSession";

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

function removedCycle(frequency: number): RemovedCycle {
  return { frequency, detectedFrequency: frequency, basis: "detected" };
}

function analysisInput(overrides: Partial<SpectrumSessionAnalysisInput> = {}): SpectrumSessionAnalysisInput {
  return {
    values: VALUES,
    mode: "residual",
    label: "family",
    frequencies: [0.125],
    cycles: [removedCycle(0.125)],
    processingOptions: PROCESSING_OPTIONS,
    interval: 1,
    ...overrides,
  };
}

describe("SpectrumSession", () => {
  test("adds a residual level and rejects a repeated removed frequency", () => {
    const session = new SpectrumSession();
    session.toggleCompareOriginal();

    const result = session.analyzeLevel(analysisInput());
    expect(result.ok).toBe(true);
    expect(session.levels).toHaveLength(1);
    expect(session.residual?.label).toBe("Residual 1 · after family");
    expect(session.residual?.frequencies).toEqual([0.125]);
    expect(session.compareOriginal).toBe(false);

    expect(session.analyzeLevel(analysisInput())).toEqual({
      ok: false,
      error: "A selected frequency has already been subtracted.",
    });
    expect(session.levels).toHaveLength(1);
  });

  test("enforces the residual depth limit without adding another level", () => {
    const session = new SpectrumSession();
    for (const frequency of [0.125, 0.25, 0.375]) {
      const result = session.analyzeLevel(analysisInput({
        frequencies: [frequency],
        cycles: [removedCycle(frequency)],
      }));
      expect(result.ok).toBe(true);
    }

    expect(session.analyzeLevel(analysisInput({
      frequencies: [0.5],
      cycles: [removedCycle(0.5)],
    }))).toEqual({
      ok: false,
      error: "The maximum of three residual levels has been reached.",
    });
    expect(session.levels).toHaveLength(3);
  });

  test("computes isolated waves without reapplying log or detrending", () => {
    const session = new SpectrumSession();
    session.toggleCompareOriginal();
    const result = session.analyzeLevel(analysisInput({ mode: "isolated" }));
    if (result.ok === false) throw new Error(result.error);

    const expected = computeUniformSpectrum(VALUES, {
      ...PROCESSING_OPTIONS,
      logTransform: false,
      detrendMode: "none",
    }, 1);
    expect(result.bins).toEqual(expected.bins);
    expect(session.isolated?.label).toBe("family");
    expect(session.levels).toHaveLength(0);
    expect(session.compareOriginal).toBe(false);

    session.refreshLevel();
    expect(session.isolated).toBeNull();
  });

  test("resets derived state only for a new original key and clears on demand", () => {
    const session = new SpectrumSession();
    const firstData = {} as CycleAnalysisInput;
    const secondData = {} as CycleAnalysisInput;
    expect(session.setOriginal(firstData, "first")).toEqual({ changed: true, hadActiveLevel: false });

    session.toggleCompareOriginal();
    session.setOriginal(firstData, "first");
    expect(session.compareOriginal).toBe(true);

    expect(session.analyzeLevel(analysisInput({ mode: "isolated" })).ok).toBe(true);
    expect(session.setOriginal(secondData, "second")).toEqual({ changed: true, hadActiveLevel: true });
    expect(session.activeLevel).toBeNull();
    expect(session.compareOriginal).toBe(false);
    expect(session.originalAnalysis).toBe(secondData);

    session.clear();
    expect(session.originalAnalysis).toBeNull();
    expect(session.levels).toHaveLength(0);
    expect(session.activeLevel).toBeNull();
  });
});
